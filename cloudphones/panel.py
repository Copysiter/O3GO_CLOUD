import base64
import json
import os
import re
import secrets
import shlex
import shutil
import sys
import tempfile
import threading
import time
import zipfile
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager, nullcontext
from functools import lru_cache
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import accessibility
import archive
import panel_runtime as runtime
import accounts
import api
import checks
import conditions
import device
import device_profiles
import files
import gapps
import geoloc
import home
import host_health
import images
import knowledge
import library
import load
import magisk
import meta
import modules
import pool
import proxies
import screens
import spoof
import templates
import wifi
import traffic
import transfer
import vtouch
from device import adb, find, phones
from proxies import UserError, run

HERE = Path(__file__).resolve().parent
PORT = 8200
DATA = device.DATA
ADB_PORTS = range(5601, 5701)
MAX_APK = 1024 ** 3
MAX_MODULE = 100 * 1024 ** 2
BOOT_LIMIT = 600          # x86 images were seen taking up to 9 minutes
VIDEO = "/data/local/tmp/panel-video.mp4"
KEYBOARD = "com.android.adbkeyboard"
NAME = re.compile(r"[a-z0-9][a-z0-9-]{0,23}")
KEYS = {"back": 4, "home": 3, "recent": 187, "enter": 66, "delete": 67, "power": 26}
create_lock, typing_lock = threading.Lock(), threading.Lock()
notes, start_after = {}, {}
HOST_STATUS = os.environ.get("CP_HOST_STATUS")
HOST_WAIT = "Ожидание сервера. "

# Unlisted phone actions are rejected before dispatch.
ACTION_PERM = {"start": "control", "stop": "control", "restart": "control", "log": "control",
               "delete": "delete", "reset": "delete", "module": "settings", "screen": "settings",
               "proxy": "proxy", "country": "proxy", "pool": "proxy", "meta": "settings",
               "conditions": "settings", "event": "control", "install": "apps", "check": "view",
               "code": "view", "record": "control", "swipe": "control", "tap": "control",
               "key": "control", "tap_text": "control", "text": "control", "url": "control",
               "accessibility": "settings", "heartbeat": "control", "clear": "apps",
               "connect": "control", "apps": "control", "open_app": "control",
               "touch": "settings", "gesture": "control", "spoof": "settings", "certs": "settings"}

# Only known action identifiers are recorded. Request fields may contain secrets.
NOISY = {"tap", "swipe", "gesture", "key", "heartbeat", "connect"}


class Forbidden(Exception):
    """Signed in, but the role lacks the needed right."""


def server():
    google = [v for v in images.versions() if v in gapps.versions()]
    return {"x86": images.is_x86(), "versions": images.versions(), "google": google,
            "wifi": list(wifi.versions()),
            "device_profiles": device_profiles.listing(),
            "home": {"next": home.next_color(), "colors": [
                {"id": key, "hex": rgb, "title": title}
                for key, (rgb, title) in home.PALETTE.items()]},
            "root": [v for v in images.versions() if v in magisk.VERSIONS]}


def image_for(android, google, root, wifi_enabled=False):
    if wifi_enabled:
        return wifi.image(android, google, root)
    if root:
        return magisk.image(android, google)
    return gapps.image(android) if google else images.base(android)


def launch(name, port, android, google, root, certs, image, view, *, background=None, start=True,
           profile=None, wifi_by_proxy=None):
    _, _, width, height, dpi, *_ = screens.get(view)
    if profile is None and not (device.folder(name) / "device.json").exists():
        profile = None
    elif profile is None:
        profile = device_profiles.load(name)
    wifi_args = []
    if image.startswith("cloudphones/wifi:"):
        if wifi_by_proxy is None:
            wifi_by_proxy = bool(meta.read(name).get("by_proxy"))
        wifi_args = wifi.boot_args(name, port, bool(wifi_by_proxy))
    (device.DATA / name).mkdir(parents=True, exist_ok=True)
    # Only created here: the queue below starts phones one by one, also after a server reboot.
    run(["docker", "create", "--privileged", "--name", f"cp-{name}",
         "--label", f"cloudphone.port={port}", "--label", f"cloudphone.android={android}",
         "--label", f"cloudphone.google={int(google)}", "--label", f"cloudphone.root={int(root)}",
         "--label", f"cloudphone.certs={int(certs)}", "--label", f"cloudphone.screen={view}",
         "--network", "cloudphones", "--ip", proxies.phone_ip(port),
         "--cpus", str(min(2, os.cpu_count() or 1)), "--memory", "4g",
         "--log-driver", "json-file", "--log-opt", "max-size=10m", "--log-opt", "max-file=3",
         # PCAPdroid's local VPN needs a TUN device inside the container.
         "--mount", "type=bind,src=/dev/net/tun,dst=/dev/tun",
         "-v", f"{device.DATA / name}:/data", "-p", f"127.0.0.1:{port}:5555", image,
         "androidboot.use_memfd=true", f"androidboot.redroid_width={width}",
         f"androidboot.redroid_height={height}", f"androidboot.redroid_dpi={dpi}",
         *(["androidboot.redroid_gpu_mode=guest"] if images.is_x86() else []),
         "androidboot.redroid_fps=30",
         *device_profiles.boot_props(profile),
         *wifi_args,
         # Without this, phones with Google services may stay on a blank screen.
         *(["ro.setupwizard.mode=DISABLED"] if google else [])], timeout=900)
    if background:
        (device.folder(name) / "home-color").write_text(background)
    if start:
        turn_on(name)


def turn_on(name):
    notes.pop(name, None)
    traffic.forget(name)   # recording ends with Android, the old status would be wrong
    start_after.pop(name, None)
    device.touch(name)
    (device.folder(name) / "on").touch()


def turn_off(name):
    (device.folder(name) / "on").unlink(missing_ok=True)
    device.ready.discard(name)
    device.addresses.pop(name, None)
    notes.pop(name, None)
    traffic.forget(name)   # recording ends with Android, the old status would be wrong
    run(["docker", "stop", f"cp-{name}"])
    wifi.cleanup(name)


def restart(name):
    device.ready.discard(name)
    device.addresses.pop(name, None)
    run(["docker", "stop", f"cp-{name}"])
    wifi.cleanup(name)
    turn_on(name)


def check_titles(titles, existing, editing=None):
    """Called under create_lock. User-visible names never become filesystem paths."""
    if not isinstance(titles, list) or not 1 <= len(titles) <= 10:
        raise UserError("За один раз можно создать от 1 до 10 телефонов")
    taken = set()
    for phone in existing:
        key = phone["name"]
        if key != editing:
            taken.update((key, meta.read(key).get("title", key).casefold()))
    for item in archives.store.items():
        taken.update((item["name"], item.get("title", item["name"]).casefold()))
    for value in titles:
        title = meta.title(value)
        if title.casefold() in taken:
            raise UserError(f"Имя «{title}» уже занято в рабочем списке или архиве")
        taken.add(title.casefold())
    if not editing and len(existing) + len(titles) > len(ADB_PORTS):
        raise UserError("Для создания не хватает свободных портов")


