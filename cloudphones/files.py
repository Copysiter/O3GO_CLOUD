import hashlib
import threading
from pathlib import Path

import gapps

FILES = Path(__file__).resolve().parent / "files"
GITHUB = "https://github.com/"
PINNED = {
    "pcapdroid.apk": ("emanuele-f/PCAPdroid/releases/download/v2.0.5/PCAPdroid_v2.0.5.apk",
                      "3568ed4b172269e23f0e22930ef49f15bb98816c1411cceddfae5765a1b383b7"),
    "adbkeyboard.apk": ("senzhk/ADBKeyBoard/releases/download/v2.5-dev/keyboardservice-debug.apk",
                        "41a8a0996d7397a2390d1ca16a75cb66c4a7bdaa89cf4e63600a4d3fb346fbbb"),
    "trustusercerts.zip": ("NVISOsecurity/AlwaysTrustUserCerts/releases/download/v1.3/AlwaysTrustUserCerts_v1.3.zip",
                           "9634726200a54f73d63d4168f6524a6e22c4d9c46c48107df8d51e0806ce4612"),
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
