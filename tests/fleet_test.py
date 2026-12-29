"""Panel API and temporary lease invariants. No live container or network."""
import io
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
import home
import templates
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
                                  ready=True, wanted=True, android="13", root=False, google=False, certs=False,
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

    def test_phone_titles_and_settings(self):
        with patch.object(panel.archives.store, "items", return_value=[{"name":"old", "title":"Архив"}]):
            meta.change("first", {"title":"Телефон 1"})
            panel.check_titles(["Телефон 1"], self.rows, "first")
            for names in (["old"], ["АРХИВ"], ["телефон 1"], ["first"], ["a", "A"],
                          ["a", "second"], ["a"] * 11, ["  "], ["a/b"], ["a" * 25]):
                self.assertRaises(proxies.UserError, panel.check_titles, names, self.rows)
            for invalid in ({"timezone": "Europe/Unknown"}, {"locale": "RU"},
                            {"idle": 2}, {"tags": ["a" * 31]}, {"note": "n" * 1001}):
                self.assertRaises(proxies.UserError, meta.change, "first", invalid | {"title": "other"})
            self.assertEqual(meta.read("first")["title"], "Телефон 1")

    def test_home_change_and_stock(self):
        folder = device.folder("first")
        (folder / "home-installed").touch()
        home.change("first", "teal")
        self.assertEqual(home.color("first"), "teal")
        self.assertFalse((folder / "home-installed").exists())
        home.change("first", None)
        self.assertIsNone(home.color("first"))
        launcher = b"com.example.launcher/.Home"
        choices = home.ACTIVITY.encode() + b"\n  " + launcher
        with patch.object(device, "adb", side_effect=[choices, b"", launcher, b""]) as adb:
            home.provision("first")
            self.assertEqual(adb.call_args_list[1].args[-1], launcher.decode())
            home.provision("first")
            self.assertEqual(adb.call_count, 4)

    def test_home_color_provisioning(self):
        for invalid in ("#abc", "#abcdef ", "111111", "#000000;id", True, 123, ["#abcdef"]):
            with self.assertRaises(proxies.UserError):
                panel.create("bad", None, "13", False, False, background=invalid)
        self.assertEqual(home.validate("#A1C2F3"), "#a1c2f3")
        folder = device.folder("first")
        with patch.object(device, "adb") as adb:
            home.provision("first")
            adb.assert_not_called()
            (folder / "home-color").write_text("#a1c2f3")
            adb.side_effect = [b"Success", b"Broadcast completed: result=0"]
            with self.assertRaises(proxies.UserError):
                home.provision("first")
            self.assertFalse((folder / "home-installed").exists())
            adb.reset_mock()
            adb.side_effect = [b"Success", b"Broadcast completed: result=1", b"Success", home.ACTIVITY.encode(), b""]
            home.provision("first")
            self.assertEqual(adb.call_args_list[1].args[-1], "a1c2f3")
            home.provision("first")
            self.assertEqual(adb.call_count, 5)
        with patch.object(templates, "FILE", self.root / "templates.json"):
            saved = templates.save("Color", "first", [])
            self.assertEqual(templates.get(saved["id"])["background"], "#a1c2f3")

    def test_home_colors_rotate_only_after_success(self):
        colors = list(home.PALETTE)
        self.assertEqual(len(colors), 10)
        self.assertEqual(len({rgb for rgb, _ in home.PALETTE.values()}), 10)
        for rgb, _ in home.PALETTE.values():
            channels = [v / 255 for v in bytes.fromhex(rgb[1:])]
            linear = [v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4 for v in channels]
            luminance = sum(c * v for c, v in zip((.2126, .7152, .0722), linear))
            self.assertGreaterEqual(1.05 / (luminance + .05), 4.5)
        with patch.object(panel.images, "versions", return_value=["13"]), \
                patch.object(panel, "phones", return_value=[]), patch.object(panel, "launch") as launch, \
                patch.object(proxies, "clear"), patch.object(panel.archives, "check_name"):
            def create(background):
                panel.create("new", None, "13", False, False, background=background)
                return launch.call_args.kwargs["background"]
            launch.side_effect = proxies.UserError("Docker failed")
            with self.assertRaises(proxies.UserError):
                create("auto")
            launch.side_effect = None
            self.assertEqual(create("teal"), "teal")
            self.assertIsNone(create(None))
            for key in colors + colors[:1]:
                self.assertEqual(panel.server()["home"]["next"], key)
                self.assertEqual(create("auto"), key)

    def test_home_preset_provisioning(self):
        (device.folder("first") / "home-color").write_text("teal")
        with patch.object(device, "adb") as adb:
            adb.side_effect = [b"Success", b"result=1", b"Success", home.ACTIVITY.encode(), b""]
            home.provision("first")
            self.assertEqual(adb.call_args_list[1].args[-3:], ("--es", "rgb", "266d70"))
        with patch.object(templates, "FILE", self.root / "templates.json"):
            saved = templates.save("Preset", "first", [])
            self.assertEqual(templates.get(saved["id"])["background"], "teal")

    def test_scoped_lease(self):
        key, secret = self.key()
        first, second = self.rows
        visible = api.answer(key,"GET","/v1/phones",{})
        self.assertEqual([x["name"] for x in visible],["first"])
        with self.assertRaises(api.ApiError):
            api.take(key,{"phone":second["id"]})
        self.assertEqual(api.overview()["keys"][0]["busy"], 0)
        lease = api.take(key,{"phone":first["id"]})
        self.assertEqual(api.overview()["keys"][0]["busy"], 1)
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

    def test_groups_before_and_after_assignment(self):
        self.assertEqual(meta.save_group("  Team  "), "Team")
        self.assertEqual(meta.groups(), ["Team"])
        for name in ("team", "SECOND", ""):
            with self.assertRaises(proxies.UserError):
                meta.save_group(name)
        meta.change("first", {"group": "Team"})
        with self.assertRaises(proxies.UserError):
            meta.save_group("Team", remove=True)
        meta.change("first", {"group": ""})
        meta.save_group("Team", remove=True)
        self.assertEqual(meta.groups(), [])

    def test_proxy_country_fallback(self):
        pool.add("example.org:1080:user:secret", "socks5")
        trace = b"h=1.1.1.1\nip=203.0.113.7\nloc=MX\n"
        for primary in (proxies.UserError("timeout"), b"ip=192.0.2.1\n"):
            with patch.object(proxies, "run", side_effect=[
                primary, trace, b"ip=203.0.113.8\nloc=US\n"
            ]) as run:
                pool.check(pool.load()[0]["id"])
                seen = pool.listing()[0]["seen"]
                self.assertEqual((seen["ip"], seen["country"], seen["changes"]), ("203.0.113.7", "MX", True))
                self.assertEqual([c.args[0][-1] for c in run.call_args_list],
                                 [*proxies.TRACE_URLS, proxies.TRACE_URLS[-1]])
                self.assertTrue(all(b"secret" in c.kwargs["input"] for c in run.call_args_list))

    def test_proxy_ip_only(self):
        for reply in (b'"203.0.113.7"\n', b'203.0.113.7'):
            with patch.object(proxies, "run", side_effect=[
                b"error 1.1.1.1", b"h=1.1.1.1\nloc=MX\n", reply, reply
            ]):
                result = proxies.seen_from()
                self.assertEqual((result["ip"], result["country"], result["changes"]), ("203.0.113.7", None, False))

    def test_proxy_import_preview_and_validation(self):
        rows = "EXAMPLE.org:1080:user:secret\nexample.org:1080\nhttp://example.org:1080"
        self.assertEqual(pool.add(rows, "socks5", preview=True), {"added": 2, "repeated": 1})
        self.assertFalse(pool.FILE.exists())
        with self.assertRaises(proxies.UserError):
            pool.add(rows + "\nwrong", "socks5")
        self.assertEqual(pool.load(), [])
        pool.add(rows, "socks5")
        self.assertEqual(pool.add(rows, "socks5"), {"added": 0, "repeated": 3})
        self.assertNotIn("secret", str(pool.listing()))
        self.assertNotIn("user", str(pool.listing()))

    def test_proxy_edit_and_rollback(self):
        def save(data):
            return pool.save_profile(data, panel.create_lock, lambda name: None)

        data = dict(host="example.org", port=8080, type="http", title="Team", region="de", rotation=True)
        key = save(dict(data, login="alpha_c_DE", password="secret"))["id"]
        data["id"] = key
        old = pool.get(key)["proxy"]
        save(dict(data, title="Team 2"))
        self.assertEqual(pool.get(key)["proxy"], old)
        row = pool.listing()[0]
        self.assertEqual((row["title"], row["region"], row["rotation"], row["auth"]), ("Team 2", "DE", True, True))
        with self.assertRaises(proxies.UserError):
            save(dict(data, host="new.example.org"))
        with self.assertRaises(proxies.UserError):
            save(dict(data, id=None))
        target = dict(data, host="new.example.org", login="beta_c_DE", password="new-secret")
        abroad = proxies.with_country(old, "BR")
        with patch.object(proxies, "saved", side_effect=lambda n: abroad if n == 5601 else old):
            self.assertEqual(pool.listing()[0]["phones"], ["first", "second"])
            with patch.object(proxies, "apply", side_effect=[None, proxies.UserError("offline"), None, None]) as apply:
                with self.assertRaises(proxies.UserError):
                    save(target)
                self.assertEqual(apply.call_args_list[-1].args, (5601, abroad))
                self.assertEqual(pool.get(key)["proxy"], old)
            with patch.object(proxies, "apply") as apply:
                self.assertEqual(save(target)["updated"], 2)
                self.assertEqual(apply.call_args_list[0].args[1]["username"], "beta_c_BR")
                pool.remove(key)
                self.assertEqual(apply.call_count, 2)
        self.assertEqual(pool.listing(), [])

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
        unknown = library.listing(self.rows)[0]
        self.assertIsNone(unknown["package"])
        self.assertNotIn("installed", unknown)
        with self.assertRaises(proxies.UserError):
            library.find("../one.apk")
        self.assertEqual(library.suitable(["base.apk","a.x86.apk","b.arm64_v8a.apk"],["arm64-v8a"]),["base.apk","b.arm64_v8a.apk"])

    def test_library_installations(self):
        apk = Path(library.__file__).with_name("home.apk")
        library.add("single.apk", apk)
        bundle = self.root / "split.apks"
        with zipfile.ZipFile(bundle, "w") as z:
            z.writestr("splits/config.x86.apk", b"")
            z.write(apk, "splits/base-master.apk")
        library.add(bundle.name, bundle)
        self.assertNotIn("installed", library.listing()[0])

        self.rows[0]["state"] = "exited"
        first, second = [device.DATA / p["name"] / "system" / "packages.list" for p in self.rows]
        for path in (first, second):
            path.parent.mkdir(parents=True)
        first.write_text("app.cloudephones.home 10123 0 /data/user/0/app.cloudephones.home\n")
        second.symlink_to(first)
        for item in library.listing(self.rows):
            self.assertEqual(item["package"], "app.cloudephones.home")
            self.assertEqual(item["installed"], ["first"])
            self.assertEqual(item["unreadable"], 1)

        apps = device.DATA / "first/app"
        (apps / "~~random" / "app.cloudephones.home-abcd").mkdir(parents=True)
        (apps / "org.removed-1").mkdir()
        self.assertEqual(library.installed("first"), ["app.cloudephones.home"])
        self.assertIsNone(library.installed("second"))

        second.unlink()
        second.write_text("app.cloudephones.home.other 10124 0 /data/user/0/other\n")
        first.write_text("android 1000 0 /data/system\n")
        for item in library.listing(self.rows):
            self.assertEqual(item["installed"], [])
            self.assertEqual(item["unreadable"], 0)
        self.assertEqual(library.installed("first"), [])

    def test_launch_installed_app(self):
        body = {"action": "open_app", "package": "org.example.demo"}
        with patch.object(panel, "installed_apps", return_value=[{"package": body["package"]}]), \
                patch.object(api, "open_app") as launch:
            for package in ("", "other.app", "org.example.demo other"):
                with self.assertRaises(proxies.UserError):
                    panel.act("first", body | {"package": package})
            launch.assert_not_called()
            panel.act("first", body)
            launch.assert_called_once_with("first", body["package"])

    def test_inventory_permissions(self):
        request = panel.Handler.__new__(panel.Handler)
        for path in ("/api/apps?phones=1", "/api/installed"):
            request.path = path
            for permissions in (["view"], ["apps"]):
                request.who = {"perms": permissions}
                with self.assertRaises(panel.Forbidden):
                    request.get()
        request.path = "/api/phones/first"
        body = b'{"action":"open_app","package":"org.example.demo"}'
        request.headers = {"Content-Length": str(len(body))}
        for permissions in (["view", "apps"], ["view", "control"]):
            request.who = {"perms": permissions}
            request.rfile = io.BytesIO(body)
            with self.assertRaises(panel.Forbidden):
                request.post()


if __name__ == "__main__":
    unittest.main()
