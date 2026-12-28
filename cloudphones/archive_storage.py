"""Private archive index. Only the server signs snapshots and chooses an S3 endpoint."""
import hashlib
import hmac
import json
import os
import re
import secrets
import shutil
import tempfile
from contextlib import closing, suppress
from pathlib import Path
from urllib.parse import urlsplit

from proxies import UserError

DATA = "data.tar.zst"
MANIFEST = "manifest.json"
DEFAULT = {"storage": "local", "bucket": "", "region": "", "prefix": "cloudphones"}
NAME = re.compile(r"[a-z0-9][a-z0-9-]{0,23}")
ID = re.compile(r"[0-9a-f]{32}")
BLOCK = 1024 * 1024


class ArchiveError(UserError):
    """Only these messages are safe to return to a client."""


def settings(body):
    fields = {k: body.get(k, v) for k, v in DEFAULT.items()}
    if not all(isinstance(v, str) for v in fields.values()) or fields["storage"] not in ("local", "s3"):
        raise ArchiveError("Проверьте настройки хранилища")
    fields = {k: v.strip() for k, v in fields.items()}
    fields["prefix"] = fields["prefix"].strip("/")
    bucket = fields["bucket"]
    if bucket or fields["storage"] == "s3":
        if (not re.fullmatch(r"[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]", bucket)
                or ".." in bucket or re.fullmatch(r"[0-9.]+", bucket)):
            raise ArchiveError("Введите имя бакета S3 без адреса и пути")
    if fields["region"] and not re.fullmatch(r"[a-z0-9-]{1,63}", fields["region"]):
        raise ArchiveError("Проверьте регион S3")
    if not re.fullmatch(r"[a-zA-Z0-9_/-]{0,160}", fields["prefix"]) or "//" in fields["prefix"]:
        raise ArchiveError("Для папки S3 подходят латиница, цифры, дефис, подчёркивание и /")
    return fields


