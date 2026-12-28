import json
import os
import re
import shlex
import shutil
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import gapps
import magisk
import panel_runtime as runtime
import proxies
from proxies import UserError, run

HERE = Path(__file__).resolve().parent
DATA = HERE / "data"
PORT = 8200
VERSIONS = ("12", "13", "14", "15", "16")
ADB_PORTS = range(5601, 5701)
DISPLAY_WIDTH, DISPLAY_HEIGHT = 720, 1520
MAX_APK = 1024 ** 3
NAME = re.compile(r"[a-z0-9][a-z0-9-]{0,23}")
KEYS = {"back": 4, "home": 3, "recent": 187, "enter": 66, "delete": 67, "power": 26}
create_lock = threading.Lock()


def phones():
    out = run(["docker", "ps", "-a", "--filter", "label=cloudphone.port", "--format",
               '{{.Names}}\t{{.State}}\t{{.Label "cloudphone.port"}}\t{{.Label "cloudphone.android"}}\t{{.Label "cloudphone.google"}}\t{{.Label "cloudphone.root"}}'])
    rows = [line.split("\t") for line in out.decode().splitlines() if line]
    return sorted(({"name": n.removeprefix("cp-"), "state": s, "port": int(p), "android": v, "google": g == "1", "root": r == "1",
                    "width": DISPLAY_WIDTH, "height": DISPLAY_HEIGHT,
                    "proxy": proxies.describe(int(p))} for n, s, p, v, g, r in rows
                   if n.startswith("cp-") and NAME.fullmatch(n[3:])),
                  key=lambda x: x["name"])


def find(name):
    for phone in phones():
        if phone["name"] == name:
            return phone
    raise UserError("Такого телефона нет")


def image_for(android, google, root):
    if root:
        return magisk.image(android, google)
    return gapps.image(android) if google else f"redroid/redroid:{android}.0.0_64only-latest"


def launch(name, port, android, google, root, image):
    (DATA / name).mkdir(parents=True, exist_ok=True)
    run(["docker", "run", "-d", "--privileged", "--name", f"cp-{name}",
         "--label", f"cloudphone.port={port}", "--label", f"cloudphone.android={android}",
         "--label", f"cloudphone.google={int(google)}", "--label", f"cloudphone.root={int(root)}",
         "--network", "cloudphones", "--ip", proxies.phone_ip(port),
         "--restart", "unless-stopped", "--cpus", "2", "--memory", "4g",
         "-v", f"{DATA / name}:/data", "-p", f"127.0.0.1:{port}:5555", image,
         "androidboot.use_memfd=true", f"androidboot.redroid_width={DISPLAY_WIDTH}",
         f"androidboot.redroid_height={DISPLAY_HEIGHT}", "androidboot.redroid_dpi=320",
         # Redroid otherwise defaults to a 15 Hz display with software rendering.
         "androidboot.redroid_fps=30",
         # Without this, phones with Google services may stay on a blank screen.
         *(["ro.setupwizard.mode=DISABLED"] if google else [])], timeout=900)


def create(name, proxy, android, google, root):
    if not NAME.fullmatch(name):
        raise UserError("Имя: латинские буквы, цифры и дефис, до 24 символов")
    if android not in VERSIONS:
        raise UserError("Доступны версии Android: " + ", ".join(VERSIONS))
    image = image_for(android, google, root)
    with create_lock:
        existing = phones()
        if any(p["name"] == name for p in existing):
            raise UserError("Телефон с таким именем уже есть")
        used = {p["port"] for p in existing}
        port = next((p for p in ADB_PORTS if p not in used), None)
        if port is None:
            raise UserError("Достигнут предел: 100 телефонов")
        proxies.clear(port)
        if proxy:
            proxies.apply(port, proxy)
        launch(name, port, android, google, root, image)
    return port


def delete(name):
    port = find(name)["port"]
    run(["docker", "rm", "-f", f"cp-{name}"])
    proxies.clear(port)
    shutil.rmtree(DATA / name)