def create(name, proxy, android, google, root, certs=False, view=screens.BASIC, *, exclusive=False,
           background=None, start=True, settings=None, batch=None, device_profile=None, touch=False,
           log_mode="off"):
    if not NAME.fullmatch(name):
        raise UserError("Имя: латинские буквы, цифры и дефис, до 24 символов")
    if type(start) is not bool:
        raise UserError("Неверное значение параметра запуска")
    data = meta.validated(settings or {})
    automatic = background == "auto"
    if not automatic:
        background = home.validate(background)
    if background and not home.APK.is_file():
        raise UserError("На сервере нет пакета Cloudephones Home")
    images.base(android)
    screens.get(view)
    if device_profile is None:
        device_profile = device_profiles.default(android, view)
    elif device_profile in ("", "none"):
        device_profile = None
    profile = device_profiles.snapshot(device_profile, android) if device_profile else None
    if certs and not root:
        raise UserError("Доверие сертификатам работает только вместе с Root (Magisk)")
    if log_mode not in traffic.MODES:
        raise UserError("Неизвестный режим журнала соединений")
    image = image_for(android, google, root, bool(data.get("wifi")))
    with create_lock:
        archives.check_name(name)
        existing = phones()
        if any(p["name"] == name for p in existing):
            raise UserError("Телефон с таким именем уже есть")
        title = data.get("title", name)
        check_titles(batch if batch is not None else [title], existing)
        if batch is not None and batch[0] != title:
            raise UserError("Неверное название первого телефона")
        if (device.DATA / name).exists() or (device.STATE / name / "id").exists():
            raise UserError("На диске остались данные этого телефона. Проверьте их перед созданием")
        used = {p["port"] for p in existing}
        port = next((p for p in ADB_PORTS if p not in used), None)
        if port is None:
            raise UserError("Достигнут предел: 100 телефонов")
        if exclusive and proxy:
            pool.require_free(proxy, existing)
        proxies.clear(port)
        if proxy:
            proxies.apply(port, proxy)
        try:
            if automatic:
                background = home.next_color()
            if profile:
                # A failed create can leave a state folder; no phone id means it is safe to retry.
                device_profiles.replace(name, profile)
            if touch:
                (device.folder(name) / "touch").write_text(str(int(port)))
            traffic.set_mode(name, log_mode, live=False)
            launch(name, port, android, google, root, certs, image, view, background=background,
                   start=start, profile=profile, wifi_by_proxy=bool(data.get("by_proxy", False)))
        except Exception:
            if not any(p["name"] == name for p in phones()):
                proxies.clear(port)
                device_profiles.remove(name)
                try:
                    (device.DATA / name).rmdir()
                except OSError:
                    pass
            raise
        if data:
            meta.change(name, data)
        if automatic:
            home.advance(background)
    return port


def delete(name):
    with create_lock:
        _remove(name)


def _remove(name):
    port = find(name)["port"]
    device.ready.discard(name)
    device.addresses.pop(name, None)
    run(["docker", "rm", "-f", f"cp-{name}"])
    wifi.cleanup(name)
    proxies.clear(port)
    shutil.rmtree(device.DATA / name)
    shutil.rmtree(device.STATE / name, ignore_errors=True)
    traffic.forget(name)
    conditions.forget(name)
    notes.pop(name, None)
    for key in (name, "certs " + name, "settings " + name, "apps " + name, "home " + name, "conditions " + name):
        start_after.pop(key, None)


def reset(name):
    with create_lock:
        _reset(name)


def _reset(name):
    phone = find(name)
    image = image_for(phone["android"], phone["google"], phone["root"],
                      bool(meta.read(name).get("wifi")))
    device.ready.discard(name)
    device.addresses.pop(name, None)
    run(["docker", "rm", "-f", f"cp-{name}"])
    wifi.cleanup(name)
    shutil.rmtree(device.DATA / name)
    for mark in ("key", "apps", "certs", "settings", "prepared", "home-installed"):
        (device.folder(name) / mark).unlink(missing_ok=True)
    traffic.forget(name)
    launch(name, phone["port"], phone["android"], phone["google"], phone["root"], phone["certs"], image, phone["screen"]["id"])


def change_screen(name, view):
    with create_lock:
        _change_screen(name, view)


def _recreate(name, image, view):
    """Replace a container around the same /data (no data loss)."""
    phone = find(name)
    on = phone["wanted"]
    if phone["state"] == "running":
        turn_off(name)
    wifi.cleanup(name)
    device.ready.discard(name)
    device.addresses.pop(name, None)
    run(["docker", "rename", f"cp-{name}", f"old-{name}"])   # kept until the new one exists
    try:
        launch(name, phone["port"], phone["android"], phone["google"], phone["root"], phone["certs"],
               image, view, start=on)
    except BaseException:
        run(["docker", "rename", f"old-{name}", f"cp-{name}"])
        if on:
            turn_on(name)
        raise
    run(["docker", "rm", "-f", f"old-{name}"])


def _change_screen(name, view):
    """The size is fixed when a container is made, so it is made anew around the same data."""
    screens.get(view)
    phone = find(name)
    if view == phone["screen"]["id"]:
        return
    image = image_for(phone["android"], phone["google"], phone["root"],
                      bool(meta.read(name).get("wifi")))
    _recreate(name, image, view)


def _switch_network(name):
    """Recreate after meta.wifi changed: Ethernet image <-> Wi-Fi image, keeping /data."""
    phone = find(name)
    image = image_for(phone["android"], phone["google"], phone["root"],
                      bool(meta.read(name).get("wifi")))
    _recreate(name, image, phone["screen"]["id"])


def rest(name):
    """Switch off a phone that nobody uses, if its owner asked for that. True when it was switched off."""
    minutes = meta.read(name)["idle"]
    if not minutes or device.unused(name) < minutes * 60 or name in api.holders() or recording(name):
        return False
    turn_off(name)
    notes[name] = f"Выключен сам: {minutes} мин никто не пользовался"
    return True


def give_conditions(name):
    if time.time() < start_after.get("conditions " + name, 0):
        return
    try:
        conditions.keep(name)
        if start_after.pop("conditions " + name, None):
            notes.pop(name, None)
    except (UserError, OSError, ValueError) as e:
        notes[name] = f"Условия не применились: {e}"
        start_after["conditions " + name] = time.time() + 120


def prepare_home(name):
    # A transient ADB outage should not block other phones in the startup queue.
    key = "home " + name
    if time.time() < start_after.get(key, 0):
        return
    try:
        home.provision(name)
    except (UserError, OSError) as exc:
        notes[name] = f"Рабочий стол не настроен: {exc}"
        start_after[key] = time.time() + 30
    else:
        if start_after.pop(key, None) and notes.get(name, "").startswith("Рабочий стол"):
            notes.pop(name, None)


