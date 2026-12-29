"""Walks through one's own app like a curious person: presses what it sees, goes back, notes what breaks.

It never types anything and leaves alone what costs money or deletes something.
"""
import hashlib
import re
import time

import api
import conditions
import device
import screens
import vtouch
from device import adb
from proxies import UserError

SHOTS, STEPS = 25, 200
AVOID = re.compile(r"\b(купить|оплат\w*|заплат\w*|пожертв\w*|удалить|стереть|очистить|выйти|отправить|позвонить|опубликовать|"
                   r"buy|pay|purchase|donate|delete|erase|remove|sign ?out|log ?out|send|call|publish|kaufen|bezahlen|löschen|abmelden|"
                   r"شراء|دفع|حذف|إرسال|اتصال|نشر|تبرع|تسجيل الخروج)\b", re.I)
SYSTEM = ("com.android.permissioncontroller", "com.google.android.permissioncontroller")   # questions about permissions
SMALL = 48   # dp, the smallest target Android's own guidelines recommend


def label(x):
    text = " ".join((x["text"] or x["description"]).split())
    return text[:60] or x["id"].split("/")[-1] or x["kind"]


def sign(x):
    """The same button on another visit. Digits change on their own: clocks, counters."""
    return x["kind"], x["id"], re.sub(r"\d+", "#", x["text"] or x["description"])[:24] if x["clickable"] else ""


def pressable(items, width, height):
    # A clickable parent can have no text while a separate child carries a destructive label.
    blocked = [x["box"] for x in items if x.get("password") or AVOID.search(
        " ".join((x["text"], x["description"], x["id"].replace("_", " "))))]

    def safe(x):
        x1, y1, x2, y2 = x["box"]
        return (0 <= x["x"] < width and 0 <= x["y"] < height and
                (x2 - x1) * (y2 - y1) < width * height * 0.8 and
                not any(a < x2 and b < y2 and c > x1 and d > y1 for a, b, c, d in blocked))

    return [x for x in items if x["clickable"] and x["enabled"] and safe(x)]


