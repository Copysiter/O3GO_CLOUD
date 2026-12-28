"""Bundle the pinned SVG assets and an offline catalogue. No network access."""
import json
import re
import zipfile
from pathlib import Path
from xml.etree import ElementTree

root = Path(__file__).resolve().parent
source = root / "node_modules/flag-icons"
version = json.loads((source / "package.json").read_bytes())["version"]
countries = json.loads((source / "country.json").read_bytes())
target = root.parent / "cloudphones/flags.zip"
files = {"LICENSE.txt": (source / "LICENSE").read_bytes(), "country.json": (source / "country.json").read_bytes()}
gallery = (root / "assets/flags.html").read_text(encoding="utf-8")
files["index.html"] = gallery.replace("__VERSION__", version).replace(
    "__FLAGS__", json.dumps(countries, ensure_ascii=False).replace("</", "<\\/")).encode()
for item in countries:
    code = item["code"]
    if not re.fullmatch("[a-z0-9-]+", code):
        raise ValueError(code)
    for size in ("4x3", "1x1"):
        path = f"flags/{size}/{code}.svg"
        if path in files or path != item["flag_" + size]:
            raise ValueError(path)
        data = (source / path).read_bytes()
        if ElementTree.fromstring(data).tag != "{http://www.w3.org/2000/svg}svg":
            raise ValueError(path)
        files[path] = data
with zipfile.ZipFile(target.with_suffix(".zip.next"), "w") as archive:
    for name, data in files.items():
        info = zipfile.ZipInfo(name)
        info.external_attr = 0o100644 << 16
        archive.writestr(info, data, compress_type=zipfile.ZIP_DEFLATED)
target.with_suffix(".zip.next").replace(target)
print(f"flag-icons {version} · {len(countries) * 2} SVG")