def start_next():
    """Start one waiting phone and wait for Android: several at once lose ADB (redroid-doc #904)."""
    queue = [p for p in phones() if p["wanted"] and not archives.busy(p["name"]) and p["state"] in ("exited", "created")
             and time.time() >= start_after.get(p["name"], 0)]
    if not queue:
        return False
    if HOST_STATUS:
        problem = host_health.problem(Path(HOST_STATUS))
        for phone in queue:
            key = phone["name"]
            note = notes.get(key, "")
            if problem and note != HOST_WAIT + problem:
                notes[key] = HOST_WAIT + problem
                report("Система", notes[key], key, "warning")
            elif not problem and note.startswith(HOST_WAIT):
                notes.pop(key, None)
                report("Система", "Сервер готов к запуску Android", key)
        if problem:
            return False
    name = min(queue, key=lambda p: (start_after.get(p["name"], 0), p["name"]))["name"]
    start_after[name] = time.time() + 60
    device.ready.discard(name)
    device.addresses.pop(name, None)
    with device.lock(name):
        if archives.busy(name) or not device.wanted(name):
            return True
        try:
            run(["docker", "start", f"cp-{name}"])
        except UserError as e:
            notes[name] = f"Не запустился: {e}"
            return True
    deadline = time.time() + BOOT_LIMIT
    while time.time() < deadline:
        if device.booted(name):
            with device.lock(name):
                if not device.wanted(name) or archives.busy(name):
                    return True
                if name not in device.ready:
                    notes.pop(name, None)
                try:
                    spoof.ensure(name)
                except (UserError, OSError) as exc:
                    notes[name] = f"Маскировка не применилась: {exc}"
                    start_after["spoof " + name] = time.time() + (1800 if isinstance(exc, spoof.IdentityError) else 120)
                phone_now = find(name)
                if vtouch.wanted(name):
                    try:
                        vtouch.ensure(name, phone_now["screen"]["width"], phone_now["screen"]["height"], phone_now["port"])
                    except (UserError, OSError) as exc:
                        notes[name] = f"Настоящие касания не включились: {exc}"
                        start_after["touch " + name] = time.time() + 300
                prepare_home(name)
                device.ready.add(name)
                give_conditions(name)
            return True
        phone = next((p for p in phones() if p["name"] == name), None)
        if not phone or not phone["wanted"]:
            return True
        if phone["state"] != "running":
            notes[name] = "Android выключился при загрузке, панель попробует ещё раз"
            return True
        time.sleep(3)
    notes[name] = "Android не загрузился за 10 минут"
    return True


def maintain(name, snapshot=None):
    with device.lock(name):
        if archives.busy(name):
            return
        # A fleet pass already has Docker's inventory. Avoid O(n²) rescans.
        phone = snapshot or next((p for p in phones() if p["name"] == name), None)
        if not phone or phone["state"] != "running":
            return
        if snapshot and (not device.wanted(name) or device.identity(name) != phone["id"]):
            return
        if phone["ready"] and name not in device.ready:
            return
        if not phone["ready"]:
            if not device.booted(name):
                return
            device.ready.add(name)
            notes.pop(name, None)
            try:
                spoof.ensure(name)
            except (UserError, OSError) as exc:
                notes[name] = f"Маскировка не применилась: {exc}"
                start_after["spoof " + name] = time.time() + (1800 if isinstance(exc, spoof.IdentityError) else 120)
            if vtouch.wanted(name):
                try:
                    vtouch.ensure(name, phone["screen"]["width"], phone["screen"]["height"], phone["port"])
                except (UserError, OSError) as exc:
                    notes[name] = f"Настоящие касания не включились: {exc}"
                    start_after["touch " + name] = time.time() + 300
        prepare_home(name)
        try:
            meta.prepare_once(name)   # turn the sound on, once
        except (UserError, OSError):
            pass
        if (device_profiles.load(name) and time.time() >= start_after.get("spoof " + name, 0)
                and spoof.status(name).get("state") != "применена"):
            try:
                spoof.ensure(name)
                start_after.pop("spoof " + name, None)
            except (UserError, OSError) as exc:
                notes[name] = f"Маскировка не применилась: {exc}"
                start_after["spoof " + name] = time.time() + (1800 if isinstance(exc, spoof.IdentityError) else 120)
        if vtouch.wanted(name) and time.time() >= start_after.get("touch " + name, 0):
            try:
                vtouch.ensure(name, phone["screen"]["width"], phone["screen"]["height"], phone["port"])
                start_after.pop("touch " + name, None)
            except (UserError, OSError) as exc:
                notes[name] = f"Настоящие касания не включились: {exc}"
                start_after["touch " + name] = time.time() + 300
        if (phone["certs"] and not (device.folder(name) / "certs-off").exists()
                and time.time() >= start_after.get("certs " + name, 0)):
            try:
                if modules.add_certs(name):
                    return restart(name)
            except (UserError, OSError) as e:
                notes[name] = f"Модуль сертификатов не поставился: {e}"
                # A freshly installed Magisk module is staged until its activation
                # reboot; retry soon rather than wait ten minutes after an error.
                start_after["certs " + name] = time.time() + 45
        if time.time() >= start_after.get("settings " + name, 0):
            try:
                if meta.apply_settings(name, phone["port"]):
                    return restart(name)
                if start_after.pop("settings " + name, None):
                    notes.pop(name, None)   # it failed before and worked now
            except (UserError, OSError, ValueError) as e:
                notes[name] = f"Язык или часовой пояс не применились: {e}"
                start_after["settings " + name] = time.time() + 600
        if time.time() >= start_after.get("geo " + name, 0):
            try:
                if meta.read(name).get("geo"):
                    geoloc.ensure(name, phone["port"])
                else:
                    geoloc.clear(name)
                start_after["geo " + name] = time.time() + 120
            except (UserError, OSError) as e:
                notes[name] = f"Геопозиция по прокси не применилась: {e}"
                start_after["geo " + name] = time.time() + 300
        if time.time() >= start_after.get("apps " + name, 0):
            try:
                templates.install_waiting(name)
                if start_after.pop("apps " + name, None):
                    notes.pop(name, None)
            except (UserError, OSError, ValueError) as e:
                notes[name] = f"Приложение из шаблона не поставилось: {e}"
                start_after["apps " + name] = time.time() + 600
        give_conditions(name)
        if not rest(name):
            traffic.keep(name)


def maintain_all():
    with ThreadPoolExecutor(5) as workers:
        list(workers.map(lambda p: maintain(p["name"], p), phones()))


def forever(work, pause):
    while True:
        try:
            if not work():
                time.sleep(pause)
        except Exception as e:   # a failure on one phone must not stop the others
            print(f"{work.__name__}: {e!r}", flush=True)
            time.sleep(pause)


def read_proxy(body):
    text = str(body.get("proxy") or "").strip()
    return proxies.parse(text, body.get("type")) if text else None


