#!/usr/bin/env python3
"""Локальный просмотр панели: настоящий panel.py, но Docker, ADB и прокси имитируются.

Ничего не устанавливает и не меняет в cloudphones/. Данные живут только в памяти
и во временной папке, пока открыт этот процесс.
"""

import argparse
import struct
import sys
import tempfile
import zlib
from http.server import ThreadingHTTPServer
from pathlib import Path


ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / "cloudphones"))

import gapps  # noqa: E402
import magisk  # noqa: E402
import panel  # noqa: E402
import proxies  # noqa: E402


def png(width=720, height=1520):
    """Простая картинка-заглушка вместо настоящего экрана Android."""
    palette = [
        (86, 112, 232), (66, 170, 150), (223, 154, 86), (183, 100, 190),
        (92, 164, 214), (212, 112, 112), (112, 160, 111), (164, 138, 90),
    ]
    rows = []
    for y in range(height):
        t = y / (height - 1)
        row = bytearray([int(18 + 18 * t), int(30 + 30 * t), int(48 + 42 * t)]) * width
        if y < 64:
            row = bytearray([10, 14, 24]) * width
        for i in range(8):
            left = 76 + (i % 4) * 152
            top = 180 + (i // 4) * 300
            if left <= 0:
                continue
            if top <= y < top + 112:
                start, end = left * 3, (left + 112) * 3
                r, g, b = palette[i]
                row[start:end] = bytes((r, g, b)) * 112
        if height - 160 <= y < height - 72:
            row[108 * 3:612 * 3] = bytes((38, 46, 64)) * 504
        rows.append(b"\x00" + row)

    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)

    header = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header)
            + chunk(b"IDAT", zlib.compress(b"".join(rows), 6)) + chunk(b"IEND", b""))


SCREEN = png()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8200)
    args = parser.parse_args()

    box = {}
    rules = set()
    temp = tempfile.TemporaryDirectory(prefix="cloudphones-preview-")
    work = Path(temp.name)
    panel.DATA = work / "data"
    panel.DATA.mkdir()
    proxies.DIR = work / "proxy"

    def fake_run(command, timeout=60):
        a = [str(part) for part in command]
        if a[:2] == ["docker", "ps"]:
            return "".join(
                f"{name}\t{state['state']}\t{state['port']}\t{state['android']}\t"
                f"{state['google']}\t{state['root']}\n"
                for name, state in box.items()
            ).encode()
        if a[:2] == ["docker", "run"]:
            name = a[a.index("--name") + 1]
            labels = dict(item.split("=", 1) for item in a if item.startswith("cloudphone."))
            box[name] = {
                "state": "running", "port": int(labels["cloudphone.port"]),
                "android": labels["cloudphone.android"], "google": labels["cloudphone.google"],
                "root": labels["cloudphone.root"],
            }
            return b"demo-container\n"
        if a[:2] == ["docker", "rm"]:
            box.pop(a[-1], None)
            return b""
        if a[:2] in (["docker", "start"], ["docker", "stop"]):
            box[a[-1]]["state"] = "running" if a[1] == "start" else "exited"
            return b""
        if a[0] == "adb":
            if len(a) > 1 and a[1] == "connect":
                return b"connected\n"
            if "screencap" in a:
                return SCREEN
            return b"Success\n"
        if a[0] == "curl":
            return b"203.0.113.7\n"
        if a[:3] == ["ip", "rule", "show"]:
            return b"demo\n" if a[4] in rules else b""
        if a[:3] == ["ip", "rule", "add"]:
            rules.add(a[4])
            return b""
        if a[:3] == ["ip", "rule", "del"]:
            rules.discard(a[4])
            return b""
        if a[0] == "systemctl":
            return b""
        return b""

    # Только имитация: настоящие модули скачивать и собирать образами не нужно.
    gapps.platform.machine = lambda: "aarch64"
    gapps.image = lambda android: f"demo/google:{android}"
    gapps.device_code = lambda _data: "4012345678901234567"
    magisk.image = lambda android, google: f"demo/magisk:{android}{'-google' if google else ''}"
    panel.run = proxies.run = gapps.run = magisk.run = fake_run
    panel.PORT = args.port

    # Несколько примеров, чтобы были видны состояния, прокси, Google и root.
    panel.create("demo-google", proxies.parse("203.0.113.10:1080:demo:secret", "socks5"), "14", True, False)
    panel.create("demo-root", None, "13", False, True)
    panel.create("old-test", None, "12", False, False)
    box["cp-old-test"]["state"] = "exited"

    server = ThreadingHTTPServer(("127.0.0.1", args.port), panel.Handler)
    print(f"Демо панели: http://127.0.0.1:{args.port}", flush=True)
    print("Это имитация: Docker, ADB, экран и прокси не настоящие. Ctrl+C — остановить.", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
        temp.cleanup()


if __name__ == "__main__":
    main()
