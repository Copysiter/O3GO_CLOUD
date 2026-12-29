"""APK files and sets of APKs kept on the server, to install on any number of phones."""
import os
import re
import shutil
import stat
import struct
import tempfile
import zipfile
import zlib
from functools import lru_cache
from pathlib import Path

import device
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


def _package_id(xml):
    """Read the root package attribute of a compiled Android XML manifest."""
    def word(offset):
        return struct.unpack_from("<I", xml, offset)[0]

    def string(index):
        if index >= count:
            raise ValueError("invalid string index")
        pos = strings + word(offsets + 4 * index)
        if utf8:
            # UTF-16 character count followed by UTF-8 byte count.
            pos += 2 if xml[pos] & 128 else 1
            length = xml[pos]
            pos += 1
            if length & 128:
                length = ((length & 127) << 8) | xml[pos]
                pos += 1
            return xml[pos:pos + length].decode("utf-8")
        length = struct.unpack_from("<H", xml, pos)[0]
        # Package identifiers and attribute names are short.
        if length >= 32768:
            raise ValueError("oversized string")
        return xml[pos + 2:pos + 2 + length * 2].decode("utf-16le")

    if xml[:4] != b"\x03\x00\x08\x00":
        return None
    pos, count = 8, 0
    while pos < len(xml):
        kind, header, size = struct.unpack_from("<HHI", xml, pos)
        if not 8 <= header <= size <= len(xml) - pos:
            return None
        if kind == 1:  # RES_STRING_POOL_TYPE
            offsets, count = pos + header, word(pos + 8)
            utf8 = word(pos + 16) & 0x100
            strings = pos + word(pos + 20)
        elif kind == 0x102:  # RES_XML_START_ELEMENT_TYPE
            tag = pos + header
            if string(word(tag + 4)) != "manifest":
                return None
            start, stride, total = struct.unpack_from("<HHH", xml, tag + 8)
            if stride < 20 or header + start + stride * total > size:
                return None
            for i in range(total):
                attr = tag + start + i * stride
                if word(attr) == 0xffffffff and string(word(attr + 4)) == "package":
                    raw = word(attr + 8)
                    name = string(word(attr + 16) if raw == 0xffffffff else raw)
                    return name if re.fullmatch(r"[A-Za-z][A-Za-z0-9._]{0,254}", name) else None
            break
        pos += size
    return None


@lru_cache(maxsize=256)
def _package(path, base, modified):
    def read(apk):
        with apk.open("AndroidManifest.xml") as manifest:
            return _package_id(manifest.read(4 << 20))

    try:
        with zipfile.ZipFile(path) as z:
            if not base:
                return read(z)
            with z.open(base) as part, zipfile.ZipFile(part) as apk:
                return read(apk)
    except (OSError, KeyError, ValueError, IndexError, struct.error, zipfile.BadZipFile, zlib.error, RuntimeError, EOFError):
        # A missing or unreadable manifest must not turn into a false zero.
        return None


def _data_dir(name, subdir):
    """Open one directory in the phone's /data tree without following guest symlinks."""
    flags = os.O_DIRECTORY | os.O_NOFOLLOW
    folder = os.open(device.DATA / name, flags)
    try:
        return os.open(subdir, flags, dir_fd=folder)
    finally:
        os.close(folder)


def _packages(name):
    """Android maintains packages.list on disk, including while powered off."""
    try:
        system = _data_dir(name, "system")
        try:
            fd = os.open("packages.list", os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=system)
        finally:
            os.close(system)
        with os.fdopen(fd, "rb") as f:
            info = os.fstat(fd)
            if not stat.S_ISREG(info.st_mode) or not 0 < info.st_size <= 4 << 20:
                return None
            return {line.partition(b" ")[0].decode("ascii") for line in f.read(4 << 20).splitlines() if b" " in line} or None
    except (OSError, ValueError):
        return None


def installed(name):
    """Only packages with code in /data/app. Match Android's package list to
    exclude leftovers and temporary files. Android 11+ uses an extra ~~ directory.
    """
    packages = _packages(name)
    if packages is None:
        return None

    def scan(folder, top):
        try:
            with os.scandir(folder) as entries:
                for entry in entries:
                    if not entry.is_dir(follow_symlinks=False):
                        continue
                    if top and entry.name.startswith("~~"):
                        child = os.open(entry.name, os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=folder)
                        yield from scan(child, False)
                    else:
                        yield entry.name.partition("-")[0]
        finally:
            os.close(folder)

    try:
        return sorted(packages.intersection(scan(_data_dir(name, "app"), True)))
    except OSError:
        return None


def listing(phones=None):
    files = sorted((p for p in DIR.glob("*") if NAME.fullmatch(p.name)), key=lambda p: p.name.lower()) if DIR.exists() else []
    result = []
    packages = {p["name"]: _packages(p["name"]) for p in phones or []} if files else {}
    for p in files:
        parts, cpus = look(p)
        info = p.stat()
        item = {"file": p.name, "size": info.st_size, "time": int(info.st_mtime),
                "cpus": cpus, "parts": len(parts or [1])}
        if phones is not None:
            base = parts and next((n for n in parts if Path(n).name.lower() in ("base.apk", "base-master.apk")), parts[0])
            package = _package(p, base, info.st_mtime_ns)
            item["package"] = package
            if package:
                item["installed"] = [name for name, ids in packages.items() if ids and package in ids]
                item["unreadable"] = sum(ids is None for ids in packages.values())
        result.append(item)
    return result


def put(name, path):
    # Make the installer source look like the store on phones where GMS lives.
    # This is only installerPackageName, not a Play install session or integrity bypass.
    store = ("-i", "com.android.vending")
    parts, _ = look(path)
    if parts is None:
        return adb(name, "install", *store, "-r", str(path), timeout=600)
    supported = adb(name, "shell", "getprop", "ro.product.cpu.abilist").decode("ascii", "replace").strip().split(",")
    with tempfile.TemporaryDirectory() as folder, zipfile.ZipFile(path) as z:
        files = []
        for i, part in enumerate(suitable(parts, supported)):
            files.append(str(Path(folder) / f"{i}.apk"))   # our own names: those in the set are not trusted
            with z.open(part) as source, open(files[-1], "wb") as target:
                shutil.copyfileobj(source, target)
        return adb(name, "install-multiple", *store, "-r", *files, timeout=600)


def install(name, file):
    put(name, find(file))


def remove(file):
    find(file).unlink()
