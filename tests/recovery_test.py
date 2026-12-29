"""Exercise failure paths without touching systemd, Android or package managers."""
import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from unittest.mock import MagicMock, call, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "cloudphones"))
import host_health as host
import panel
import stream_health as video

ROOT = Path(__file__).resolve().parents[1]


class RecoveryTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name) / "status"
        status = patch.object(host, "STATUS", self.path)
        status.start()
        self.addCleanup(status.stop)

    def test_kernel_updated_but_modules_missing(self):
        with patch.object(host, "binder_ready", side_effect=[False, True]), \
                patch.object(Path, "read_text", return_value="nodev\tproc\n"), \
                patch.object(subprocess, "run", return_value=subprocess.CompletedProcess([], 1)), \
                patch.object(host, "install") as install, patch.object(host, "run") as run:
            host.binder()
        install.assert_called_once_with(["linux-modules-extra-" + os.uname().release])
        self.assertEqual(run.call_args_list, [
            call("modprobe", "binder_linux"), call("systemctl", "start", "dev-binderfs.mount", timeout=45)])

    def test_loaded_binder_only_needs_mount(self):
        with patch.object(host, "binder_ready", side_effect=[False, True]), \
                patch.object(Path, "read_text", return_value="nodev\tbinder\n"), \
                patch.object(host, "install") as install, patch.object(host, "run") as run:
            host.binder()
        install.assert_not_called()
        run.assert_called_once_with("systemctl", "start", "dev-binderfs.mount", timeout=45)

    def test_missing_tool_does_not_trigger_docker_installation(self):
        with patch.object(host.shutil, "which", side_effect=lambda exe: exe != "adb"), \
                patch.object(host, "install") as install:
            self.assertRaises(RuntimeError, host.tools)
        install.assert_called_once_with(["adb"])

    def test_recreate_missing_network_without_replacing_an_existing_bridge(self):
        net = {"Driver": "bridge", "Options": {host.ICC: "false"}, "IPAM": {"Config": [{"Subnet": host.SUBNET}]}}
        with patch.object(host, "run", side_effect=["ok", "bridge", "created", json.dumps([net])]) as run:
            host.docker()
        self.assertIn(call("docker", "network", "create", "--subnet", host.SUBNET, "-o",
                           host.ICC + "=false", "cloudphones"), run.call_args_list)
        net["Options"] = {}
        with patch.object(host, "run", side_effect=["ok", "cloudphones", json.dumps([net])]) as run:
            self.assertRaises(RuntimeError, host.docker)
        self.assertEqual(run.call_count, 3)

    def test_restore_missing_adb_daemon(self):
        with patch.object(host.socket, "create_connection", side_effect=ConnectionRefusedError), \
                patch.object(host, "run", side_effect=["", "List of devices attached\n"]) as run:
            host.adb()
        self.assertEqual(run.call_args_list[0], call("systemctl", "restart", "cloudphones-adb.service", timeout=25))

    def test_host_failure_and_recovery(self):
        with patch.object(host, "tools"), patch.object(host, "binder", side_effect=[OSError(), None]), \
                patch.object(host, "docker") as docker, patch.object(host, "adb"), \
                redirect_stdout(io.StringIO()), redirect_stderr(io.StringIO()):
            self.assertEqual(host.recover(), 1)
            self.assertIn("Binder", host.problem(self.path))
            docker.assert_not_called()
            self.assertEqual(host.recover(), 0)
            self.assertEqual(self.path.read_text().strip(), "ok")
        with patch.object(host, "binder_ready", return_value=True):
            self.assertIsNone(host.problem(self.path))
            os.utime(self.path, (1, 1))
            self.assertIn("Нет ответа", host.problem(self.path))

    def test_queue_waits_and_resumes_without_repeating_warnings(self):
        phone = {"wanted": True, "name": "example", "state": "exited"}
        with patch.object(panel, "HOST_STATUS", str(self.path)), patch.object(panel, "notes", {}), \
                patch.object(panel, "start_after", {}), patch.object(panel, "report") as report, \
                patch.object(panel, "phones", return_value=[phone]), patch.object(panel, "run") as run, \
                patch.object(panel.archives, "busy", return_value=False), \
                patch.object(panel.device, "wanted", return_value=True), \
                patch.object(panel.device, "booted", return_value=False), \
                patch.object(host, "binder_ready", return_value=True):
            host.publish("Нет Binder")
            self.assertFalse(panel.start_next())
            self.assertFalse(panel.start_next())
            run.assert_not_called()
            self.assertEqual(report.call_count, 1)
            self.assertIn("Binder", panel.notes["example"])
            host.publish("ok")
            self.assertTrue(panel.start_next())
            run.assert_called_once_with(["docker", "start", "cp-example"])
            self.assertEqual(report.call_count, 2)

    def test_saved_port_migration_keeps_config(self):
        config = {"webPort": 8001, "frameAncestors": ["https://example.org"], "firstRunComplete": True}
        self.path.write_text(json.dumps(config))
        video.configure(self.path, 18000)
        video.configure(self.path, 18000)
        self.assertEqual(json.loads(self.path.read_text()), config | {"webPort": 18000})
        self.assertEqual(self.path.stat().st_mode & 0o777, 0o600)
        gateway = (ROOT / "deploy/panel.conf.template").read_text()
        self.assertIn("PORT=18000\n", (ROOT / "cloudphones/stream-setup.sh").read_text())
        self.assertEqual(gateway.count("127.0.0.1:18000"), 3)
        self.assertNotIn("127.0.0.1:8000", gateway)

    def test_guard_alone_is_not_a_working_player(self):
        response = MagicMock(status=200)
        response.read.side_effect = [b"ok", b"unrelated"]
        with patch.object(video.http.client, "HTTPConnection") as connect, \
                patch.object(Path, "read_bytes", return_value=b"player"):
            connect.return_value.getresponse.return_value = response
            self.assertFalse(video.healthy(18000))

    def test_watchdog_ignores_manual_stop_and_transient_failure(self):
        with patch.object(subprocess, "run") as run, patch.object(video.time, "sleep"), \
                patch.object(video, "healthy", side_effect=[False, True, False, False]) as healthy, \
                redirect_stdout(io.StringIO()):
            run.return_value.returncode = 3
            video.check(18000)
            healthy.assert_not_called()
            run.return_value.returncode = 0
            video.check(18000)
            self.assertEqual(run.call_count, 2)
            video.check(18000)
            run.assert_called_with(["systemctl", "--no-block", "try-restart", video.SERVICE], check=True)


if __name__ == "__main__":
    unittest.main()
