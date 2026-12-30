"""Files to and from the phone's shared storage, never its private data."""
import re
import shlex
import time

from device import adb
from proxies import UserError

ROOT = "/sdcard/"
FOLDERS = ("Download", "Pictures", "DCIM", "Movies", "Documents", "Music")
NAME = re.compile(r"[\w()+][\w .()+,&=@-]{0,119}")
CAMERA = (".jpg", ".jpeg", ".png", ".gif", ".webp", ".heic", ".heif", ".bmp",
          ".mp4", ".3gp", ".mkv", ".mov", ".webm", ".avi", ".m4v")
LIMIT = 1024 ** 3
WAIT = 25


def wait_storage(name):
    """Shared storage appears some seconds after Android has started; until then it looks empty.
    ADB may also drop the connection once at that time."""
    end = time.monotonic() + WAIT
    while True:
        try:
            if b"yes" in adb(name, "shell", f"[ -d {ROOT}Android ] && echo yes; true"):
                return
        except UserError:
            pass
        if time.monotonic() > end:
            raise UserError("Память телефона ещё подключается. Попробуй через полминуты")
        time.sleep(1)


def listing(name):
    wait_storage(name)
    places = " ".join(ROOT + x + "/" for x in FOLDERS)
    out = adb(name, "shell", f"find {places} -maxdepth 4 -type f -not -path '*/PCAPdroid/*' -not -name '.*' "
                             "-exec stat -c '%s %Y %n' {} + 2>/dev/null | head -n 500; true").decode("utf-8", "replace")
    found = []
    for line in out.splitlines():
        m = re.fullmatch(r"(\d+) (\d+) /sdcard/(.+)", line)
        if m:
            found.append({"path": m[3], "size": int(m[1]), "time": int(m[2])})
    return sorted(found, key=lambda x: x["time"], reverse=True)


def place(path):
    parts = path.split("/")
    if len(parts) < 2 or parts[0] not in FOLDERS or not path.isprintable() or any(x in ("", ".", "..") for x in parts):
        raise UserError("Такого файла нет")
    return ROOT + path


def fetch(name, path, target):
    wait_storage(name)
    size = adb(name, "shell", f"stat -L -c %s {shlex.quote(place(path))} 2>/dev/null || true").strip()
    if not size.isdigit():
        raise UserError("Такого файла нет")
    if int(size) > LIMIT:
        raise UserError("Файл больше 1 ГБ")
    adb(name, "pull", place(path), target, timeout=600)


def put(name, file, uploaded):
    if not NAME.fullmatch(file):
        raise UserError("Имя файла: буквы, цифры, пробел и простые знаки, до 120 символов")
    wait_storage(name)
    folder = "DCIM/Camera" if file.lower().endswith(CAMERA) else "Download"
    adb(name, "shell", f"mkdir -p {ROOT}{folder}")
    adb(name, "push", uploaded, f"{ROOT}{folder}/{file}", timeout=600)
    # Lets the gallery and other apps see it at once.
    adb(name, "shell", "content call --uri content://media --method scan_volume --arg external_primary >/dev/null 2>&1 || true", timeout=120)