def reset(name):
    phone = find(name)
    image = image_for(phone["android"], phone["google"], phone["root"])
    run(["docker", "rm", "-f", f"cp-{name}"])
    shutil.rmtree(DATA / name)
    launch(name, phone["port"], phone["android"], phone["google"], phone["root"], image)


def read_proxy(body):
    text = str(body.get("proxy") or "").strip()
    return proxies.parse(text, body.get("type")) if text else None


def serial_for(name):
    phone = find(name)
    if phone["state"] != "running":
        raise UserError("Телефон выключен")
    return f"127.0.0.1:{phone['port']}"


def adb(name, *args, timeout=60):
    serial = serial_for(name)
    command = ["adb", "-s", serial, *args]
    try:
        return run(command, timeout=timeout)
    except UserError as e:
        # A newly started container may not yet be known by the persistent ADB server.
        # Only retry a missing transport. Never repeat an input which might have run.
        if not any(msg in str(e) for msg in (f"device '{serial}' not found", "device offline", "no devices/emulators found")):
            raise
        run(["adb", "connect", serial], timeout=10)
        return run(command, timeout=timeout)


def act(name, body):
    kind = body.get("action")
    if kind in ("start", "stop"):
        find(name)
        run(["docker", kind, f"cp-{name}"])
    elif kind == "connect":
        serial = serial_for(name)
        run(["adb", "connect", serial], timeout=10)
        run(["adb", "-s", serial, "get-state"], timeout=5)
    elif kind == "proxy":
        port, proxy = find(name)["port"], read_proxy(body)
        if not proxy:
            proxies.clear(port)
            return {}
        proxies.apply(port, proxy)
        return {"ip": proxies.exit_ip(port)}
    elif kind == "check":
        phone = find(name)
        if not phone["proxy"]:
            raise UserError("У телефона нет прокси")
        return {"ip": proxies.exit_ip(phone["port"])}
    elif kind == "code":
        if not find(name)["google"]:
            raise UserError("На этом телефоне нет Google-сервисов")
        return {"code": gapps.device_code(DATA / name)}
    elif kind == "delete":
        delete(name)
    elif kind == "reset":
        reset(name)
    elif kind == "swipe":
        points = [str(int(body[k])) for k in ("x1", "y1", "x2", "y2", "ms")]
        adb(name, "shell", "input", "swipe", *points)
    elif kind == "tap":
        adb(name, "shell", "input", "tap", str(int(body["x"])), str(int(body["y"])))
    elif kind == "key" and body.get("key") in KEYS:
        adb(name, "shell", "input", "keyevent", str(KEYS[body["key"]]))
    elif kind == "apps":
        # Ask the launcher to show its drawer, without guessing swipe coordinates.
        result = adb(name, "shell", "am", "start", "-a", "android.intent.action.ALL_APPS")
        if b"Error:" in result:
            raise UserError("Лаунчер не смог открыть список приложений")
    elif kind == "text":
        text = str(body["text"])
        if not text or not text.isascii() or not text.isprintable():
            raise UserError("Пока можно вводить только латиницу, цифры и знаки")
        adb(name, "shell", "input", "text", shlex.quote(text.replace(" ", "%s")))
    elif kind == "url":
        url = str(body["url"])
        if not re.match(r"https?://", url):
            raise UserError("Ссылка должна начинаться с http:// или https://")
        adb(name, "shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", shlex.quote(url))
    else:
        raise UserError("Неизвестная команда")
    return {}


