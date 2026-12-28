"""Hard conditions for testing one's own apps: slow network, flat battery, large text, a weak phone.

They change how the phone works, not what it says it is. The network is shaped between the phone and
the proxy; ADB is left out, so the panel keeps control even when the phone is fully offline.
"""
import json
import os
import re
import shlex
import threading
import time

import device
from device import adb
from proxies import UserError, run

# Our own round numbers, not measurements of any operator: (to the internet, from the internet) for tc netem.
NETWORKS = {
    "4g": ("4G: 20 Мбит/с, задержка 50 мс", "delay 25ms 5ms rate 10mbit", "delay 25ms 5ms rate 20mbit"),
    "3g": ("3G: 780 кбит/с, задержка 150 мс", "delay 75ms 15ms rate 330kbit", "delay 75ms 15ms rate 780kbit"),
    "2g": ("2G: 240 кбит/с, задержка 400 мс", "delay 200ms 40ms rate 120kbit", "delay 200ms 40ms rate 240kbit"),
    "bad": ("Плохая связь: 1 Мбит/с, теряется 5% пакетов", "delay 100ms 60ms loss 5% rate 500kbit", "delay 100ms 60ms loss 5% rate 1mbit"),
    "flaky": ("Обрывы: 20 секунд есть, 8 секунд нет", "delay 25ms 5ms rate 10mbit", "delay 25ms 5ms rate 20mbit"),
    "off": ("Интернета нет", "loss 100%", "loss 100%")}
CHOICES = {
    "network": {"": "Обычная", **{k: v[0] for k, v in NETWORKS.items()}},
    "battery": {"": "Как есть", "100": "100%, без зарядки", "50": "50%", "15": "15%, низкий", "5": "5%, почти пусто"},
    "power": {"": "Обычная", "2": "Слабый: 2 ядра, 3 ГБ", "1": "Очень слабый: 1 ядро, 2 ГБ"},
    "font": {"": "Обычный", "0.85": "Мелкий", "1.15": "Крупный", "1.3": "Очень крупный"},
    "theme": {"": "Светлая", "dark": "Тёмная"},
    "rotation": {"": "Как решит приложение", "0": "Всегда вертикально", "1": "Всегда на боку, влево", "3": "Всегда на боку, вправо"},
    "cutout": {"": "Нет", "hole": "Отверстие камеры", "tall": "Высокий вырез", "double": "Вырез сверху и снизу"},
    "navigation": {"": "Три кнопки", "gestures": "Жесты"}}
TITLES = {"network": "Сеть", "battery": "Батарея", "power": "Мощность", "font": "Размер текста", "theme": "Тема",
          "rotation": "Поворот", "cutout": "Вырез в экране", "navigation": "Навигация"}
EMPTY = {k: "" for k in CHOICES}
CUTOUT, GESTURES = "com.android.internal.display.cutout.emulation.", "com.android.internal.systemui.navbar.gestural"
UP, DOWN = 20, 8
applied, flaky = {}, {}   # name: container process the settings were given to; name: network with interruptions
guard = threading.RLock()


def path(name):
    return device.STATE / name / "conditions.json"


