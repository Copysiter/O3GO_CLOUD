import gzip
import os
import platform
import re
import shutil
import tempfile
import threading
import zipfile
from pathlib import Path

import gapps
import images
from proxies import UserError, run

HERE = Path(__file__).resolve().parent
VERSIONS = ("12", "13", "14")
# A Magisk fork that installs into the system folder: a container has no boot image to patch.
RELEASE = "31.1"
URL = f"https://github.com/ayasa520/Magisk/releases/download/v{RELEASE}/Magisk-v{RELEASE}.apk"
DIGEST = "9d514204826bbe3765e6dbe1e958a9db97cb5c10a439b18125e63450ddf2cc3c"
ABIS = {"aarch64": "arm64-v8a", "x86_64": "x86_64"}
build_lock = threading.Lock()


def unpack(apk, abi, context):
    init = context / "system" / "etc" / "init"
    target = init / "magisk"
    target.mkdir(parents=True)
    (context / "sbin").mkdir()
    with zipfile.ZipFile(apk) as z:
        for item in z.namelist():
            tool = re.fullmatch(rf"lib/{abi}/lib([\w-]+)\.so", item)
            script = re.fullmatch(r"assets/([\w.-]+\.sh)", item)
            if tool or script:
                (target / (tool or script)[1]).write_bytes(z.read(item))
    shutil.copy(apk, target / "magisk.apk")
    # The Magisk app edits bootanim.rc when it updates itself and restores it from the .gz copy.
    rc = (HERE / "magisk.rc").read_bytes()
    (init / "bootanim.rc").write_bytes(rc)
    (init / "bootanim.rc.gz").write_bytes(gzip.compress(rc.split(b"# --- Magisk ---")[0]))
    for folder, _, files in os.walk(context):
        os.chmod(folder, 0o755)
        for name in files:
            tool = Path(folder) == target and "." not in name
            os.chmod(Path(folder, name), 0o755 if tool else 0o644)


def image(android, google):
    if android not in VERSIONS:
        raise UserError("Root (Magisk) доступен для Android 12, 13 и 14")
    abi = ABIS.get(platform.machine())
    if not abi:
        raise UserError("Magisk не поддерживает процессор этого сервера")
    base = gapps.image(android) if google else images.base(android)
    suffix = (f"-google-{gapps.stamp(android)}" if google else "-x86" if images.is_x86() else "")
    if google and images.is_x86():
        suffix += "-ndk"
    tag = f"cloudphones/magisk:{android}{suffix}-{RELEASE}"
    with build_lock:
        if run(["docker", "images", "-q", tag]).strip():
            return tag
        work = Path(tempfile.mkdtemp(prefix="build-", dir=HERE))
        try:
            gapps.download(URL, DIGEST, work / "magisk.apk")
            context = work / "context"
            unpack(work / "magisk.apk", abi, context)
            (context / "Dockerfile").write_text(
                f"FROM {base}\nCOPY sbin /sbin\nCOPY system /system\n", encoding="ascii")
            run(["docker", "build", "-t", tag, str(context)], timeout=1800)
        finally:
            shutil.rmtree(work)
    return tag
