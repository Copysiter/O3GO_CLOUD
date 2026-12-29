import re
import time
import zipfile
import zlib

import device
import files
from proxies import UserError

ID = re.compile(r"[A-Za-z][A-Za-z0-9._-]{0,63}")
UPLOAD = "/data/local/tmp/panel-module.zip"
LIST = """cd /data/adb/modules 2>/dev/null || exit 0
for m in *; do
  [ -f "$m/module.prop" ] || continue
  s=on; [ -e "$m/disable" ] && s=off; [ -e "$m/update" ] && s=update; [ -e "$m/remove" ] && s=remove
  echo "@@$s $m"; head -c 4096 "$m/module.prop" | grep -E '^(name|version|description)='
done; true"""
CHANGES = {"enable": "rm -f {0}/disable {0}/remove", "disable": "touch {0}/disable", "remove": "touch {0}/remove"}
CERT_MODULE = "trustusercerts"


def need_root(name):
    if not device.find(name)["root"]:
        raise UserError("Модули ставятся только на телефон с Root (Magisk)")


def check(path):
    try:
        with zipfile.ZipFile(path) as z:
            info = z.getinfo("module.prop")
            if info.file_size > 65536 or sum(x.file_size for x in z.infolist()) > 1024 ** 3:
                raise UserError("Модуль слишком большой")
            found = re.search(r"^id=(.*?)\s*$", z.read(info).decode("utf-8", "replace"), re.M)
    except (zipfile.BadZipFile, KeyError, RuntimeError, zlib.error):
        raise UserError("Это не модуль Magisk: нужен ZIP с файлом module.prop")
    if not found or not ID.fullmatch(found[1]):
        raise UserError("В модуле неверный id")
    return found[1]


def install(name, path):
    need_root(name)
    module = check(path)
    device.adb(name, "push", str(path), UPLOAD, timeout=120)
    try:
        device.as_root(name, f"/sbin/magisk --install-module {UPLOAD}", timeout=300)
    finally:
        device.as_root(name, f"rm -f {UPLOAD}")
    return module


def listing(name):
    need_root(name)
    found = []
    for line in device.as_root(name, LIST).decode("utf-8", "replace").splitlines():
        if line.startswith("@@"):
            state, _, module = line[2:].partition(" ")
            found.append({"id": module, "state": state})
        elif found and "=" in line:
            key, _, value = line.partition("=")
            found[-1].setdefault(key, value[:300])
    return found


def change(name, module, what):
    need_root(name)
    if not ID.fullmatch(module) or what not in CHANGES:
        raise UserError("Неверные данные запроса")
    path = f"/data/adb/modules/{module}"
    device.as_root(name, f"[ -d {path} ] && " + CHANGES[what].format(path))


def add_certs(name):
    """Install AlwaysTrustUserCerts once. True means the phone needs a restart."""
    done = device.folder(name) / "certs"
    if done.exists():
        return False
    # On a freshly booted Magisk the first installer invocation can report
    # "Done" before all module files are unpacked.  Do not leave a marker for
    # an empty shell: verify the payload and retry the install if needed.
    for attempt in range(3):
        install(name, files.get("trustusercerts.zip"))
        try:
            check = device.as_root(
                name, f"([ -f /data/adb/modules/{CERT_MODULE}/service.sh ] || "
                      f"[ -f /data/adb/modules_update/{CERT_MODULE}/service.sh ]) && "
                      f"([ -f /data/adb/modules/{CERT_MODULE}/post-fs-data.sh ] || "
                      f"[ -f /data/adb/modules_update/{CERT_MODULE}/post-fs-data.sh ]) && echo OK", timeout=30)
        except UserError:
            check = b""
        if check.strip() == b"OK":
            break
        time.sleep(2)
    else:
        raise UserError("Модуль сертификатов установился не полностью")
    done.touch()
    return True


def certs_on(name):
    return (device.folder(name) / "certs").exists() and not (device.folder(name) / "certs-off").exists()