def read(name):
    try:
        return EMPTY | json.loads(path(name).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return dict(EMPTY)


def describe(name):
    return [f"{TITLES[k]}: {CHOICES[k][v]}" for k, v in read(name).items() if v]


def choices():
    return [{"id": k, "title": TITLES[k], "options": [{"id": a, "title": b} for a, b in CHOICES[k].items()]} for k in CHOICES]


def change(name, new):
    """Saves the wish. An empty dict returns everything to normal."""
    if not isinstance(new, dict) or any(k not in CHOICES or not isinstance(v, str) or v not in CHOICES[k] for k, v in new.items()):
        raise UserError("Такого условия нет")
    with guard:
        device.folder(name)
        data = read(name) | new if new else dict(EMPTY)
        temp = path(name).with_suffix(".tmp")
        temp.write_text(json.dumps(data), encoding="utf-8")
        temp.replace(path(name))
        applied.pop(name, None)


def process(name):
    return run(["docker", "inspect", "-f", "{{.State.Pid}}", f"cp-{name}"], timeout=15).decode().strip()


def forget(name):
    with guard:
        applied.pop(name, None)
        flaky.pop(name, None)


def keep(name):
    """Gives the phone its conditions after a change or a start. Costs nothing for an ordinary phone."""
    if not path(name).exists():
        return
    with guard:
        pid = process(name)
        if applied.get(name) == pid:
            return
        data = read(name)
        set_power(name, data["power"])
        set_network(name, pid, data["network"])
        device.as_root(name, android(data))   # not through ADB: it drops the connection right after a start
        applied[name] = pid
        if data == EMPTY:
            path(name).unlink()


def set_power(name, level):
    cores = os.cpu_count() or 1
    cpus, memory, swap = {"": (2, "4g", "8g"), "2": (2, "3g", "3g"), "1": (1, "2g", "2g")}[level]
    run(["docker", "update", "--cpus", str(min(cpus, cores)), "--memory", memory, "--memory-swap", swap, f"cp-{name}"])


def android(data):
    script = [f"cmd uimode night {'yes' if data['theme'] else 'no'}",
              f"settings put system font_scale {data['font'] or '1.0'}",
              f"wm user-rotation {'lock ' + data['rotation'] if data['rotation'] else 'free'}",
              f"dumpsys battery unplug && dumpsys battery set level {data['battery']}" if data["battery"] else "dumpsys battery reset"]
    script += [f"cmd overlay disable {CUTOUT}{x}" for x in ("hole", "tall", "double") if x != data["cutout"]]
    if data["cutout"]:
        script.append(f"cmd overlay enable {CUTOUT}{data['cutout']}")
    script.append(f"cmd overlay {'enable' if data['navigation'] else 'disable'} {GESTURES}")
    return "(" + " && ".join(script) + ") >/dev/null"


def shape(before, link, port, rule):
    """All goes through netem, except ARP and the panel's own ADB connection."""
    run([*before, "tc", "qdisc", "replace", "dev", link, "root", "handle", "1:", "prio", "bands", "3", "priomap", *["1"] * 16])
    run([*before, "tc", "qdisc", "replace", "dev", link, "parent", "1:2", "handle", "20:", "netem", "limit", "1000", *rule.split()])
    run([*before, "tc", "filter", "replace", "dev", link, "parent", "1:", "protocol", "arp", "prio", "1", "handle", "800::1",
         "u32", "match", "u32", "0", "0", "flowid", "1:1"])
    run([*before, "tc", "filter", "replace", "dev", link, "parent", "1:", "protocol", "ip", "prio", "2", "handle", "801::1",
         "u32", "match", "ip", "protocol", "6", "0xff", "match", "ip", port, "5555", "0xffff", "flowid", "1:1"])


def set_network(name, pid, kind):
    flaky.pop(name, None)
    inside = ["nsenter", "-t", pid, "-n"]
    number = re.search(r"eth0@if(\d+):", run([*inside, "ip", "-o", "link", "show", "eth0"]).decode())
    outside = number and re.search(rf"^{number[1]}: ([\w.-]+)", run(["ip", "-o", "link"]).decode(), re.M)
    if not outside:
        raise UserError("Не нашли сеть телефона")
    ends = [(inside, "eth0", "sport"), ([], outside[1], "dport")]
    if not kind:
        for before, link, _ in ends:
            if b"netem" in run([*before, "tc", "qdisc", "show", "dev", link]):
                run([*before, "tc", "qdisc", "del", "dev", link, "root"])
        return
    run(["modprobe", "-a", "sch_netem", "sch_prio", "cls_u32"])
    for end, rule in zip(ends, NETWORKS[kind][1:]):
        shape(*end, rule)
    if kind == "flaky":
        flaky[name] = {"ends": ends, "since": time.time(), "off": False}


def interrupt():
    """Every second: breaks and restores the network of phones with interruptions."""
    for name in list(flaky):
        with guard:
            x = flaky.get(name)
            if not x:
                continue
            off = (time.time() - x["since"]) % (UP + DOWN) >= UP
            if off == x["off"]:
                continue
            try:
                for end, rule in zip(x["ends"], NETWORKS["off" if off else "flaky"][1:]):
                    shape(*end, rule)
                x["off"] = off
            except UserError:   # the phone was switched off; it gets the network again after a start
                forget(name)


# --- what happens to an app in life

PACKAGE = re.compile(r"[A-Za-z][\w]*(\.[\w]+)+")
EVENTS = {"background": "Свернуть на 5 секунд", "kill": "Выгрузить из памяти и открыть", "lock": "Погасить экран на 5 секунд",
          "memory": "Сообщить о нехватке памяти"}


def front(name):
    out = adb(name, "shell", "dumpsys activity activities 2>/dev/null | grep -m1 -o 'topResumedActivity=.*' || true").decode("utf-8", "replace")
    found = re.search(r" u\d+ ([\w.]+)/", out)
    if not found or "launcher" in found[1]:
        raise UserError("Сначала открой приложение на телефоне")
    return found[1]


def event(name, kind, open_app):
    if kind not in EVENTS:
        raise UserError("Такого события нет")
    app = front(name)
    alive = lambda: adb(name, "shell", f"pidof {app} || true").split()
    if kind == "memory":
        adb(name, "shell", f"am send-trim-memory {app} RUNNING_CRITICAL")
        return app
    if kind == "lock":
        adb(name, "shell", "input keyevent 223; sleep 5; input keyevent 224; sleep 1; wm dismiss-keyguard")
        return app
    before = alive()
    adb(name, "shell", "input keyevent 3; sleep " + ("5" if kind == "background" else "2"))
    if kind == "kill":
        for _ in range(8):   # Android lets an app go only some seconds after it left the screen
            adb(name, "shell", f"am kill {app}; sleep 2")
            if not set(before) & set(alive()):
                break
        else:
            open_app(name, app)
            raise UserError("Android не выгрузил приложение: оно ещё работает в фоне, например играет музыку")
    open_app(name, app)
    return app


def numbers(name):
    """How the app on the screen does right now."""
    app = front(name)
    out = adb(name, "shell", f"dumpsys meminfo {app} | grep -m1 'TOTAL PSS'; dumpsys gfxinfo {app} | grep -m2 -E 'Total frames|Janky frames:'; "
                             f"dumpsys package {app} | grep -m1 versionName; true").decode("utf-8", "replace")
    find = lambda pattern: (re.search(pattern, out) or [None, None])[1]
    number = lambda x: int(x) if x else None
    return {"app": app, "version": find(r"versionName=(\S+)"), "memory": number(find(r"TOTAL PSS:\s+(\d+)")),
            "frames": number(find(r"Total frames rendered: (\d+)")), "slow": number(find(r"Janky frames: (\d+)"))}


def failures(name):
    """Crashes and freezes since the phone started, newest first. Own apps first of all, system ones are marked."""
    own = set(re.findall(r"package:(\S+)", adb(name, "shell", "pm list packages -3").decode("utf-8", "replace")))
    out = adb(name, "shell", "logcat -b events -d -v epoch -s am_crash:I am_anr:I | tail -n 200").decode("utf-8", "replace")
    found = []
    for row in out.splitlines():
        m = re.match(r"\s*(\d+)\.\d+ .*?(am_crash|am_anr)\s*: \[(.*)\]$", row)
        parts = m[3].split(",", 5 if m[2] == "am_crash" else 4) if m else []
        if len(parts) < 5:
            continue
        reason = f"{parts[4]}: {parts[5]}" if m[2] == "am_crash" and len(parts) > 5 else parts[4]
        found.append({"time": int(m[1]), "app": parts[2], "kind": "crash" if m[2] == "am_crash" else "freeze",
                      "reason": reason[:500], "own": parts[2].split(":")[0] in own})
    return found[::-1]


def log(name):
    return adb(name, "shell", "logcat -d -b main,system,crash,events -v threadtime", timeout=120)