def encoded(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()


def sync(path):
    fd = os.open(path, os.O_RDONLY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def write(path, data):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as out:
        try:
            out.write(data)
            out.flush()
            os.fsync(out.fileno())
            os.replace(out.name, path)
            sync(path.parent)
        finally:
            Path(out.name).unlink(missing_ok=True)


def checksum(path):
    digest = hashlib.sha256()
    with path.open("rb") as src:
        for chunk in iter(lambda: src.read(BLOCK), b""):
            digest.update(chunk)
    return digest.hexdigest()


class Store:
    def __init__(self, path):
        self.path = Path(path)

    def prepare(self):
        if self.path.is_symlink():
            raise ArchiveError("Проверьте папку архива")
        self.path.mkdir(mode=0o700, parents=True, exist_ok=True)
        self.path.chmod(0o700)

    def config(self):
        path = self.path / "settings.json"
        if not path.exists():
            return DEFAULT.copy()
        try:
            return settings(json.loads(path.read_bytes()))
        except (ValueError, AttributeError, OSError):
            raise ArchiveError("Не удалось прочитать настройки архива") from None

    def save(self, cfg):
        self.prepare()
        write(self.path / "settings.json", encoded(cfg))

    def _signature(self, item, create=False):
        key = self.path / ".key"
        if create and not key.exists() and not any(self.path.glob("[!.]*/manifest.json")):
            write(key, secrets.token_bytes(32))
        if not key.is_file() or key.stat().st_size != 32:
            raise ArchiveError("Восстановите ключ проверки архива из резервной копии")
        return hmac.digest(key.read_bytes(), encoded(item), "sha256").hex()

    def publish(self, staging, item):
        # The local manifest remains authoritative even if the bucket is modified.
        blob = encoded(dict(item, signature=self._signature(item, create=True)))
        write(staging / MANIFEST, blob)
        if item["storage"] == "s3":
            S3(item["target"]).upload(item, staging / DATA, blob)
            (staging / DATA).unlink()
        sync(staging)
        staging.rename(self.path / item["id"])
        sync(self.path)
        if self.get(item["id"]) != item:
            raise ArchiveError("Не удалось проверить сохранённое описание архива")

    def get(self, key):
        if not isinstance(key, str) or not ID.fullmatch(key):
            raise ArchiveError("Неверный номер архива")
        folder = self.path / key
        try:
            if folder.is_symlink():
                raise ValueError()
            item = json.loads((folder / MANIFEST).read_bytes())
            signature = item.pop("signature")
            if (not hmac.compare_digest(signature, self._signature(item)) or
                    item["id"] != key or item["version"] != 1 or not NAME.fullmatch(item["name"])):
                raise ValueError()
            return item
        except FileNotFoundError:
            raise ArchiveError("Файл описания архива не найден") from None
        except (OSError, KeyError, TypeError, ValueError, AttributeError):
            raise ArchiveError("Не удалось проверить описание архива") from None

    def items(self):
        if self.path.exists():
            for folder in self.path.iterdir():
                if ID.fullmatch(folder.name):
                    yield self.get(folder.name)

    def fetch(self, item, staging):
        if item["storage"] == "s3":
            path = staging / DATA
            S3(item["target"]).download(item, path)
        else:
            path = self.path / item["id"] / DATA
            if (path.is_symlink() or not path.is_file() or path.stat().st_size != item["size"] or
                    checksum(path) != item["sha256"]):
                raise ArchiveError("Локальная копия отсутствует или повреждена")
        return path

    def delete(self, item):
        if item["storage"] == "s3":
            remote = S3(item["target"])
            remote.delete(item["id"], DATA)
            remote.delete(item["id"], MANIFEST)
        folder = self.path / item["id"]
        # Remove the index entry atomically, after both remote deletes succeed.
        tombstone = folder.with_name(".deleted-" + folder.name)
        folder.rename(tombstone)
        sync(self.path)
        shutil.rmtree(tombstone)


class S3:
    def __init__(self, cfg):
        if not cfg["bucket"]:
            raise ArchiveError("Сначала укажите бакет S3")
        try:
            import boto3
            from botocore.config import Config
        except ImportError:
            raise ArchiveError("На сервере нужен пакет python3-boto3") from None
        endpoint = os.environ.get("CLOUDPHONES_S3_ENDPOINT") or None
        if endpoint:
            url = urlsplit(endpoint)
            if url.scheme != "https" or not url.hostname or url.username or url.password or url.query or url.fragment:
                raise ArchiveError("Проверьте HTTPS-адрес S3 на сервере")
        self.client = boto3.session.Session().client(
            "s3", region_name=cfg["region"] or None, endpoint_url=endpoint,
            config=Config(signature_version="s3v4", connect_timeout=8, read_timeout=90,
                          retries={"max_attempts": 3, "mode": "standard"}))
        self.bucket = cfg["bucket"]
        self.prefix = cfg["prefix"]

    def key(self, uid, file):
        return "/".join(filter(None, (self.prefix, uid, file)))

    def delete(self, uid, file):
        self.client.delete_object(Bucket=self.bucket, Key=self.key(uid, file))

    def _put_checked(self, uid, file, blob):
        address = dict(Bucket=self.bucket, Key=self.key(uid, file))
        self.client.put_object(**address, Body=blob, ServerSideEncryption="AES256")
        with closing(self.client.get_object(**address)["Body"]) as src:
            if src.read(len(blob) + 1) != blob:
                raise ArchiveError("Проверка записи в S3 не пройдена")

    def test(self):
        uid = ".check-" + secrets.token_hex(16)
        try:
            self._put_checked(uid, "test", secrets.token_bytes(32))
        finally:
            self.delete(uid, "test")

    def upload(self, item, path, manifest):
        uid = item["id"]
        self.client.upload_file(str(path), self.bucket, self.key(uid, DATA),
                                ExtraArgs={"ServerSideEncryption": "AES256"})
        try:
            # Multipart ETags are not file hashes. Read back the entire object.
            self.download(item, None)
            self._put_checked(uid, MANIFEST, manifest)
        except Exception:
            for file in (MANIFEST, DATA):
                with suppress(Exception):
                    self.delete(uid, file)
            raise

    def download(self, item, path):
        digest = hashlib.sha256()
        size = 0
        response = self.client.get_object(Bucket=self.bucket, Key=self.key(item["id"], DATA))
        with closing(response["Body"]) as src, open(path or os.devnull, "wb") as out:
            for chunk in iter(lambda: src.read(BLOCK), b""):
                size += len(chunk)
                if size > item["size"]:
                    raise ArchiveError("Размер объекта S3 не совпадает с архивом")
                digest.update(chunk)
                out.write(chunk)
        if size != item["size"] or digest.hexdigest() != item["sha256"]:
            raise ArchiveError("Контрольная сумма объекта S3 не совпадает с архивом")
