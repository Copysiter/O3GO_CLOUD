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
DEFAULT = {"storage": "local", "bucket": "", "region": "", "prefix": "cloudphones",
           "endpoint": "", "access_key_id": "", "secret_access_key": ""}
NAME = re.compile(r"[a-z0-9][a-z0-9-]{0,23}")
ID = re.compile(r"[0-9a-f]{32}")
BLOCK = 1024 * 1024


class ArchiveError(UserError):
    """Only these messages are safe to return to a client."""


def endpoint_url(value):
    """Return a valid HTTPS endpoint, or an empty string for AWS defaults."""
    value = value.strip().rstrip("/") if isinstance(value, str) else value
    if not value:
        return ""
    try:
        url = urlsplit(value)
        url.port
    except ValueError:
        raise ArchiveError("Проверьте HTTPS-адрес S3") from None
    if (url.scheme != "https" or not url.hostname or url.username is not None
            or url.password is not None or url.query or url.fragment
            or any(c.isspace() for c in value)):
        raise ArchiveError("Проверьте HTTPS-адрес S3")
    return value


def settings(body):
    fields = {k: body.get(k, v) for k, v in DEFAULT.items()}
    if not all(isinstance(v, str) for v in fields.values()) or fields["storage"] not in ("local", "s3"):
        raise ArchiveError("Проверьте настройки хранилища")
    fields = {k: v.strip() for k, v in fields.items()}
    fields["endpoint"] = endpoint_url(fields["endpoint"])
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
    if fields["access_key_id"] or fields["secret_access_key"]:
        if not fields["access_key_id"] or not fields["secret_access_key"]:
            raise ArchiveError("Укажите access key id и secret access key вместе или оставьте оба пустыми")
        if (not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_+/=.-]{5,254}", fields["access_key_id"])
                or not 8 <= len(fields["secret_access_key"]) <= 256
                or not fields["secret_access_key"].isprintable()
                or any(c.isspace() for c in fields["secret_access_key"])):
            raise ArchiveError("Проверьте access key id и secret access key")
    return fields


def shown(config):
    """Settings as the admin UI receives them: the stored secret is write-only."""
    result = dict(config)
    result["secret_access_key"] = ""
    result["secret_saved"] = bool(config.get("secret_access_key"))
    return result


def s3_error(error):
    """An actionable message for common S3 failures (without the raw request)."""
    response = getattr(error, "response", None) or {}
    code = (response.get("Error") or {}).get("Code", "")
    if code in ("NoSuchBucket", "NotFound"):
        return "Бакет S3 не найден. Создайте его в аккаунте или проверьте имя и регион."
    if code == "AccessDenied":
        return "У ключа S3 нет прав на запись, чтение и удаление в этом бакете и папке."
    if code in ("InvalidAccessKeyId", "SignatureDoesNotMatch", "AuthorizationHeaderMalformed",
                "InvalidToken", "ExpiredToken", "TokenRefreshRequired"):
        return "S3 не принял access key ID или secret access key. Проверьте ключ сервисного аккаунта."
    if code in ("PermanentRedirect", "InvalidRegion", "IllegalLocationConstraintException"):
        return "Регион S3 не совпадает с регионом бакета."
    if code == "RequestTimeTooSkewed":
        return "Время на сервере расходится с временем S3. Проверьте синхронизацию часов."
    if "EndpointConnection" in type(error).__name__ or isinstance(error, TimeoutError):
        return "Не удалось подключиться к адресу S3. Проверьте endpoint и сеть сервера."
    return "Проверьте адрес S3, бакет, регион и ключи: запись, чтение и удаление не прошли."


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
        path = self.path / "settings.json"
        write(path, encoded(cfg))
        path.chmod(0o600)

    def _s3(self, item):
        """Use credentials/endpoint from the server config, target from the snapshot."""
        cfg = self.config()
        target = item.get("target") or {}
        for key in ("bucket", "prefix", "region", "endpoint"):
            if key in target:
                cfg[key] = target[key]
        return S3(cfg)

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
            self._s3(item).upload(item, staging / DATA, blob)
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
            self._s3(item).download(item, path)
        else:
            path = self.path / item["id"] / DATA
            if (path.is_symlink() or not path.is_file() or path.stat().st_size != item["size"] or
                    checksum(path) != item["sha256"]):
                raise ArchiveError("Локальная копия отсутствует или повреждена")
        return path

    def delete(self, item):
        if item["storage"] == "s3":
            remote = self._s3(item)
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
        endpoint = cfg.get("endpoint") or os.environ.get("CLOUDPHONES_S3_ENDPOINT") or None
        if endpoint:
            endpoint = endpoint_url(endpoint)
        session = {}
        if cfg.get("access_key_id"):
            session = dict(aws_access_key_id=cfg["access_key_id"],
                           aws_secret_access_key=cfg.get("secret_access_key", ""))
        self.client = boto3.session.Session(**session).client(
            "s3", region_name=cfg["region"] or None, endpoint_url=endpoint,
            config=Config(signature_version="s3v4", connect_timeout=8, read_timeout=90,
                          retries={"max_attempts": 3, "mode": "standard"}))
        # Yandex Object Storage accepts only aws:kms in this header, not AWS's
        # SSE-S3 value. Custom endpoints get encryption from the bucket defaults.
        self.encryption = None if endpoint else "AES256"
        self.bucket = cfg["bucket"]
        self.prefix = cfg["prefix"]

    def key(self, uid, file):
        return "/".join(filter(None, (self.prefix, uid, file)))

    def delete(self, uid, file):
        self.client.delete_object(Bucket=self.bucket, Key=self.key(uid, file))

    def _put_checked(self, uid, file, blob):
        address = dict(Bucket=self.bucket, Key=self.key(uid, file))
        extra = {"ServerSideEncryption": self.encryption} if self.encryption else {}
        self.client.put_object(**address, Body=blob, **extra)
        with closing(self.client.get_object(**address)["Body"]) as src:
            if src.read(len(blob) + 1) != blob:
                raise ArchiveError("Проверка записи в S3 не пройдена")

    def test(self):
        uid = ".check-" + secrets.token_hex(16)
        try:
            self._put_checked(uid, "test", secrets.token_bytes(32))
        except Exception:
            # Cleanup can fail for the same reason as the write. Do not mask the
            # original error with its own NoSuchBucket/AccessDenied response.
            with suppress(Exception):
                self.delete(uid, "test")
            raise
        self.delete(uid, "test")

    def upload(self, item, path, manifest):
        uid = item["id"]
        extra = {"ExtraArgs": {"ServerSideEncryption": self.encryption}} if self.encryption else {}
        self.client.upload_file(str(path), self.bucket, self.key(uid, DATA), **extra)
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