def type_text(name, text):
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    if not text or len(text) > 5000 or any(not c.isprintable() and c not in "\n\t" for c in text):
        raise UserError("Текст до 5000 символов, можно с переносами строк")
    if text.isascii() and "\n" not in text and "\t" not in text:
        return adb(name, "shell", "input", "text", shlex.quote(text.replace(" ", "%s")))
    with typing_lock:
        if KEYBOARD not in traffic.packages(name):
            adb(name, "install", "-r", files.get("adbkeyboard.apk"), timeout=120)
        ime = KEYBOARD + "/.AdbIME"
        old = adb(name, "shell", "settings", "get", "secure", "default_input_method").decode("ascii", "replace").strip()
        try:
            adb(name, "shell", "ime", "enable", ime)
            adb(name, "shell", "ime", "set", ime)
            time.sleep(1)   # the field has to connect to the new keyboard
            adb(name, "shell", "am", "broadcast", "-a", "ADB_INPUT_B64", "-p", KEYBOARD,
                "--es", "msg", base64.b64encode(text.encode()).decode())
            time.sleep(0.5)
        finally:
            # Any app on the phone can type through this keyboard, so it is on only while needed.
            if re.fullmatch(r"[A-Za-z0-9._$]+/[A-Za-z0-9._$]+", old) and old != ime:
                adb(name, "shell", "ime", "set", shlex.quote(old))
            adb(name, "shell", "ime", "disable", ime)


PACKAGE = re.compile(r"[a-zA-Z][\w.]{0,200}")


HELPERS = {KEYBOARD}   # our own apps on the phone: not offered for clearing


def installed_apps(name):
    """Third-party (user-installed) packages on the phone, without our own helper apps."""
    out = adb(name, "shell", "pm", "list", "packages", "-3").decode("utf-8", "replace")
    packages = {line[8:].strip() for line in out.splitlines() if line.startswith("package:") and line[8:].strip()}
    return [{"package": p} for p in sorted(packages - HELPERS)]


def clear_app(name, package):
    """Wipe an app's data: logins, cache and settings, as if freshly installed."""
    if not PACKAGE.fullmatch(package or "") or {"package": package} not in installed_apps(name):
        raise UserError("Неверное имя пакета")
    out = adb(name, "shell", "pm", "clear", package).decode("utf-8", "replace").strip()
    if "Success" not in out:
        raise UserError("Не удалось очистить приложение: " + (out or "нет ответа"))


def recording(name):
    return bool(adb(name, "shell", "pgrep -f '[p]anel-video.mp4' || true").strip())


def record(name, on):
    if on:
        if recording(name):
            raise UserError("Запись уже идёт")
        adb(name, "shell", f"rm -f {VIDEO}; nohup screenrecord --time-limit 180 --bit-rate 4000000 {VIDEO} "
                           "</dev/null >/dev/null 2>&1 &")
        time.sleep(1)
        if not recording(name):
            raise UserError("Android не начал запись экрана")
        return
    adb(name, "shell", "kill -INT $(pgrep -f '[p]anel-video.mp4') 2>/dev/null || true")   # INT lets it finish the file
    for _ in range(20):
        if not recording(name):
            return
        time.sleep(0.5)
    raise UserError("Запись не остановилась")


def video(name):
    data = adb(name, "exec-out", f"cat {VIDEO} 2>/dev/null", timeout=300)
    if not data:
        raise UserError("Записи нет")
    return data


def log_archive(name):
    with tempfile.TemporaryFile() as f:
        with zipfile.ZipFile(f, "w", zipfile.ZIP_DEFLATED) as z:
            z.writestr("connections.json", json.dumps(traffic.view(name), ensure_ascii=False))
            for filename, blob in traffic.capture_files(name):
                z.writestr("pcap/" + filename, blob)
        f.seek(0)
        return f.read()


def save_settings(name, body):
    phone = find(name)
    wifi_before = bool(meta.read(name).get("wifi"))
    if "add_tag" in body:
        body = dict(body, tags=list(dict.fromkeys(meta.read(name)["tags"] + [str(body["add_tag"])])))
    changes = meta.validated(body)
    if "screen" in body:
        screens.get(str(body["screen"]))
    if "background" in body and home.validate(body["background"]) and not home.APK.is_file():
        raise UserError("На сервере нет пакета Cloudephones Home")
    if "connection" in body:
        route = body["connection"]
        if not isinstance(route, dict) or not (route.get("pool") or isinstance(route.get("proxy"), str)):
            raise UserError("Выберите прокси")
    if "log_mode" in body and body["log_mode"] not in traffic.MODES:
        raise UserError("Неизвестный режим журнала соединений")
    with create_lock:
        if "connection" in body:
            proxy = pool.get(str(route["pool"]))["proxy"] if route.get("pool") else read_proxy(route)
        if "title" in changes and changes["title"] != meta.read(name).get("title", name):
            check_titles([changes["title"]], phones(), name)
        if "screen" in body:
            _change_screen(name, str(body["screen"]))
        if "connection" in body:
            if proxy:
                proxies.apply(phone["port"], proxy)
            else:
                proxies.clear(phone["port"])
        meta.change(name, changes)
        if "wifi" in changes and bool(changes["wifi"]) != wifi_before:
            _switch_network(name)
        if "background" in body:
            home.change(name, body["background"])
    if "log_mode" in body:
        traffic.set_mode(name, str(body["log_mode"]))
        traffic.keep(name)
    if "geo" in body or "by_proxy" in body:
        start_after["geo " + name] = 0
    if "settings " + name in start_after:
        start_after["settings " + name] = 1
    if "background" in body and name in device.ready:
        prepare_home(name)
    if "connection" in body and proxy:
        try:
            return proxies.check(phone["port"])
        except UserError as exc:
            return {"warning": str(exc)}
    return {}


