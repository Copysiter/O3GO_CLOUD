"""Offline checks with a temporary report directory. No ADB, APK, Docker, proxy or network calls."""
import shutil
import sys
import tempfile
import unittest
from contextlib import ExitStack
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "cloudphones"))

import api
import checks
import crawler
import device
import library
import traffic
from proxies import UserError


class Immediate:
    def __init__(self, target, args, daemon):
        self.target, self.args = target, args

    def start(self):
        self.target(*self.args)


class CheckTest(unittest.TestCase):
    def setUp(self):
        stack = ExitStack()
        self.addCleanup(stack.close)
        base = Path(stack.enter_context(tempfile.TemporaryDirectory()))
        self.live = {}
        self.core = SimpleNamespace(ADB_PORTS=range(5601, 5605), images=SimpleNamespace(versions=lambda: ["13"]),
                                    create=Mock(side_effect=self.create), delete=Mock(side_effect=self.delete))
        self.traffic = Mock()
        stack.enter_context(patch.multiple(checks, DIR=base / "reports", core=self.core,
                                           wait_ready=lambda *_: None, now={}))
        stack.enter_context(patch.object(checks.load, "server", return_value={"disk_free": 128 * 1024**3}))
        stack.enter_context(patch.object(checks, "threading", SimpleNamespace(Thread=Immediate)))
        stack.enter_context(patch.object(checks, "ThreadPoolExecutor", InlinePool))
        stack.enter_context(patch.object(checks.secrets, "token_hex", return_value="1234abcd"))
        stack.enter_context(patch.multiple(device, STATE=base / "state", phones=lambda: list(self.live.values()),
                                           adb=Mock(side_effect=[b"", b"package:/a=b/base.apk=org.demo.own\r\n",
                                                                b"versionName=1.2\n"]), direct=set()))
        stack.enter_context(patch.multiple(library, find=Mock(), install=Mock()))
        stack.enter_context(patch.multiple(traffic, switch=self.traffic, stop=Mock(),
                                           view=lambda _: [{"host": "192.0.2.1", "app": "org.demo.own"},
                                                           {"host": "192.0.2.2", "app": "com.android.browser"}]))
        stack.enter_context(patch.object(crawler.Walk, "go", self.walk))
        checks.stop.clear()
        stack.callback(checks.stop.clear)

    def walk(self):
        return dict(start=1500, steps=4, memory=8192, issues=[], crashes=[],
                    screens=[dict(title="Home", after="")])

    def create(self, name, *_):
        self.live[name] = dict(name=name, screen={"id": "basic"}, wanted=True)

    def delete(self, name):
        self.live.pop(name)
        shutil.rmtree(device.STATE / name)

    def test_check_lifecycle_ip_filter_and_export(self):
        key = checks.start("demo.apk", ["usual"], 1, "", False)["id"]
        result = checks.read(key)
        self.assertEqual(result["state"], "done")
        self.assertEqual(result["version"], "1.2")
        self.assertEqual(result["app"], "org.demo.own")
        self.assertEqual(result["phones"][0]["sites"], ["192.0.2.1"])
        self.assertFalse(self.live or device.direct or checks.now)
        self.traffic.assert_called_once_with("check-1234abcd-1", True)
        self.assertIn(b"192.0.2.1", checks.page(key))
        self.assertNotIn(b"192.0.2.2", checks.page(key))
        self.assertEqual(checks.overview()["reports"][0]["phones"][0]["screens"], 1)
        checks.remove(key)
        self.assertFalse(checks.overview()["reports"])

    def test_create_failure_cannot_delete_existing_phone(self):
        def collision(name, *_):
            self.live[name] = dict(name=name, wanted=True)
            raise UserError("Имя уже занято")

        self.core.create.side_effect = collision
        key = checks.start("demo.apk", ["usual"], 1, "", False)["id"]
        self.assertEqual(checks.read(key)["state"], "failed")
        self.assertTrue(self.live)
        self.core.delete.assert_not_called()
        self.traffic.assert_not_called()

    def test_recovery_requires_matching_ownership_marker(self):
        name = "check-1234abcd-1"
        self.create(name)
        self.assertFalse(checks.remove_phone(name, "1234abcd"))
        marker = device.folder(name) / "temporary-check"
        marker.write_text("00000000")
        self.assertFalse(checks.remove_phone(name, "1234abcd"))
        self.core.delete.assert_not_called()
        marker.write_text("1234abcd")
        self.assertTrue(checks.remove_phone(name, "1234abcd"))

    def test_stop_matches_current_report_and_validates_variants(self):
        for variants in ([], ["usual", "usual"], ["other"], [{}]):
            self.assertRaises(UserError, checks.start, "demo.apk", variants, 1, "", False)
        checks.now["id"] = "1234abcd"
        self.assertRaises(UserError, checks.request_stop, "00000000")
        self.assertFalse(checks.stop.is_set())
        checks.request_stop("1234abcd")
        self.assertTrue(checks.stop.is_set())

    def test_crawler_avoids_destructive_children_and_unreadable_screens(self):
        xml = b'''<root><node clickable="true" enabled="true" bounds="[10,10][90,90]">
                <node text="Delete" bounds="[20,20][80,80]"/></node>
                <node text="Next" clickable="true" enabled="true" bounds="[120,10][200,90]"/></root>'''
        controls = crawler.pressable(api.elements(xml), 320, 720)
        self.assertEqual([x["text"] for x in controls], ["Next"])
        self.create("test")
        walk = crawler.Walk("test", "org.demo.own", 60, Mock(), lambda: False)
        walk.tap, walk.remember = Mock(), Mock()
        walk.state = lambda: ("org.demo.own", 0)
        with patch.object(crawler, "look", return_value=dict(width=320, height=720)), patch.object(api, "read_ui", return_value=[]):
            self.assertTrue(walk.step())
            self.assertFalse(walk.step())
        walk.tap.assert_not_called()


class InlinePool:
    def __init__(self, count):
        pass

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        pass

    map = staticmethod(map)


if __name__ == "__main__":
    unittest.main()
