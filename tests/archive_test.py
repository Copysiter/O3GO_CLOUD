"""Offline cold-storage integration tests: real tar/zstd, isolated filesystem, fake S3 and Docker."""
import io
import json
import shutil
import subprocess
import sys
import tempfile
import threading
import types
import unittest
from contextlib import ExitStack
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "cloudphones"))

import archive
import archive_storage
import device
import proxies
from archive_storage import ArchiveError, DATA, MANIFEST


class Bucket:
    def __init__(self):
        self.items = {}
        self.damage = False
        self.fail_delete = False

    def put_object(self, Bucket, Key, Body, ServerSideEncryption=None):
        assert ServerSideEncryption in (None, "AES256")
        self.items[Bucket, Key] = Body

    def upload_file(self, file, bucket, key, ExtraArgs):
        self.put_object(bucket, key, Path(file).read_bytes(), **ExtraArgs)

    def get_object(self, Bucket, Key):
        blob = self.items[Bucket, Key]
        if self.damage and Key.endswith(DATA):
            blob = b"bad" + blob[3:]
        return {"Body": io.BytesIO(blob)}

    def delete_object(self, Bucket, Key):
        if self.fail_delete:
            raise OSError("sensitive S3 error")
        self.items.pop((Bucket, Key), None)


@unittest.skipUnless(shutil.which("zstd") and shutil.which("tar"), "Needs tar + zstd")
class ArchiveTest(unittest.TestCase):
    def setUp(self):
        stack = ExitStack()
        self.addCleanup(stack.close)
        self.base = Path(stack.enter_context(tempfile.TemporaryDirectory()))
        self.folder = self.base / "archive"
        self.live, self.routes = {}, {}
        self.leases = set()
        self.bucket = Bucket()
        self.audit, self.launches = [], []
        self.failure = ""
        stack.enter_context(patch.multiple(device, DATA=self.base / "data", STATE=self.base / "state",
                                           phones=lambda: list(self.live.values()), addresses={}, used={}))
        stack.enter_context(patch.multiple(proxies, run=self.run_cmd, saved=self.routes.get,
                                           clear=lambda p: self.routes.pop(p, None),
                                           apply=lambda p, val: self.routes.update({p: val}),
                                           check_direct=lambda p: {"ip": "203.0.113.10", "country": None}))

        def init_remote(remote, cfg):
            remote.client, remote.bucket, remote.prefix = self.bucket, cfg["bucket"], cfg["prefix"]
            remote.encryption = None if cfg.get("endpoint") else "AES256"

        stack.enter_context(patch.object(archive_storage.S3, "__init__", init_remote))
        if b"bsdtar" in subprocess.check_output(["tar", "--version"]):
            # macOS libarchive has native zstd. The Linux runner exercises production GNU tar flags.
            execute = archive._run

            def bsd_command(*args):
                if args[0] != "tar":
                    return execute(*args)
                tail = args[args.index("-I") + 2:]
                execute("tar", *(["--zstd"] if "-cf" in tail else []), *tail)

            stack.enter_context(patch.object(archive, "_run", bsd_command))
        self.service = archive.Service(create_lock=threading.Lock(), turn_off=self.stop, launch=self.launch,
                                       image_for=lambda *_: "rebuilt", ports=range(5601, 5604),
                                       leased=self.leases.__contains__, report=lambda *a: self.audit.append(a),
                                       root=self.folder)
        stack.callback(self.service.pool.shutdown)
        self.seed()

    def seed(self, name="one", port=5601):
        (device.DATA / name).mkdir(parents=True)
        (device.DATA / name / "prefs").write_text("android-settings")
        (device.DATA / name / "prefs").chmod(0o640)
        (device.DATA / name / "link").symlink_to("/data/prefs")
        (device.folder(name) / "meta.json").write_text('{"idle":10}')
        (device.folder(name) / "on").touch()
        self.live[name] = dict(id=device.identity(name), name=name, state="running", wanted=True,
                               port=port, screen={"id": "basic"}, android="13", root=False,
                               certs=False, google=True)
        self.routes[port] = {"username": "demo", "password": "top-secret"}

    def stop(self, name):
        self.live[name]["state"] = "exited"
        (device.STATE / name / "on").unlink(missing_ok=True)

    def launch(self, name, port, android, google, root, certs, image, view):
        self.launches.append((name, port, android, google, root, certs, image, view))
        self.live[name] = dict(name=name, port=port, id=device.identity(name))
        (device.STATE / name / "on").touch()
        if self.failure == "launch":
            raise RuntimeError("top-secret")

    def run_cmd(self, args, **kwargs):
        if args[0] == "du":
            return subprocess.check_output(args)
        self.assertEqual(args[0], "docker")
        if args[1] == "inspect":
            status = "running" if self.failure == "stop" else "exited"
            return f"container-{args[-1][3:]} sha256:abcd android:13 {status}".encode()
        if args[1] == "rm":
            if self.failure == "rm":
                raise OSError("failed")
            self.live.pop(args[-1].removeprefix("container-"))
            return b""
        if args[1] == "ps":
            return next((f"container-{n}".encode() for n in self.live if args[-1] == f"name=^/cp-{n}$"), b"")
        if args[1] == "image":
            if self.failure == "image":
                raise proxies.UserError("not found")
            return b"sha256:abcd"
        self.fail(args)

    def job(self, action="archive", name="one", fail=False, **kwargs):
        self.service.submit({"name": name, "action": action, **kwargs}, "tester", admin=True)
        self.service.pool.submit(lambda: None).result(timeout=10)
        state = self.service.jobs[name]
        self.assertFalse(state["busy"])
        self.assertEqual(bool(state["error"]), fail, state)
        self.assertNotIn("top-secret", json.dumps(self.service.list()))
        return self.service.list()["archives"]

    def config(self, bucket="private-bucket", **extra):
        cfg = dict(storage="s3", region="us-east-1", bucket=bucket, prefix="offsite/phones",
                   endpoint="", access_key_id="", secret_access_key="")
        cfg.update(extra)
        return cfg

    def test_local_roundtrip_preserves_identity_permissions_and_proxy(self):
        previous = self.live["one"]["id"]
        self.assertFalse(self.folder.exists())
        item, = self.job()
        self.assertFalse(self.live or self.routes)
        self.assertFalse((device.DATA / "one").exists())
        self.assertFalse((device.STATE / "one").exists())
        folder = self.folder / item["id"]
        self.assertEqual((folder / DATA).stat().st_mode & 0o777, 0o600)
        self.assertNotIn("top-secret", (folder / MANIFEST).read_text())
        self.assertRaises(ArchiveError, self.service.check_name, "one")
        self.seed("other", 5601)
        self.failure = "image"
        restored, = self.job("restore", id=item["id"])
        self.assertTrue(restored["restored"] and restored["active"])
        self.assertEqual(self.launches, [("one", 5602, "13", True, False, False, "rebuilt", "basic")])
        self.assertEqual(self.routes[5602]["password"], "top-secret")
        self.assertEqual(self.live["one"]["id"], previous)
        self.assertEqual((device.DATA / "one" / "prefs").stat().st_mode & 0o777, 0o640)
        self.assertTrue((device.DATA / "one" / "link").is_symlink())
        self.assertEqual((device.STATE / "one" / "meta.json").read_text(), '{"idle":10}')
        self.job("restore", id=item["id"], fail=True)
        self.assertEqual(len(self.launches), 1)
        self.live.pop("one")
        self.assertRaises(ArchiveError, self.service.check_name, "one")
        self.assertFalse(self.job("delete", id=item["id"]))
        self.service.check_name("one")

    def test_corrupt_file_and_manifest_are_rejected(self):
        item, = self.job()
        folder = self.folder / item["id"]
        payload = folder / DATA
        blob = payload.read_bytes()
        payload.write_bytes(blob[:-1] + bytes([blob[-1] ^ 1]))
        self.job("restore", id=item["id"], fail=True)
        self.assertFalse(self.launches or self.live or self.routes)
        manifest = folder / MANIFEST
        manifest.write_text(manifest.read_text().replace('"name":"one"', '"name":"two"'))
        with self.assertRaises(ArchiveError):
            self.service.submit(dict(action="restore", id=item["id"]), "tester")
        self.assertFalse((device.DATA / "two").exists())

    def test_stop_not_confirmed(self):
        self.failure = "stop"
        self.assertFalse(self.job(fail=True))
        self.assertTrue((device.DATA / "one" / "prefs").exists())
        self.assertTrue((device.STATE / "one" / "on").exists())

    def test_rm_failure_retains_original_and_verified_copy(self):
        self.failure = "rm"
        item, = self.job(fail=True)
        self.assertTrue(item["active"])
        self.assertTrue((device.STATE / "one" / "on").exists())
        self.assertTrue((device.DATA / "one" / "prefs").exists())
        self.assertTrue(self.routes[5601])

    def test_restore_failure_rolls_back_partial_container(self):
        item, = self.job()
        self.failure = "launch"
        self.job("restore", id=item["id"], fail=True)
        self.assertFalse(self.live or self.routes)
        self.assertFalse((device.STATE / "one").exists() or (device.DATA / "one").exists())
        self.failure = ""
        self.job("restore", id=item["id"])

    def test_s3_checksum_before_deleting_source_and_during_restore(self):
        self.service.submit(dict(action="configure", **self.config()), "tester", True)
        self.bucket.damage = True
        self.assertFalse(self.job(fail=True))
        self.assertTrue(self.live and self.routes)
        self.assertFalse(self.bucket.items)
        self.bucket.damage = False
        item, = self.job()
        self.assertEqual(len(self.bucket.items), 2)
        self.assertFalse((self.folder / item["id"] / DATA).exists())
        self.assertTrue((self.folder / item["id"] / MANIFEST).exists())
        self.service.submit(dict(action="configure", **self.config("new-bucket")), "tester", True)
        self.bucket.damage = True
        self.job("restore", id=item["id"], fail=True)
        self.assertFalse(self.live)
        self.bucket.damage = False
        self.job("restore", id=item["id"])
        self.assertTrue(self.live)
        self.bucket.fail_delete = True
        self.assertTrue(self.job("delete", id=item["id"], fail=True))
        self.bucket.fail_delete = False
        self.assertFalse(self.job("delete", id=item["id"]))
        self.assertFalse(self.bucket.items)

    def test_access_validation_batch_locks_and_private_settings(self):
        self.assertFalse(self.folder.exists())
        for action in ("configure", "test"):
            cmd = dict(action=action, **self.config())
            self.assertRaises(ArchiveError, self.service.submit, cmd, "tester")
            self.service.submit(cmd, "admin", admin=True)
        self.assertNotIn("settings", self.service.list())
        self.assertEqual(self.service.list(admin=True)["settings"],
                         self.config() | {"secret_saved": False})
        self.assertFalse(self.bucket.items)
        for cmd in (dict(action="archive", name="../one"), dict(action="delete", id="../"),
                    dict(action="archive", names=["one", "one"]), dict(action="archive", names=["one", "missing"]),
                    dict(action="configure", bucket="https://invalid")):
            self.assertRaises(ArchiveError, self.service.submit, cmd, "admin", True)
        self.leases.add("one")
        self.assertRaises(ArchiveError, self.service.submit, dict(action="archive", name="one"), "tester")
        self.leases.clear()
        self.seed("two", 5602)
        with device.lock("one"):
            cmd = dict(action="archive", names=["one", "two"], storage="local")
            self.service.submit(cmd, "tester")
            self.assertTrue(self.service.busy("one") and self.service.busy("two"))
            self.assertRaises(ArchiveError, self.service.submit, cmd, "tester")
        self.service.pool.submit(lambda: None).result(timeout=10)
        self.assertEqual(len(self.service.list()["archives"]), 2)
        self.assertFalse(self.bucket.items)

    def test_s3_endpoint_and_keys_are_saved_but_secret_is_write_only(self):
        cfg = self.config(endpoint="https://storage.yandexcloud.net/", region="ru-central1",
                          access_key_id="YCAexample123", secret_access_key="very-secret-value")
        self.service.submit(dict(action="test", **cfg), "admin", admin=True)
        self.service.submit(dict(action="configure", **cfg), "admin", admin=True)
        stored = json.loads((self.folder / "settings.json").read_bytes())
        self.assertEqual(stored["endpoint"], "https://storage.yandexcloud.net")
        self.assertEqual(stored["access_key_id"], "YCAexample123")
        self.assertEqual(stored["secret_access_key"], "very-secret-value")
        self.assertEqual((self.folder / "settings.json").stat().st_mode & 0o777, 0o600)
        visible = self.service.list(admin=True)["settings"]
        self.assertEqual(visible["secret_access_key"], "")
        self.assertTrue(visible["secret_saved"])
        self.assertEqual(visible["access_key_id"], "YCAexample123")
        self.assertNotIn("very-secret-value", json.dumps(self.service.list()))
        masked = {k: v for k, v in visible.items() if k != "secret_saved"}
        masked["bucket"] = "another-bucket"
        self.service.submit(dict(action="configure", **masked), "admin", True)
        self.assertEqual(json.loads((self.folder / "settings.json").read_bytes())["secret_access_key"],
                         "very-secret-value")

    def test_s3_endpoint_and_credentials_are_validated(self):
        for extra in ({"endpoint": "http://storage.yandexcloud.net"},
                      {"access_key_id": "YCAexample123"},
                      {"secret_access_key": "very-secret-value"},
                      {"endpoint": "https://storage.yandexcloud.net?x=1"}):
            with self.assertRaises(ArchiveError):
                archive_storage.settings(self.config(**extra))

    def test_space_gate_and_no_free_port(self):
        disk = shutil.disk_usage(self.base)._replace(free=0)
        with patch.object(shutil, "disk_usage", return_value=disk):
            self.assertFalse(self.job(fail=True))
        self.assertTrue(self.live)
        item, = self.job()
        with patch.object(shutil, "disk_usage", return_value=disk):
            self.job("restore", id=item["id"], fail=True)
        self.seed("a", 5601)
        self.seed("b", 5602)
        self.seed("c", 5603)
        self.job("restore", id=item["id"], fail=True)
        self.assertFalse(self.launches)

    def test_root_restore_requires_admin(self):
        self.live["one"]["root"] = True
        item, = self.job()
        self.assertRaises(ArchiveError, self.service.submit, dict(action="restore", id=item["id"]), "tester")
        self.assertFalse(self.launches)

    def test_proxy_preflight_blocks_until_explicit_override(self):
        self.routes[5601]["username"] = "demo_c_DE"
        item, = self.job()
        with patch.object(proxies, "check_direct", return_value=None):
            self.job("restore", id=item["id"], fail=True)
            self.assertFalse(self.launches)
        with patch.object(proxies, "check_direct", return_value={"ip": "203.0.113.10", "country": "US"}):
            self.job("restore", id=item["id"], fail=True)
            self.assertFalse(self.launches)
            self.job("restore", id=item["id"], allow_proxy_change=True)
        self.assertTrue(self.launches)