def act(name, body):
    kind = body.get("action")
    device.touch(name)
    if kind in ("start", "stop", "restart", "delete", "reset", "module", "log", "screen", "touch", "certs"):
        with device.lock(name):
            find(name)
            if kind == "module":
                modules.change(name, str(body["id"]), body["change"])
            elif kind == "screen":
                change_screen(name, str(body["screen"]))
            elif kind == "log":
                if "mode" in body:
                    traffic.set_mode(name, str(body["mode"]))
                    traffic.keep(name)
                else:
                    traffic.switch(name, body.get("on") is True)
            elif kind == "touch":
                on = body.get("on") is True
                phone = find(name)
                vtouch.set_wanted(name, on, phone["screen"]["width"], phone["screen"]["height"], phone["port"])
                return vtouch.status(name)
            elif kind == "certs":
                phone = find(name)
                if not phone["root"]:
                    raise UserError("Доверие сертификатам доступно только при Root (Magisk)")
                off = device.folder(name) / "certs-off"
                if body.get("on") is True:
                    off.unlink(missing_ok=True)
                    if modules.add_certs(name):
                        restart(name)
                else:
                    off.touch()
                    (device.folder(name) / "certs").unlink(missing_ok=True)
                    modules.change(name, modules.CERT_MODULE, "remove")
                    restart(name)
                return {"certs_on": modules.certs_on(name)}
            else:
                {"start": turn_on, "stop": turn_off, "restart": restart, "delete": delete, "reset": reset}[kind](name)
    elif kind == "proxy":
        port, proxy = find(name)["port"], read_proxy(body)
        if not proxy:
            proxies.clear(port)
            return {}
        proxies.apply(port, proxy)
        return proxies.check(port)
    elif kind == "country":
        port = find(name)["port"]
        proxies.set_country(port, str(body["country"]))
        return proxies.check(port)
    elif kind == "pool":
        with create_lock:
            proxy = pool.get(str(body["id"]))["proxy"]
            if body.get("exclusive") is True:
                pool.require_free(proxy, phones())
            if body.get("country"):
                proxy = proxies.with_country(proxy, str(body["country"]))
            port = find(name)["port"]
            proxies.apply(port, proxy)
        return proxies.check(port)
    elif kind == "meta":
        with device.lock(name):
            return save_settings(name, body)
    elif kind == "conditions":
        with device.lock(name):
            phone = find(name)
            conditions.change(name, body["set"])
            start_after.pop("conditions " + name, None)
            if phone["ready"]:
                conditions.keep(name)
            if (notes.get(name) or "").startswith("Условия"):
                notes.pop(name, None)
    elif kind == "event":
        try:
            return {"app": conditions.event(name, str(body["event"]), api.open_app)}
        except api.ApiError as e:
            raise UserError(str(e))
    elif kind == "install":
        library.install(name, str(body["file"]))
    elif kind == "open_app":
        package = str(body.get("package", ""))
        if not api.PACKAGE.fullmatch(package) or {"package": package} not in installed_apps(name):
            raise UserError("Такого приложения на телефоне нет")
        try:
            api.open_app(name, package)
        except api.ApiError as e:
            raise UserError(str(e))
    elif kind == "clear":
        clear_app(name, str(body["package"]))
    elif kind == "check":
        phone = find(name)
        if not phone["proxy"]:
            raise UserError("У телефона нет прокси")
        return proxies.check(phone["port"])
    elif kind == "code":
        if not find(name)["google"]:
            raise UserError("На этом телефоне нет Google-сервисов")
        return {"code": gapps.device_code(device.DATA / name)}
    elif kind == "record":
        record(name, body.get("on") is True)
    elif kind == "swipe":
        nums = [int(body[k]) for k in ("x1", "y1", "x2", "y2", "ms")]
        if vtouch.wanted(name):
            if not vtouch.swipe(name, *nums):
                raise UserError("vtouch не принял свайп")
        else:
            device.quick(name, "shell", "input", "swipe", *map(str, nums))
    elif kind == "tap":
        x, y = int(body["x"]), int(body["y"])
        if vtouch.wanted(name):
            if not vtouch.tap(name, x, y):
                raise UserError("vtouch не принял нажатие")
        else:
            device.quick(name, "shell", "input", "tap", str(x), str(y))
    elif kind == "gesture":
        if not vtouch.wanted(name):
            raise UserError("Для жеста сначала включите настоящие касания")
        phase = str(body.get("phase") or "")
        if phase in ("down", "move"):
            if not vtouch.gesture(name, phase, int(body["x"]), int(body["y"])):
                raise UserError("vtouch не принял жест")
        elif phase == "up":
            if not vtouch.gesture(name, "up"):
                raise UserError("vtouch не принял отпускание")
        else:
            raise UserError("Неизвестная фаза касания")
    elif kind == "spoof":
        if not device_profiles.load(name):
            raise UserError("У телефона нет закреплённого профиля устройства")
        try:
            spoof.ensure(name)
        except (UserError, OSError) as exc:
            raise UserError(f"Маскировка не применилась: {exc}") from None
        return spoof.status(name)
    elif kind == "key" and body.get("key") in KEYS:
        device.quick(name, "shell", "input", "keyevent", str(KEYS[body["key"]]))
    elif kind == "tap_text":
        try:
            api.do(name, api.checked({"do": "tap_text", "text": str(body["text"]), "seconds": 5}), lambda: None)
        except api.ApiError as e:
            raise UserError(str(e))
    elif kind == "text":
        type_text(name, str(body["text"]))
    elif kind == "accessibility":
        return accessibility.set_service(name, body.get("component"), body.get("package"), body.get("on") is True)
    elif kind == "heartbeat":
        return {}
    elif kind == "connect":
        adb(name, "get-state", timeout=5)
    elif kind == "apps":
        # Ask the launcher to show its drawer, without guessing swipe coordinates.
        target = ["-n", home.ACTIVITY] if (device.STATE / name / "home-installed").exists() else []
        result = adb(name, "shell", "am", "start", "-a", "android.intent.action.ALL_APPS", *target)
        if b"Error:" in result:
            raise UserError("Лаунчер не смог открыть список приложений")
    elif kind == "url":
        url = str(body["url"])
        if not re.match(r"https?://", url):
            raise UserError("Ссылка должна начинаться с http:// или https://")
        adb(name, "shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", shlex.quote(url))
    else:
        raise UserError("Неизвестная команда")
    return {}


def report(actor, action, name="", level="info"):
    try:
        runtime.journal(device.DATA, name=name or "Панель", action=action, actor=actor,
                        level="error" if action.startswith("ошибка архива") else level)
    except OSError:
        print("Не удалось записать событие панели", flush=True)


archives = archive.Service(create_lock=create_lock, turn_off=turn_off, launch=launch, image_for=image_for,
                           ports=ADB_PORTS, leased=lambda name: name in api.holders() or checks.owns(name), report=report)


def available(name):
    if archives.busy(name):
        raise UserError("Дождитесь окончания операции с архивом")
    if checks.owns(name) or name in api.holders():
        raise UserError("Телефон занят проверкой или программой API")


@lru_cache(maxsize=1)
def country_flags():
    # Only the bundled two-letter flags are public. Keep the catalogue and other files private.
    with zipfile.ZipFile(HERE / "flags.zip") as flags:
        return {name: flags.read(name) for name in flags.namelist()
                if re.fullmatch(r"flags/4x3/[a-z]{2}\.svg", name)}


