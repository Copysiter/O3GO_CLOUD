import hashlib
import threading
from pathlib import Path

import gapps

FILES = Path(__file__).resolve().parent / "files"
GITHUB = "https://github.com/"
PINNED = {
    "adbkeyboard.apk": ("senzhk/ADBKeyBoard/releases/download/v2.5-dev/keyboardservice-debug.apk",
                        "41a8a0996d7397a2390d1ca16a75cb66c4a7bdaa89cf4e63600a4d3fb346fbbb"),
}
lock = threading.Lock()


def get(name):
    url, digest = PINNED[name]
    path = FILES / name
    with lock:
        if path.exists() and hashlib.sha256(path.read_bytes()).hexdigest() == digest:
            return str(path)
        FILES.mkdir(mode=0o700, exist_ok=True)
        temp = path.with_name(name + ".tmp")
        try:
            gapps.download(GITHUB + url, digest, temp)
            temp.replace(path)
        finally:
            temp.unlink(missing_ok=True)
    return str(path)