class S3ClientTest(unittest.TestCase):
    def test_saved_endpoint_and_keys_reach_boto3(self):
        state = {}

        class FakeSession:
            def __init__(self, **kw):
                state["session"] = kw

            def client(self, service, **kw):
                state["client"] = service, kw
                return object()

        class Config:
            def __init__(self, **kw):
                self.kw = kw

        boto3 = types.ModuleType("boto3")
        boto3.session = types.SimpleNamespace(Session=FakeSession)
        botocore = types.ModuleType("botocore")
        config = types.ModuleType("botocore.config")
        config.Config = Config
        botocore.config = config
        with patch.dict(sys.modules, {"boto3": boto3, "botocore": botocore, "botocore.config": config}):
            remote = archive_storage.S3({**archive_storage.DEFAULT, "bucket": "b", "region": "ru-central1",
                                         "endpoint": "https://storage.yandexcloud.net/", "access_key_id": "ID",
                                         "secret_access_key": "SECRET"})
        self.assertEqual(state["session"], {"aws_access_key_id": "ID", "aws_secret_access_key": "SECRET"})
        self.assertEqual(state["client"][0], "s3")
        self.assertEqual(state["client"][1]["endpoint_url"], "https://storage.yandexcloud.net")
        self.assertEqual(state["client"][1]["region_name"], "ru-central1")
        self.assertIsNone(remote.encryption)

    def test_missing_bucket_is_explained_and_cleanup_does_not_mask_it(self):
        class MissingBucket(Exception):
            response = {"Error": {"Code": "NoSuchBucket", "Message": "The specified bucket does not exist."}}

        class Client:
            def put_object(self, **kw):
                raise MissingBucket()

            def delete_object(self, **kw):
                raise MissingBucket()

        remote = archive_storage.S3.__new__(archive_storage.S3)
        remote.client, remote.bucket, remote.prefix, remote.encryption = Client(), "missing", "p", None
        with self.assertRaises(MissingBucket) as caught:
            remote.test()
        self.assertIn("Бакет S3 не найден", archive_storage.s3_error(caught.exception))


if __name__ == "__main__":
    unittest.main()