def look(name):
    """A few points of the picture: tells screens of a game apart and notices an empty one."""
    raw = adb(name, "exec-out", "screencap", timeout=20)
    width, height = (int.from_bytes(raw[i:i + 4], "little") for i in (0, 4))
    start = len(raw) - width * height * 4
    if not 0 < width < 5000 or not 0 < height < 5000 or not 0 <= start <= 64:
        raise UserError("Не получилось прочитать картинку экрана")
    points = []
    for row in range(16):
        for column in range(10):
            at = start + (int((row + .5) * height * .88 / 16 + height * .05) * width + int((column + .5) * width / 10)) * 4
            points.append(sum(raw[at:at + 3]) // 3)
    return {"width": width, "height": height, "points": points, "empty": max(points) - min(points) < 6}


def similar(a, b):
    return sum(abs(x - y) > 24 for x, y in zip(a, b)) < 24


class Walk:
    def __init__(self, name, app, seconds, save, stopped):
        self.name, self.app, self.seconds, self.save, self.stopped = name, app, seconds, save, stopped
        self.screens, self.crashes, self.issues, self.path = [], [], {}, []
        self.tried, self.pressed = set(), {}
        self.steps = self.unreadable = self.away = 0
        self.memory, self.start = 0, 0
        self.dpi = screens.get(device.find(name)["screen"]["id"])[4]

    def shell(self, script, timeout=20):
        return adb(self.name, "shell", script, timeout=timeout).decode("utf-8", "replace")

    def open(self, cold=False):
        if cold:
            self.shell(f"am force-stop {self.app}")
        began = time.monotonic()
        api.open_app(self.name, self.app)
        return round((time.monotonic() - began) * 1000)

    def state(self):
        """(package in front, number of failures so far)"""
        out = self.shell("dumpsys activity activities 2>/dev/null | grep -m1 -E 'topResumedActivity|mResumedActivity'; "
                         f"logcat -b events -d -s am_crash:I am_anr:I | grep -c -F ',{self.app}'; true")
        front, count = re.search(r" u\d+ ([\w.]+)/", out), re.search(r"^(\d+)\s*$", out, re.M)
        return front[1] if front else "", int(count[1]) if count else 0

    def failure(self, before):
        """Writes down what happened and what was done before it."""
        fresh = [x for x in conditions.failures(self.name) if x["app"].split(":")[0] == self.app]
        for x in fresh[:max(1, len(fresh) - before)]:
            self.crashes.append({"kind": x["kind"], "reason": x["reason"], "steps": self.path[-6:], "screen": len(self.screens) - 1 if self.screens else None})

    def issue(self, kind, x, screen):
        key = kind, x["kind"], x["id"], label(x)
        if key not in self.issues and len(self.issues) < 100:
            size = [round((x["box"][i + 2] - x["box"][i]) * 160 / self.dpi) for i in (0, 1)]
            self.issues[key] = {"kind": kind, "what": label(x), "size": size, "screen": screen}

    def inspect(self, items, screen, width, height):
        for x in items:
            box = x["box"]
            whole = box[0] > 0 and box[1] > 0 and box[2] < width and box[3] < height   # not cut by the edge
            if not x["clickable"] or not x["enabled"]:
                continue
            if whole and min(box[2] - box[0], box[3] - box[1]) * 160 / self.dpi < SMALL - 1:
                self.issue("small", x, screen)
            inside = any((y["text"] or y["description"]) and y["box"][0] >= box[0] and y["box"][1] >= box[1]
                         and y["box"][2] <= box[2] and y["box"][3] <= box[3] for y in items)
            if not inside and x["kind"] != "EditText":
                self.issue("unnamed", x, screen)

    def remember(self, key, picture, items):
        """Number of this screen; a new one gets a picture."""
        for i, s in enumerate(self.screens):
            if key and s["key"] == key or items is None and s["points"] and similar(s["points"], picture["points"]):
                return i
        if len(self.screens) >= SHOTS:
            return None
        number = len(self.screens)
        self.save(number, adb(self.name, "exec-out", "screencap", "-p", timeout=30))
        title = next((label(x) for x in items or [] if x["text"] and not x["clickable"]), "")
        self.screens.append({"key": key, "points": picture["points"] if items is None else None, "title": title,
                             "after": self.path[-1] if self.path else "", "empty": picture["empty"] and not any(x["text"] for x in items or []), "width": picture["width"], "height": picture["height"]})
        if items is not None:
            self.inspect(items, number, picture["width"], picture["height"])
        return number

    def tap(self, x, y, what):
        self.path.append(f"Нажал «{what}»")
        if vtouch.wanted(self.name):
            if not vtouch.tap(self.name, int(x), int(y)):
                raise UserError("vtouch не принял нажатие")
        else:
            self.shell(f"input tap {int(x)} {int(y)}")

    def back(self):
        self.path.append("Назад")
        self.shell("input keyevent 4")

    def step(self):
        picture = look(self.name)
        try:
            items = api.read_ui(self.name)
        except (api.ApiError, UserError):
            items = None
        if self.stopped() or self.state()[0] != self.app:
            return False
        width, height = picture["width"], picture["height"]
        if not items:
            # Never guess coordinates on an unreadable screen or a system permission prompt.
            self.remember(None, picture, None)
            self.unreadable += 1
            return self.unreadable < 2
        self.unreadable = 0
        key = hashlib.sha1(repr(sorted({sign(x) for x in items})).encode()).hexdigest()[:12]
        self.remember(key, picture, items)
        fresh = [x for x in pressable(items, width, height) if (key, sign(x)) not in self.tried]
        if fresh:
            x = min(fresh, key=lambda x: (self.pressed.get(sign(x), 0), x["y"], x["x"]))
            self.tried.add((key, sign(x)))
            self.pressed[sign(x)] = self.pressed.get(sign(x), 0) + 1
            return self.tap(x["x"], x["y"], label(x))
        long = next((x for x in items if x["scrollable"]), None)
        if long and (key, "scroll") not in self.tried:
            self.tried.add((key, "scroll"))
            self.path.append("Пролистал вниз")
            a, b = long["box"][1], long["box"][3]
            if vtouch.wanted(self.name):
                if not vtouch.swipe(self.name, long["x"], int(b - (b - a) * .2), long["x"],
                                    int(a + (b - a) * .2), 300):
                    raise UserError("vtouch не принял свайп")
                return True
            return self.shell(f"input swipe {long['x']} {int(b - (b - a) * .2)} {long['x']} {int(a + (b - a) * .2)} 300")
        self.back()

    def go(self):
        self.shell("settings put secure immersive_mode_confirmations confirmed")   # Android's own hint would cover the app
        self.start = device.steady(self.name, lambda: self.open(cold=True))
        time.sleep(3)
        self.end, self.known = time.monotonic() + self.seconds, 0
        while time.monotonic() < self.end and self.steps < STEPS and not self.stopped():
            if not device.steady(self.name, self.turn):
                break
        device.steady(self.name, self.finish)
        return device.steady(self.name, self.report)

    def turn(self):
        """One look and one press. False when there is no sense to go on."""
        front, count = self.state()
        if count > self.known:
            self.failure(self.known)
            self.known = count
            if len(self.crashes) >= 5:
                return False
            self.open(cold=True)
            time.sleep(3)
            return True
        if front in SYSTEM:
            self.away += 1
            if self.away > 5:
                return False
            self.back()
            time.sleep(1)
            return True
        if front != self.app:
            self.away += 1
            if self.away > 15:   # it cannot be kept open
                return False
            self.path.append(f"Открылось другое: {front or 'пустой экран'}. Вернулся")
            self.open()
            time.sleep(2)
            return True
        if self.step() is False:
            return False
        self.steps += 1
        if self.steps % 10 == 1:
            self.measure()
        time.sleep(1.2)
        return True

    def finish(self):
        front, count = self.state()   # the last press may have broken it
        if count > self.known:
            self.failure(self.known)
            self.known = count
        elif front == self.app:
            self.measure()

    def measure(self):
        found = re.search(r"TOTAL PSS:\s+(\d+)", self.shell(f"dumpsys meminfo {self.app} | grep -m1 'TOTAL PSS'; true"))
        self.memory = max(self.memory, int(found[1]) if found else 0)

    def report(self):
        try:
            frames = self.shell(f"dumpsys gfxinfo {self.app} | grep -m2 -E 'Total frames|Janky frames:'; true")
        except UserError:
            frames = ""   # the phone is lost, but what was seen is worth keeping
        total, slow = re.search(r"rendered: (\d+)", frames), re.search(r"Janky frames: (\d+)", frames)
        for i, s in enumerate(self.screens):
            if s["empty"]:
                self.issues["empty", i] = {"kind": "empty", "what": s["title"] or s["after"] or "Первый экран", "size": None, "screen": i}
        return {"start": self.start, "steps": self.steps, "memory": self.memory, "frames": int(total[1]) if total else 0, "slow": int(slow[1]) if slow else 0,
                "blind": bool(self.screens) and all(s["key"] is None for s in self.screens), "crashes": self.crashes, "issues": list(self.issues.values()),
                "screens": [{k: s[k] for k in ("title", "after", "width", "height")} for s in self.screens]}
