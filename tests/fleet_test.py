"""Panel API and temporary lease invariants. No live container or network."""
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "cloudphones"))
import panel
import api
import device
import library
import meta
import pool
import proxies
import traffic


class FleetTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        for mod, key, value in [(device, "STATE", root / "state"), (device, "DATA", root / "data"),
                                (device, "addresses", {}), (api, "FILE", root / "keys.db"),
                                (api, "connection", None), (library, "DIR", root / "library"),
                                (proxies, "DIR", root / "proxy"), (pool, "FILE", root / "pool.json")]:
            swap = patch.object(mod, key, value)
            swap.start()
            self.addCleanup(swap.stop)
        self.addCleanup(lambda: api.connection and api.connection.close())
        self.rows = []
        for i, name in enumerate(("first", "second")):
            meta.change(name, {"group": name})
            self.rows.append(dict(name=name, id=device.identity(name), port=5601+i, state="running",
                                  ready=True, wanted=True, android="13", root=False, google=False,
                                  screen={"id":"basic"}, proxy=None, seen=None))
        self.phones = patch.object(device, "phones", side_effect=lambda: self.rows)
        self.phones.start()
        self.addCleanup(self.phones.stop)
        isolated = patch.object(panel.archives, "busy", return_value=False)
        isolated.start()
        self.addCleanup(isolated.stop)
        no_shell = patch.object(proxies, "run", side_effect=AssertionError("unexpected external process"))
        no_shell.start()
        self.addCleanup(no_shell.stop)
        self.root = root

    def key(self, rights="control", group="first"):
        token = api.add_key("integration",rights,group,1)["key"]
        self.assertNotIn(token,str(api.overview()))
        return api.who("Bearer "+token), token

    def test_scoped_lease(self):
        key, secret = self.key()
        first, second = self.rows
        visible = api.answer(key,"GET","/v1/phones",{})
        self.assertEqual([x["name"] for x in visible],["first"])
        with self.assertRaises(api.ApiError):
            api.take(key,{"phone":second["id"]})
        lease = api.take(key,{"phone":first["id"]})
        self.assertEqual(list(api.holders()),["first"])
        with self.assertRaises(proxies.UserError):
            panel.available("first")
        with self.assertRaises(api.ApiError):
            api.take(key,{})
        with patch.object(device,"quick") as quick:
            api.actions(key,first,{"do":"key","key":"home"})
            quick.assert_called_once_with("first","shell","input","keyevent","3")
        api.revoke(key["id"])
        self.assertFalse(api.holders())
        with self.assertRaises(api.ApiError):
            api.who("Bearer "+secret)
        self.assertIsNone(panel.available("first"))
        with self.assertRaises(api.ApiError):
            api.lease_view(key,lease["lease"])

    def test_view_and_temporary_rights(self):
        key,_ = self.key("view")
        with self.assertRaises(api.ApiError):
            api.take(key,{})
        key,_ = self.key("create")
        with self.assertRaises(api.ApiError):
            api.take(key,{"clean":True,"root":True,"proxy":"none"})

    def test_namesake_cannot_be_deleted(self):
        key,_ = self.key("create")
        for i, phone in enumerate((None,"ph_old",self.rows[0]["id"])):
            ident = "ls_"+str(i)
            api.sql("INSERT INTO leases VALUES(?,?,?,?,1,0,0,NULL)",ident,key["id"],phone,"first")
            with patch.object(panel,"delete") as remove:
                api.sweep()
                self.assertEqual(remove.call_count,int(i==2))
            self.assertFalse(api.holders())

    def test_transport(self):
        with patch.object(device,"run",return_value=b"") as run:
            device.quick("first","shell","input","tap","1","1")
            device.quick("first","shell","input","tap","1","1")
            self.assertEqual(run.call_count,2)
            run.reset_mock()
            run.side_effect = proxies.UserError("timeout")
            with self.assertRaises(proxies.UserError):
                device.quick("first","shell","input","tap","1","1")
            run.assert_called_once()
            run.reset_mock()
            run.side_effect = [proxies.UserError("device offline"),b"",b"ok"]
            self.assertEqual(device.quick("first","get-state"),b"ok")
            self.assertEqual(run.call_count,3)

    def test_exclusive_proxy(self):
        px=proxies.parse("203.0.113.1:8000", "http")
        pool.require_free(px,self.rows)
        with patch.object(proxies,"saved",return_value=px):
            with self.assertRaises(proxies.UserError):
                pool.require_free(px,self.rows)
        with self.assertRaises(proxies.UserError):
            proxies.parse("http://test:p%0Ass@example.com:8000",None)

    def test_metadata_only(self):
        rows=list(traffic.parse("tcp\n 0: 00000000:0000 0100007F:01BB 01 00 00 00 10223", {10223:"example.test"}))
        self.assertEqual(rows[0]["host"],"127.0.0.1")
        self.assertEqual(rows[0]["port"],443)
        self.assertFalse(traffic.enabled("first"))

    def test_library(self):
        file=self.root/"one.apk"
        with zipfile.ZipFile(file,"w") as z:
            z.writestr("AndroidManifest.xml",b"")
        library.add(file.name,file)
        with self.assertRaises(proxies.UserError):
            library.add(file.name,file)
        self.assertEqual(library.listing()[0]["parts"],1)
        with self.assertRaises(proxies.UserError):
            library.find("../one.apk")
        self.assertEqual(library.suitable(["base.apk","a.x86.apk","b.arm64_v8a.apk"],["arm64-v8a"]),["base.apk","b.arm64_v8a.apk"])


if __name__ == "__main__":
    unittest.main()
