"""One-time provisioning of the optional solid-color Android home screen."""
from pathlib import Path
import re

import device
from proxies import UserError

APK = Path(__file__).with_name("home.apk")
PACKAGE = "app.cloudephones.home"
ACTIVITY = PACKAGE + "/.Home"

# Stable identifiers stored in phone state and templates. Order defines the rotation.
# Each entry is (dark, light, dark name, light name).
PALETTE = {
    "basalt": ("#292d35", "#dbe1e7", "Базальт", "Туман"),
    "graphite": ("#35465d", "#92a5b6", "Графит", "Сталь"),
    "indigo": ("#292f59", "#8ea6d8", "Индиго", "Василёк"),
    "denim": ("#325e92", "#bedcec", "Деним", "Лёд"),
    "petrol": ("#173f48", "#b7d7ca", "Петрол", "Эвкалипт"),
    "teal": ("#266d70", "#78b7aa", "Бирюза", "Мята"),
    "pine": ("#28493e", "#a6b591", "Хвоя", "Шалфей"),
    "olive": ("#506749", "#d3c4ae", "Олива", "Песок"),
    "plum": ("#503551", "#655388", "Слива", "Сирень"),
    "clay": ("#95565d", "#e2b1ad", "Терракота", "Пыльная роза"),
}


def next_pair():
    try:
        key = (device.STATE / "home-next.txt").read_text()
        if key in PALETTE:
            return key
    except FileNotFoundError:
        pass
    return next(iter(PALETTE))


def advance(key):
    """Only after successful automatic creation, under panel.create_lock."""
    keys = list(PALETTE)
    tmp = device.STATE / "home-next.tmp"
    tmp.write_text(keys[(keys.index(key) + 1) % len(keys)])
    tmp.replace(device.STATE / "home-next.txt")


def validate(value):
    if value is None:
        return None   # stock Android, including legacy phones
    if isinstance(value, str) and value in PALETTE:
        return value
    if not isinstance(value, str) or not re.fullmatch(r"#[a-fA-F0-9]{6}", value):
        raise UserError("Выберите пару цветов или укажите фон в формате #RRGGBB")
    return value.lower()


def color(name):
    try:
        return validate((device.STATE / name / "home-color").read_text())
    except FileNotFoundError:
        return None


def provision(name):
    """Called under the phone lock. Do not override later changes made in Android."""
    folder = device.STATE / name
    mark = folder / "home-installed"
    if mark.exists():
        return
    rgb = color(name)
    if rgb is None:
        return
    result = device.adb(name, "install", "-r", str(APK), timeout=90)
    if b"Success" not in result:
        raise UserError("Не удалось установить Cloudephones Home")
    # Legacy HEX values stay fixed in both modes.
    dark, light = PALETTE[rgb][:2] if rgb in PALETTE else (rgb, rgb)
    reply = device.adb(name, "shell", "am", "broadcast", "--user", "0", "--include-stopped-packages",
                       "-n", PACKAGE + "/.ColorReceiver", "--es", "light", light[1:], "--es", "rgb", dark[1:])
    if b"result=1" not in reply:
        raise UserError("Android не подтвердил цвет фона")
    device.adb(name, "shell", "cmd", "package", "set-home-activity", "--user", "0", ACTIVITY)
    active = device.adb(name, "shell", "cmd", "package", "resolve-activity", "--brief", "--user", "0",
                        "-a", "android.intent.action.MAIN", "-c", "android.intent.category.HOME")
    if ACTIVITY.encode() not in active:
        raise UserError("Android не выбрал Cloudephones Home")
    device.adb(name, "shell", "input", "keyevent", "3")
    mark.touch()
