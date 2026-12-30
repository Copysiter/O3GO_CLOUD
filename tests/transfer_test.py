"""Unit coverage for the MVP-transfer additions (no Docker, ADB or network)."""
import sys
import tempfile
import unittest
import zipfile
import platform
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "cloudphones"))
import device
import device_profiles
import library
import spoof
import transfer
import traffic
import vtouch
from proxies import UserError


class TransferTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        for key, value in (("STATE", self.root / "state"), ("DATA", self.root / "data")):
            one = patch.object(device, key, value)
            one.start()
            self.addCleanup(one.stop)

    def test_profile_is_frozen_and_coherent(self):
        one = device_profiles.snapshot("galaxy-s23", "13")
        self.assertEqual(one["fingerprint"], "samsung/dm3qxeea/dm3q:13/TP1A.220624.014/S911BXXU2AWF7:user/release-keys")
        self.assertTrue(all(any(p.startswith("ro.product.system." + key + "=") for p in one["props"])
                            for key in ("brand", "model", "manufacturer")))
        self.assertEqual(device_profiles.default("13", "basic"), "samsung-a04s")
        self.assertIsNone(device_profiles.default("14", "galaxy-s23"))
        with self.assertRaises(UserError):
            device_profiles.snapshot("galaxy-s23", "14")
        device_profiles.save("one", one)
        self.assertTrue(device_profiles.verified("one"))
        with self.assertRaises(UserError):
            device_profiles.save("one", one)
        before = device_profiles.load("one")
        device_profiles.replace("one", device_profiles.snapshot("pixel-7", "13"))
        self.assertNotEqual(device_profiles.load("one")["fingerprint"], before["fingerprint"])

    def test_proc_files_use_the_frozen_profile(self):
        prof = device_profiles.snapshot("pixel-7", "13")
        mem, version, cpu = spoof._files(prof)
        self.assertIn("7717519", mem)
        self.assertIn("Google Tensor G2", cpu)
        self.assertIn("CPU implementer\t: 0x41", cpu)
        self.assertIn("CPU part\t: 0xd44", cpu)
        self.assertIn("CPU variant\t: 0x1", cpu)
        self.assertEqual(cpu.count("processor\t:"), 8)
        self.assertIn("Linux version 5.15.123", version)
        prof2 = device_profiles.snapshot("samsung-a04s", "13")
        mem2, _v, cpu2 = spoof._files(prof2)
        self.assertNotEqual(mem, mem2)
        self.assertNotIn("SM8550-AC", cpu2)
        self.assertIn("Samsung EXYNOS 850", cpu2)
        self.assertIn("CPU implementer\t: 0x41", cpu2)
        self.assertIn("CPU part\t: 0xd05", cpu2)
        a54 = device_profiles.snapshot("galaxy-a54", "13")
        self.assertEqual(device_profiles.chip_props(a54)["ro.hardware"], "s5e8835")
        self.assertEqual(device_profiles.chip_props(a54)["ro.soc.model"], "s5e8835")
        self.assertIn("CPU part\t: 0xd0b", spoof._files(a54)[2])
        self.assertEqual(device_profiles.snapshot("galaxy-s23", "13")["cpu_part"], "0xd4b")

    def test_chip_identity_props_match_frozen_profile(self):
        prof = device_profiles.snapshot("galaxy-s23", "13")
        self.assertEqual(device_profiles.chip_props(prof), {
            "ro.hardware": "qcom",
            "ro.boot.hardware": "qcom",
            "ro.board.platform": "kalama",
            "ro.soc.manufacturer": "QTI",
            "ro.soc.model": "SM8550",
            "ro.debuggable": "0",
        })
        self.assertEqual(device_profiles.chip_props(device_profiles.snapshot("pixel-7", "13"))["ro.hardware"], "gs201")
        self.assertEqual(device_profiles.chip_props(device_profiles.snapshot("samsung-a04s", "13"))["ro.hardware"], "exynos850")
        old = dict(prof)
        old.pop("chip_version")
        for key in ("hardware", "board_platform", "soc_manufacturer", "soc_model"):
            old.pop(key)
        self.assertEqual(device_profiles.chip_props(old)["ro.hardware"], "qcom")
        self.assertEqual(device_profiles.snapshot("pixel-7", "13")["cpu_variant"], "0x1")

    def test_resetprop_helper_is_removed_even_when_properties_already_match(self):
        prof = device_profiles.snapshot("galaxy-s23", "13")
        want = device_profiles.chip_props(prof)
        with patch.object(spoof, "_getprop", side_effect=lambda name, key: want[key]), \
                patch.object(spoof.device, "as_root") as as_root:
            self.assertFalse(spoof._apply_chip_identity("one", prof))
        self.assertIn("rm -f /data/local/tmp/resetprop", as_root.call_args.args[1])

    def test_log_mode_fallback_and_transition(self):
        (device.STATE / "one").mkdir(parents=True)
        self.assertEqual(traffic.mode("one"), "off")
        (device.STATE / "one" / "log-on").touch()
        self.assertEqual(traffic.mode("one"), "proc")
        traffic.set_mode("one", "off", live=False)
        self.assertEqual(traffic.mode("one"), "off")
        traffic.switch("one", True)
        self.assertEqual(traffic.mode("one"), "proc")
        with self.assertRaises(UserError):
            traffic.set_mode("one", "nope")

    def test_bridge_parser_and_host_rows(self):
        with patch.object(traffic.subprocess, "check_output",
                          return_value="1: lo inet 127.0.0.1/8\n8: br-test    inet 10.77.0.1/24 brd 10.77.0.255\n"):
            traffic._HOST_BRIDGE = None
            self.assertEqual(traffic._bridge(), "br-test")
        capture = traffic._HostCapture("one", 5601)
        capture.port_apps = {("tcp", 41500): "com.example.app"}
        capture.ingest("1798590000.123456 veth0 In IP 10.77.0.10.41500 > 142.250.1.2.443: Flags [S], length 0")
        capture.ingest("1798590001.000000 veth0 In IP 10.77.0.10.41500 > 142.250.1.2.443: Flags [P.], length 40")
        self.assertEqual(len(capture.rows), 1)
        row = next(iter(capture.rows.values()))
        self.assertEqual((row["app"], row["host"], row["port"], row["protocol"], row["count"]),
                         ("com.example.app", "142.250.1.2", 443, "tcp", 2))

    def test_installer_source(self):
        apk = self.root / "sample.apk"
        with zipfile.ZipFile(apk, "w") as z:
            z.writestr("AndroidManifest.xml", b"not-a-real-manifest")
        with patch.object(library, "adb", return_value=b"Success") as adb:
            library.put("one", apk)
        args = adb.call_args.args
        self.assertEqual(args[1], "install")
        self.assertEqual(args[2:4], ("-i", "com.android.vending"))
        self.assertIn(str(apk), args)

    def test_media_upload_goes_to_camera_and_other_files_to_download(self):
        with patch.object(transfer, "wait_storage"), patch.object(transfer, "adb", return_value=b"") as adb:
            transfer.put("one", "photo.JPG", "/tmp/photo.JPG")
            args = adb.call_args_list[1].args
            self.assertEqual(args[1:4], ("push", "/tmp/photo.JPG", "/sdcard/DCIM/Camera/photo.JPG"))
            transfer.put("one", "notes.txt", "/tmp/notes.txt")
            args = adb.call_args_list[4].args
            self.assertEqual(args[1:4], ("push", "/tmp/notes.txt", "/sdcard/Download/notes.txt"))

    def test_vtouch_binary_is_present_and_pinned(self):
        with patch.object(platform, "machine", return_value="x86_64"):
            self.assertTrue(vtouch.binary().is_file())
        with patch.object(vtouch, "send", return_value=True) as send:
            self.assertTrue(vtouch.gesture("one", "down", 10, 20))
        self.assertEqual(send.call_args.args, ("one", "D 10 20"))


if __name__ == "__main__":
    unittest.main()