class Handler(BaseHTTPRequestHandler):
    disable_nagle_algorithm = True
    timeout = 120

    def reply(self, code, body, kind="application/json", cookie=None, *, cache="no-store"):
        if not isinstance(body, bytes):
            body = json.dumps(body, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", cache)
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("X-Content-Type-Options", "nosniff")
        if cookie:
            self.send_header("Set-Cookie", cookie)
        self.end_headers()
        self.wfile.write(body)

    def need(self, perm):
        if perm not in self.who["perms"]:
            raise Forbidden()

    def admin(self):
        return self.who["role"] == "admin"

    def record(self, action, target="", detail=""):
        report(self.who["name"] if getattr(self, "who", None) else "Гость", action, target)

    def handle_safely(self, work):
        if self.headers.get("Host") not in (f"127.0.0.1:{PORT}", f"localhost:{PORT}", "127.0.0.1:28200"):
            return self.reply(403, {"error": "Недопустимый адрес"})
        if self.command == "POST" and self.headers.get("X-Panel") != "1":
            return self.reply(403, {"error": "Запрос отклонён"})
        try:
            if self.command == "GET" and self.path == "/":
                return self.reply(200, (HERE / "index.html").read_bytes(), "text/html; charset=utf-8")
            if self.command == "GET" and self.path.startswith("/flags/"):
                image = country_flags().get(self.path[1:].split("?", 1)[0])
                if not image:
                    return self.reply(404, {"error": "Флаг не найден"})
                return self.reply(200, image, "image/svg+xml", cache="public, max-age=86400")
            if accounts.handle(self):
                return
            work()
        except Forbidden:
            self.reply(403, {"error": "Недостаточно прав"})
        except UserError as e:
            self.reply(400, {"error": str(e)})
        except (KeyError, TypeError, AttributeError, ValueError, IndexError, OverflowError):
            self.reply(400, {"error": "Неверные данные запроса"})
        except ConnectionError:
            pass
        except Exception as e:
            print("Panel error:", type(e).__name__, flush=True)
            self.reply(500, {"error": "Ошибка на сервере"})

    def do_GET(self):
        self.handle_safely(self.get)

    def do_POST(self):
        self.handle_safely(self.post)

    def get(self):
        url = urlsplit(self.path)
        if url.path == "/api/stream-access":
            self.need("view")
            self.need("control")
            if self.headers.get("X-Panel") != "1":
                raise Forbidden()
            port = parse_qs(url.query).get("port", [None])[0]
            for p in phones():
                name = p["name"]
                if str(p["port"]) == port and p["state"] == "running" and not archives.busy(name) and not checks.owns(name) and name not in api.holders():
                    device.touch(name)
                    return self.reply(200, {"name": name})
            raise Forbidden()
        if self.path == "/api/navigation":
            self.need("view")
            result = {"groups": meta.groups()}
            if "archive" in self.who["perms"]:
                with archives.guard:
                    result["archives"] = sum(1 for _ in archives.store.items())
            return self.reply(200, result)
        if self.path == "/api/metrics":
            self.need("view")
            return self.reply(200, runtime.metrics(HERE))
        if self.path == "/api/events":
            self.need("view")
            events = runtime.journal(device.DATA)
            if not self.admin() and "users" not in self.who["perms"]:
                events = [e for e in events if e.get("actor") == self.who["name"]]
            return self.reply(200, events)
        if self.path == "/api/archives":
            self.need("archive")
            return self.reply(200, archives.list(admin=self.admin()))
        if self.path == "/api/server":
            self.need("view")
            return self.reply(200, server())
        if self.path == "/api/load":
            self.need("view")
            return self.reply(200, load.server())
        if self.path == "/api/pool":
            self.need("proxy")
            return self.reply(200, pool.listing())
        if self.path == "/api/screens":
            self.need("view")
            return self.reply(200, screens.listing())
        if self.path == "/api/checks":
            self.need("checks")
            return self.reply(200, checks.overview())
        m = re.fullmatch(r"/api/checks/([0-9a-f]{8})(?:/(report\.html)|/(check-[0-9a-f]{8}-\d)/(\d{1,3})\.png)?", self.path)
        if m:
            self.need("checks")
            if m[2]:
                return self.reply(200, checks.page(m[1]), "text/html; charset=utf-8")
            if m[3]:
                return self.reply(200, checks.shot(m[1], m[3], int(m[4])), "image/png")
            return self.reply(200, checks.read(m[1]))
        if self.path == "/api/conditions":
            self.need("view")
            return self.reply(200, {"choices": conditions.choices(), "events": conditions.EVENTS})
        m = re.fullmatch(r"/api/phones/([a-z0-9-]+)/(failures|numbers|logcat)", self.path)
        if m:
            self.need("settings" if m[2]=="logcat" else "view")
            result = {"failures": conditions.failures, "numbers": conditions.numbers, "logcat": conditions.log}[m[2]](m[1])
            return self.reply(200, result, *(["text/plain; charset=utf-8"] if m[2] == "logcat" else []))
        if self.path == "/api/templates":
            self.need("view")
            return self.reply(200, templates.load())
        m = re.fullmatch(r"/api/phones/([a-z0-9-]+)/files?", urlsplit(self.path).path)
        if m:
            self.need("files")
            with device.lock(m[1]):
                available(m[1])
                return self.files(m[1])
        if self.path == "/api/apps?phones=1":
            self.need("apps")
            self.need("view")
            return self.reply(200, library.listing(phones()))
        if self.path == "/api/installed":
            self.need("apps")
            self.need("view")
            result = {}
            for phone in phones():
                name = phone["name"]
                packages = library.installed(name)
                result[name] = None if packages is None else [p for p in packages if p not in HELPERS]
            return self.reply(200, result)
        if self.path == "/api/apps":
            if not set(self.who["perms"]).intersection(("checks", "apps", "view")):
                raise Forbidden()
            return self.reply(200, library.listing())
        m = re.fullmatch(r"/api/pool/([0-9a-f]{8})", self.path)
        if m:
            self.need("proxy")
            return self.reply(200, proxies.full(pool.get(m[1])["proxy"]))
        if self.path == "/api/knowledge":
            if not self.admin():
                raise Forbidden()
            return self.reply(200, knowledge.listing())
        m = re.fullmatch(r"/api/phones/([a-z0-9-]+)/accessibility", self.path)
        if m:
            self.need("settings")
            return self.reply(200, accessibility.services(m[1]))
        m = re.fullmatch(r"/api/phones/([a-z0-9-]+)/installed", self.path)
        if m:
            self.need("apps")
            return self.reply(200, installed_apps(m[1]))
        if self.path == "/api/keys":
            self.need("api_keys")
            return self.reply(200, api.overview())
        if self.path == "/api/phones":
            self.need("view")
            taken = api.holders()
            return self.reply(200, [p | {"background": home.color(p["name"]), "lease": taken.get(p["name"]), "problem": notes.get(p["name"]), "log": traffic.describe(p["name"]), "log_mode": traffic.mode_info(p["name"]), "load": load.phones.get(p["name"]),
                                         "conditions": conditions.read(p["name"]), "conditions_text": conditions.describe(p["name"]), "archiving": archives.busy(p["name"]), "checking": checks.owns(p["name"])}
                                    | meta.read(p["name"]) | {"device": device_profiles.public(p["name"]),
                                                               "spoof": spoof.status(p["name"]),
                                                               "touch": vtouch.status(p["name"]),
                                                               "certs_on": modules.certs_on(p["name"])} for p in phones()])
        m = re.fullmatch(r"/api/phones/([a-z0-9-]+)/(record|screen|video|log|log\.zip|modules|proxy)(?:\?.*)?", self.path)
        if not m:
            return self.reply(404, {"error": "Не найдено"})
        name, what = m[1], m[2]
        self.need("proxy" if what == "proxy" else "view")
        if archives.busy(name):
            raise UserError("Телефон занят архивированием")
        if what == "record":
            self.need("control")
            saved = adb(name, "shell", f"test -s {VIDEO} && echo yes || true").strip() == b"yes"
            return self.reply(200, {"on": recording(name), "available": saved})
        if what == "modules" and not self.admin():
            raise Forbidden()
        if what in ("log", "log.zip"):
            self.need("settings")
        if what == "video":
            self.need("control")
        if what == "screen":
            fmt = parse_qs(urlsplit(self.path).query).get("format", ["png"])[0]
            if fmt != "thumb":
                device.touch(name)
            if fmt in ("thumb", "jpeg") and runtime.Image is not None:
                raw = adb(m[1], "exec-out", "screencap", timeout=10)
                frame = runtime.jpeg(raw, fmt == "thumb")
                if frame:
                    return self.reply(200, frame, "image/jpeg")
            return self.reply(200, adb(m[1], "exec-out", "screencap", "-p", timeout=20), "image/png")
        if what == "proxy":
            port = find(name)["port"]
            if url.query == "summary":
                return self.reply(200, {"connection": pool.current(port)})
            return self.reply(200, proxies.full(proxies.saved(port)))
        if what == "video":
            return self.reply(200, video(name), "video/mp4")
        if what == "log.zip":
            return self.reply(200, log_archive(name), "application/zip")
        with device.lock(name):
            find(name)
            return self.reply(200, traffic.view(name) if what == "log" else modules.listing(name))

    def post(self):
        size = int(self.headers.get("Content-Length", 0))
        m = re.fullmatch(r"/api/phones/([a-z0-9-]+)/(apk|module)", self.path)
        if m:
            self.need("apps")
            if m[2] == "module" and not self.admin():
                raise Forbidden()
            name = m[1]
            available(name)
            if m[2] == "apk":
                with self.upload(size, MAX_APK, ".apk") as path:
                    with device.lock(name):
                        available(name)
                        library.put(name, path)
                self.record("apk", name)
                return self.reply(200, {"ok": True})
            with self.upload(size, MAX_MODULE, ".zip") as path, device.lock(name):
                available(name)
                module_id = modules.install(name, path)
            self.record("установил модуль", name)
            return self.reply(200, {"id": module_id})
        url = urlsplit(self.path)
        m = re.fullmatch(r"/api/phones/([a-z0-9-]+)/file", url.path)
        if m:
            self.need("files")
            filename = parse_qs(url.query)["name"][0]
            with self.upload(size, transfer.LIMIT, "") as path:
                with device.lock(m[1]):
                    available(m[1])
                    transfer.put(m[1], filename, path)
            self.record("загрузил файл на телефон", m[1], filename)
            return self.reply(200, {"ok": True})
        if url.path == "/api/apps" and url.query:
            self.need("apps")
            filename = parse_qs(url.query)["name"][0]
            with self.upload(size, MAX_APK, ".apk") as path:
                library.add(filename, path)
            self.record("добавил APK в библиотеку", "", filename)
            return self.reply(200, {"ok": True})
        if not 0 <= size <= 262144:
            raise UserError("Слишком большой запрос")
        body = json.loads(self.rfile.read(size))
        if not isinstance(body, dict):
            raise UserError("Ожидается объект JSON")
        if self.path == "/api/groups":
            self.need("view")
            self.need("settings")
            remove = body.get("remove") is True
            name = meta.save_group(body.get("name"), remove)
            self.record("удалил группу" if remove else "создал группу", name)
            return self.reply(200, {"ok": True})
        if self.path == "/api/events":
            if not self.admin() or body.get("action") != "clear":
                raise Forbidden()
            runtime.journal(device.DATA, clear=True)
            return self.reply(200, {"ok": True})
        if self.path == "/api/archives":
            self.need("archive")
            with api.taking if body.get("action") in ("archive", "restore") else nullcontext():
                result = archives.submit(body, actor=self.who["name"], admin=self.admin())
            return self.reply(200, result)
        if self.path == "/api/phones":
            self.need("create")
            if body.get("pool") or body.get("proxy"):
                self.need("proxy")
            proxy = dict(pool.get(str(body["pool"]))["proxy"]) if body.get("pool") else read_proxy(body)
            template = templates.get(str(body["template"])) if body.get("template") else None
            # Older clients sent default values even with a template selected.
            # The new form sends a display title and explicitly edited fields.
            chosen = {k: v for k, v in (template or {}).items() if k != "title"}
            fields = (*templates.SYSTEM, *templates.LATER, "screen", "title", "note")
            if template and "title" not in body:
                fields = ("group",) if body.get("group") else ()
            chosen.update({k: body[k] for k in fields if k in body})
            if "device_profile" in body:
                chosen["device_profile"] = body["device_profile"]
            if "log_mode" in body:
                chosen["log_mode"] = body["log_mode"]
            if "touch" in body:
                chosen["touch"] = body["touch"] is True
            if "wifi" in body:
                chosen["wifi"] = body["wifi"] is True
            if chosen.get("root") and not self.admin():
                raise Forbidden()
            if chosen.get("apps"):
                self.need("apps")
            if template:
                for file in template["apps"]:
                    library.find(file)
            version = chosen.get("android", next(iter(images.versions()), ""))
            if "name" in body:
                name = str(body["name"])
            else:
                title = meta.title(body.get("title"))
                name = title if NAME.fullmatch(title) else "phone-" + secrets.token_hex(5)
            if not NAME.fullmatch(name):
                raise UserError("Недопустимое имя телефона")
            with device.lock(name):
                port = create(name, proxy, str(version),
                              chosen.get("google") is True, chosen.get("root") is True, chosen.get("certs") is True,
                              str(chosen.get("screen") or screens.BASIC), exclusive=body.get("exclusive") is True,
                              background=body.get("background", chosen.get("background", "auto")),
                              start=body.get("start", True), settings=chosen, batch=body.get("batch"),
                              device_profile=chosen.get("device_profile"), touch=chosen.get("touch") is True,
                              log_mode=str(chosen.get("log_mode") or "off"))
                if template:
                    templates.queue_apps(name, template["apps"])
            result = {}
            if proxy:
                try:
                    result = proxies.check(port)
                except UserError as e:
                    result["warning"] = str(e)
            report(self.who["name"], "create", name, "warning" if result.get("warning") else "info")
            return self.reply(200, {**result, "name": name})
        if self.path == "/api/checks":
            self.need("checks")
            if body.get("stop") is True:
                checks.request_stop(body.get("id"))
                self.record("остановил проверки")
                return self.reply(200, {"ok": True})
            if "remove" in body:
                checks.remove(str(body["remove"]))
                self.record("удалил отчёт проверки", str(body["remove"]))
                return self.reply(200, {"ok": True})
            if body.get("proxied") is True:
                self.need("proxy")
            started = checks.start(str(body["file"]), body["variants"], body.get("minutes", 3), str(body.get("locale") or ""), body.get("proxied") is True)
            self.record("запустил проверку", str(body["file"]))
            return self.reply(200, started)
        if self.path == "/api/templates":
            self.need("settings")
            if body.get("apps"):
                self.need("apps")
            if "remove" in body:
                templates.remove(str(body["remove"]))
                self.record("удалил шаблон", str(body["remove"]))
                return self.reply(200, {"ok": True})
            saved = templates.save(str(body["title"]), str(body["phone"]), body.get("apps") or [])
            self.record("сохранил шаблон", str(body["title"]))
            return self.reply(200, saved)
        if self.path == "/api/knowledge":
            if not self.admin():
                raise Forbidden()
            if "remove" in body:
                knowledge.remove(str(body["remove"]))
                self.record("удалил запись знаний", str(body["remove"]))
                return self.reply(200, {"ok": True})
            saved = knowledge.save(str(body.get("id") or ""), str(body["title"]), str(body["text"]))
            self.record("изменил знания", str(body["title"]))
            return self.reply(200, saved)
        if self.path == "/api/keys":
            self.need("api_keys")
            if "revoke" in body:
                api.revoke(str(body["revoke"]))
                self.record("отозвал ключ API", str(body["revoke"]))
            elif "release" in body:
                api.release(str(body["release"]))
                self.record("освободил телефон у ключа API", str(body["release"]))
            else:
                created = api.add_key(str(body["name"]), body["rights"], str(body.get("group") or ""), body["phones"])
                self.record("создал ключ API", str(body["name"]))
                return self.reply(200, created)
            return self.reply(200, {"ok": True})
        if self.path == "/api/apps":
            self.need("apps")
            library.remove(str(body["remove"]))
            self.record("удалил APK из библиотеки", "", str(body["remove"]))
            return self.reply(200, {"ok": True})
        if self.path == "/api/pool":
            self.need("proxy")
            if "probe" in body:
                address = str(body["probe"])
                if len(address) > 700 or len(address.splitlines()) != 1:
                    raise UserError("Введите один адрес прокси")
                candidate = pool.parse_address(address, body.get("type"))
                seen = proxies.check_direct(candidate)
                self.record("проверил прокси без назначения")
                if not seen:
                    raise UserError("Прокси не отвечает. Подключение телефона сохранено без изменений")
                return self.reply(200, pool.describe(candidate, seen))
            if "preview" in body:
                return self.reply(200, pool.add(body["preview"], body.get("type"), preview=True))
            if "save" in body:
                saved = pool.save_profile(body["save"], create_lock, available)
                self.record("сохранил прокси", saved["id"])
                return self.reply(200, saved)
            if "add" in body:
                added = pool.add(body["add"], body.get("type"))
                self.record("добавил прокси в список")
                return self.reply(200, added)
            if "check" in body:
                checked = pool.check(str(body["check"]))
                self.record("проверил прокси из списка", str(body["check"]))
                return self.reply(200, checked)
            pool.remove(str(body["remove"]))
            self.record("удалил прокси из списка", str(body["remove"]))
            return self.reply(200, {"ok": True})
        m = re.fullmatch(r"/api/phones/([a-z0-9-]+)", self.path)
        if m:
            action = body.get("action")
            if action not in ACTION_PERM:
                raise UserError("Неизвестная команда")
            self.need(ACTION_PERM[action])
            if action == "open_app":
                self.need("apps")
            if action == "meta" and "connection" in body:
                self.need("proxy")
            name = m[1]
            if not NAME.fullmatch(name):
                raise UserError("Недопустимое имя телефона")
            if action in ("module", "certs") and not self.admin():
                raise Forbidden()
            if action == "log":
                self.need("settings")
            event = "direct" if action == "proxy" and not body.get("proxy") else action
            try:
                available(name)
                if action in NOISY:
                    result = act(name, body)
                else:
                    with device.lock(name):
                        available(name)
                        find(name)
                        result = act(name, body)
            except UserError:
                if action in ACTION_PERM and action not in NOISY:
                    report(self.who["name"], event, name, "error")
                raise
            if action not in NOISY:
                self.record(event, name)
            return self.reply(200, result)
        self.reply(404, {"error": "Не найдено"})

    def files(self, name):
        path = parse_qs(urlsplit(self.path).query).get("path")
        if not path:
            return self.reply(200, transfer.listing(name))
        with tempfile.TemporaryDirectory() as folder:
            target = os.path.join(folder, "file")
            transfer.fetch(name, path[0], target)
            with open(target, "rb") as f:
                self.send_response(200)
                self.send_header("Content-Type", "application/octet-stream")
                self.send_header("Content-Disposition", "attachment")
                self.send_header("X-Content-Type-Options", "nosniff")
                self.send_header("Content-Length", str(os.fstat(f.fileno()).st_size))
                self.end_headers()
                shutil.copyfileobj(f, self.wfile, 1 << 20)

    @contextmanager
    def upload(self, size, limit, suffix):
        if not 0 < size <= limit:
            raise UserError(f"Файл должен быть не пустым и не больше {limit >> 20} МБ")
        fd, path = tempfile.mkstemp(suffix=suffix)
        try:
            with os.fdopen(fd, "wb") as f:
                while size:
                    chunk = self.rfile.read(min(size, 1 << 20))
                    if not chunk:
                        raise UserError("Файл загружен не полностью")
                    f.write(chunk)
                    size -= len(chunk)
            yield path
        finally:
            os.unlink(path)

    def log_message(self, *args):
        pass


checks.core = api.core = sys.modules[__name__]

if __name__ == "__main__":
    accounts.init()
    for p in phones():
        # Containers made by the original panel have no queue marker.
        # Adopt the current power state, then let one service control restarts.
        marker = device.folder(p["name"]) / "queued"
        if not marker.exists() and not archives.busy(p["name"]):
            if p["state"] == "running":
                turn_on(p["name"])
            run(["docker", "update", "--restart=no", "cp-" + p["name"]])
            marker.touch()
    api.recover()
    checks.recover()
    threading.Thread(target=forever, args=(start_next, 3), daemon=True).start()
    threading.Thread(target=forever, args=(maintain_all, 30), daemon=True).start()
    threading.Thread(target=forever, args=(wifi.maintain_all, 5), daemon=True).start()
    threading.Thread(target=forever, args=(load.measure, 20), daemon=True).start()
    threading.Thread(target=forever, args=(api.sweep, 10), daemon=True).start()
    threading.Thread(target=forever, args=(conditions.interrupt, 1), daemon=True).start()
    threading.Thread(target=ThreadingHTTPServer(("127.0.0.1", api.PORT), api.Handler).serve_forever, daemon=True).start()
    threading.Thread(target=runtime.sample_loop, name="host-metrics", daemon=True).start()
    # The optional TLS listener owns the public port and forwards locally.
    listen_port = int(os.environ.get("CP_PANEL_PORT", PORT))
    ThreadingHTTPServer(("127.0.0.1", listen_port), Handler).serve_forever()
