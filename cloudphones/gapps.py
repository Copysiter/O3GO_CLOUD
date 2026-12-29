import hashlib
import os
import platform
import shutil
import sqlite3
import tempfile
import threading
import urllib.request
import zipfile
from pathlib import Path

import images
from proxies import UserError, run

HERE = Path(__file__).resolve().parent
# MindTheGapps is built per CPU: arm64 by the MindTheGapps org, x86_64 by s1204IT's builder.
# Each entry: Android version -> (release stamp, sha256 of the .zip). x86_64 has only 13 (see images.VERSIONS).
PACKAGES = {
    "aarch64": {
        "13": ("20231025_200931", "3ff2edaa75406eb4214402fca6906d4b413ab50afdb1af033d9e396992338d0b"),
        "14": ("20250203_200051", "6e1c3616862ce5b33e2b96074f86ae846eb1351a26a980e1ed140f8a7e7a4fd6"),
        "15": ("20260915_032013", "e979601ef70b03d9214ea24ca7a103cb408ab102718fff38ec170a6ca03e263d"),
        "16": ("20261023_034858", "6929593937cd85541228e4e5db9cbb5455338bf33c75eabf610de632ac155810"),
    },
    "x86_64": {
        "13": ("20240226", "9fcb1531cb72df521bd49af5443f7a1b269ebb9c06d8f7dfa37b975da9ec0af1"),
    },
}


def _table():
    return PACKAGES.get(platform.machine(), {})


def versions():
    """Android versions for which Google services can be built on this server's CPU."""
    return tuple(_table())


def stamp(android):
    return _table()[android][0]


# The package's own installer drops these on low-memory devices.
OPTIONAL = {"GoogleTTS", "MarkupGoogle", "MarkupGoogle_v2", "SpeechServicesByGoogle", "talkback",
            "GoogleRestore", "Velvet", "VelvetTitan", "Wellbeing", "SetupWizard"}
build_lock = threading.Lock()


def download(url, digest, target):
    seen = hashlib.sha256()
    try:
        with urllib.request.urlopen(url, timeout=60) as source, open(target, "wb") as f:
            while chunk := source.read(1 << 20):
                seen.update(chunk)
                f.write(chunk)
    except OSError as e:
        raise UserError(f"Не удалось скачать пакет: {e}")
    if seen.hexdigest() != digest:
        raise UserError("Скачанный пакет повреждён или подменён, установка остановлена")


def unpack(archive, target):
    with zipfile.ZipFile(archive) as z:
        for item in z.infolist():
            parts = item.filename.split("/")
            if parts[0] == "system" and parts[1] != "addon.d" and not OPTIONAL & set(parts):
                z.extract(item, target)
    for folder, _, files in os.walk(target):
        os.chmod(folder, 0o755)
        for name in files:
            os.chmod(Path(folder, name), 0o644)


def image(android):
    table = _table()
    if android not in table:
        raise UserError("Google-сервисы доступны для Android: " + (", ".join(table) or "нет (процессор не поддерживается)"))
    stamp_, digest = table[android]
    arch = platform.machine()
    tag = f"cloudphones/google:{android}-{arch}-{stamp_}"
    if arch == "x86_64":
        # The old Google tag was built on the official x86 image without the ARM
        # translator.  Keep it separate and build this one on images.base().
        tag += "-ndk"
    with build_lock:
        if run(["docker", "images", "-q", tag]).strip():
            return tag
        if arch == "x86_64":
            name = f"MindTheGapps-{android}.0.0-x86_64-{stamp_}"
            url = f"https://github.com/s1204IT/MindTheGappsBuilder/releases/download/{stamp_}/{name}.zip"
        else:
            name = f"MindTheGapps-{android}.0.0-arm64-{stamp_}"
            url = f"https://github.com/MindTheGapps/{android}.0.0-arm64/releases/download/{name}/{name}.zip"
        work = Path(tempfile.mkdtemp(prefix="build-", dir=HERE))
        try:
            download(url, digest, work / "gapps.zip")
            context = work / "context"
            unpack(work / "gapps.zip", context)
            (context / "Dockerfile").write_text(
                f"FROM {images.base(android)}\nCOPY system /system\n", encoding="ascii")
            run(["docker", "build", "-t", tag, str(context)], timeout=1800)
        finally:
            shutil.rmtree(work)
    return tag


def device_code(data):
    folder = data / "data" / "com.google.android.gsf" / "databases"
    with tempfile.TemporaryDirectory() as temp:
        for name in ("gservices.db", "gservices.db-wal"):
            if (folder / name).exists():
                shutil.copy(folder / name, temp)
        path = Path(temp, "gservices.db")
        row = None
        if path.exists():
            db = sqlite3.connect(path)
            try:
                row = db.execute("SELECT value FROM main WHERE name = 'android_id'").fetchone()
            except sqlite3.Error:
                pass
            finally:
                db.close()
    if not row or not row[0]:
        raise UserError("Код ещё не готов. Телефону нужен интернет, подожди 2-3 минуты после включения")
    return str(row[0])
