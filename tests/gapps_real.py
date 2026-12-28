"""Real downloads through gapps.py; only docker is faked."""
import pathlib, sys
from concurrent.futures import ThreadPoolExecutor
sys.path.insert(0, sys.argv[1]); import gapps, threading
class NoLock:
    def __enter__(s): pass
    def __exit__(s, *a): pass
gapps.build_lock = NoLock(); gapps.HERE = pathlib.Path(sys.argv[2]); gapps.platform.machine = lambda: "aarch64"
seen = {}
def fake(a, timeout=60):
    if a[1] == "build":
        c = pathlib.Path(a[-1]); f = [x for x in c.rglob("*") if x.is_file()]
        seen[a[3]] = (len(f), sum(x.stat().st_size for x in f) // 10**6, sorted(x.name for x in f if x.suffix == ".apk"))
    return b""
gapps.run = fake
with ThreadPoolExecutor(4) as ex: list(ex.map(gapps.image, gapps.PACKAGES))
for k, v in sorted(seen.items()):
    print(k, v); assert {"GmsCore.apk", "Phonesky.apk", "GoogleServicesFramework.apk"} <= set(v[2])
try: gapps.download("https://github.com/MindTheGapps/14.0.0-arm64/releases/download/MindTheGapps-14.0.0-arm64-20250203_200051/release.x509.pem", "0" * 64, gapps.HERE / "bad"); raise SystemExit("FAIL")
except gapps.UserError: print("PASS wrong checksum refused")
print("REAL PACKAGES PASSED")
