"""APK files and sets of APKs kept on the server, to install on any number of phones."""
import re
import shutil
import tempfile
import zipfile
from pathlib import Path

from device import adb
from proxies import UserError

DIR = Path(__file__).resolve().parent / "library"
NAME = re.compile(r"[\w()+][\w .()+-]{0,110}\.(?:apk|xapk|apks|apkm)", re.I)
CPU_PART = re.compile(r"(?:.*[._-])?(arm64_v8a|armeabi_v7a|armeabi|x86_64|x86)\.apk", re.I)
LIMIT = 3 * 1024 ** 3   # unpacked


def find(file):
    path = DIR / file
    if not NAME.fullmatch(file) or not path.is_file():
        raise UserError("Такого приложения в библиотеке нет")
    return path


def look(path):
    """(names of APKs inside a set or None for a single APK, processors)"""
    try:
        with zipfile.ZipFile(path) as z:
            names = z.namelist()
            if "AndroidManifest.xml" in names:
                return None, libraries(names)
            parts = [n for n in names if n.lower().endswith(".apk")]
            if not parts:
                raise UserError("Это не APK и не набор APK")
            if any(n.lower().endswith(".obb") for n in names):
                raise UserError("В наборе есть файлы .obb, такие приложения панель пока не ставит")
            if len(parts) > 200 or sum(z.getinfo(n).file_size for n in parts) > LIMIT:
                raise UserError("Набор слишком большой")
            found = {m[1].lower().replace("armeabi_v7a", "armeabi-v7a").replace("arm64_v8a", "arm64-v8a")
                     for n in parts if (m := CPU_PART.fullmatch(Path(n).name))}
            for n in parts if not found else ():
                with z.open(n) as f, zipfile.ZipFile(f) as inner:
                    found.update(libraries(inner.namelist()))
            return parts, sorted(found)
    except zipfile.BadZipFile:
        raise UserError("Файл повреждён или это не APK")


def libraries(names):
    return sorted({n.split("/")[1] for n in names if re.fullmatch(r"lib/[^/]+/.+", n)})


def suitable(parts, supported):
    """Parts for other processors would be refused. Languages and screen sizes do no harm."""
    cpu = {n: m[1].lower().replace("_v", "-v") for n in parts if (m := CPU_PART.fullmatch(Path(n).name))}
    best = next((c for c in supported if c in cpu.values()), None)
    if cpu and not best:
        raise UserError("В наборе нет части для процессора этого телефона")
    return [n for n in parts if n not in cpu or cpu[n] == best]


def add(file, uploaded):
    if not NAME.fullmatch(file):
        raise UserError("Имя файла: буквы, цифры, пробел, точка, дефис и .apk, .xapk, .apks или .apkm в конце")
    look(uploaded)
    DIR.mkdir(mode=0o700, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=DIR) as tmp:
        with open(uploaded, "rb") as source:
            shutil.copyfileobj(source, tmp)
        tmp.flush()
        try:
            (DIR / file).hardlink_to(tmp.name)
        except FileExistsError:
            raise UserError("Файл с таким именем уже есть в библиотеке")


def listing():
    files = sorted((p for p in DIR.glob("*") if NAME.fullmatch(p.name)), key=lambda p: p.name.lower()) if DIR.exists() else []
    result = []
    for p in files:
        parts, cpus = look(p)
        result.append({"file": p.name, "size": p.stat().st_size, "time": int(p.stat().st_mtime),
                       "cpus": cpus, "parts": len(parts or [1])})
    return result


def put(name, path):
    parts, _ = look(path)
    if parts is None:
        return adb(name, "install", "-r", str(path), timeout=600)
    supported = adb(name, "shell", "getprop", "ro.product.cpu.abilist").decode("ascii", "replace").strip().split(",")
    with tempfile.TemporaryDirectory() as folder, zipfile.ZipFile(path) as z:
        files = []
        for i, part in enumerate(suitable(parts, supported)):
            files.append(str(Path(folder) / f"{i}.apk"))   # our own names: those in the set are not trusted
            with z.open(part) as source, open(files[-1], "wb") as target:
                shutil.copyfileobj(source, target)
        return adb(name, "install-multiple", "-r", *files, timeout=600)


def install(name, file):
    put(name, find(file))


def remove(file):
    find(file).unlink()