class Handler(BaseHTTPRequestHandler):
    def reply(self, code, body, kind="application/json"):
        if not isinstance(body, bytes):
            body = json.dumps(body, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass  # The viewer was closed or changed devices during capture.

    def handle_safely(self, work):
        # The Host check blocks DNS rebinding, the custom header blocks cross-site POSTs.
        if self.headers.get("Host") not in (f"127.0.0.1:{PORT}", f"localhost:{PORT}", "127.0.0.1:28200"):
            return self.reply(403, {"error": "Недопустимый адрес"})
        if self.command == "POST" and self.headers.get("X-Panel") != "1":
            return self.reply(403, {"error": "Запрос отклонён"})
        try:
            work()
        except UserError as e:
            self.reply(400, {"error": str(e)})
        except (KeyError, TypeError, AttributeError, ValueError, OverflowError):
            self.reply(400, {"error": "Неверные данные запроса"})
        except OSError:
            self.reply(500, {"error": "Служба недоступна. Проверьте состояние сервера."})

    def recorded(self, name, action, work):
        level = "error"
        try:
            result = work()
            level = "warning" if result and result.get("warning") else "info"
            return result
        finally:
            if action in runtime.event_types and NAME.fullmatch(name):
                try:
                    runtime.journal(DATA, name=name, action=action, level=level)
                except OSError:
                    pass  # A log write failure must not make a completed action look retryable.

    def do_GET(self):
        self.handle_safely(self.get)

    def do_POST(self):
        self.handle_safely(self.post)

    def get(self):
        if self.path == "/":
            return self.reply(200, (HERE / "index.html").read_bytes(), "text/html; charset=utf-8")
        if self.path == "/api/phones":
            return self.reply(200, phones())
        if self.path == "/api/metrics":
            return self.reply(200, runtime.metrics(HERE))
        if self.path == "/api/events":
            return self.reply(200, runtime.journal(DATA))
        m = re.fullmatch(r"/api/phones/([a-z0-9-]+)/screen(?:\?.*)?", self.path)
        if m:
            fmt = parse_qs(urlsplit(self.path).query).get("format", ["png"])[0]
            if fmt in ("thumb", "jpeg") and runtime.Image is not None:
                raw = adb(m[1], "exec-out", "screencap", timeout=10)
                frame = runtime.jpeg(raw, fmt == "thumb")
                if frame:
                    return self.reply(200, frame, "image/jpeg")
            return self.reply(200, adb(m[1], "exec-out", "screencap", "-p", timeout=20), "image/png")
        self.reply(404, {"error": "Не найдено"})

    def post(self):
        size = int(self.headers.get("Content-Length", 0))
        m = re.fullmatch(r"/api/phones/([a-z0-9-]+)/apk", self.path)
        if m:
            self.recorded(m[1], "apk", lambda: self.install(m[1], size))
            return self.reply(200, {"ok": True})
        if not 0 <= size <= 65536:
            raise UserError("Слишком большой запрос")
        body = json.loads(self.rfile.read(size))
        if not isinstance(body, dict):
            raise UserError("Неверные данные запроса")
        if self.path == "/api/events" and body.get("action") == "clear":
            runtime.journal(DATA, clear=True)
            return self.reply(200, {"ok": True})
        if self.path == "/api/phones":
            return self.reply(200, self.recorded(str(body["name"]), "create", lambda: self.new_phone(body)))
        m = re.fullmatch(r"/api/phones/([a-z0-9-]+)", self.path)
        if m:
            action = str(body.get("action"))
            if action == "proxy" and not str(body.get("proxy") or "").strip():
                action = "direct"
            return self.reply(200, self.recorded(m[1], action, lambda: act(m[1], body)))
        self.reply(404, {"error": "Не найдено"})

    def new_phone(self, body):
        proxy = read_proxy(body)
        port = create(str(body["name"]), proxy, str(body.get("android", VERSIONS[0])),
                      body.get("google") is True, body.get("root") is True)
        result = {}
        if proxy:
            try:
                result["ip"] = proxies.exit_ip(port)
            except UserError as e:
                result["warning"] = str(e)
        return result

    def install(self, name, size):
        if not 0 < size <= MAX_APK:
            raise UserError("APK должен быть не пустым и не больше 1 ГБ")
        fd, path = tempfile.mkstemp(suffix=".apk")
        try:
            with os.fdopen(fd, "wb") as f:
                while size:
                    chunk = self.rfile.read(min(size, 1 << 20))
                    if not chunk:
                        raise UserError("Файл загружен не полностью")
                    f.write(chunk)
                    size -= len(chunk)
            adb(name, "install", "-r", path, timeout=300)
        finally:
            os.unlink(path)

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    threading.Thread(target=runtime.sample_loop, name="host-metrics", daemon=True).start()
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
