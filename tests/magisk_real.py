"""Real Magisk download through magisk.py; only docker is faked."""
import gzip, pathlib, struct, sys, shutil
sys.path.insert(0, sys.argv[1]); import gapps, magisk
magisk.platform.machine = lambda: sys.argv[2]
def fake(a, timeout=60):
    if a[1] == "build":
        c = pathlib.Path(a[-1]); m = c / "system/etc/init/magisk"
        names = {x.name for x in m.iterdir()}; print(sorted(names))
        assert {"magisk", "magiskpolicy", "magiskinit", "magiskboot", "busybox", "init-ld", "util_functions.sh", "magisk.apk"} <= names
        want = {"aarch64": 183, "x86_64": 62}[sys.argv[2]]
        for n in names:
            if "." not in n: b = (m / n).read_bytes(); assert b[:4] == b"\x7fELF" and struct.unpack("<H", b[18:20])[0] == want, n
        rc = (c / "system/etc/init/bootanim.rc").read_bytes(); assert b"\r" not in rc and b"--post-fs-data" in rc and b"{" not in rc
        g = gzip.decompress((c / "system/etc/init/bootanim.rc.gz").read_bytes()); assert b"bootanimation" in g and b"agisk" not in g
        assert (c / "sbin").is_dir()
    return b""
magisk.run = fake; print(magisk.image("13", False)); print("REAL MAGISK PASSED")
