"""One-time provisioning of the optional solid-color Android home screen."""
from pathlib import Path
import re

import device
from proxies import UserError

APK = Path(__file__).with_name("home.apk")
PACKAGE = "app.cloudephones.home"
ACTIVITY = PACKAGE + "/.Home"

# Stable identifiers stored in phone state and templates. Order defines the rotation.
# Every preset stays dark regardless of Android night mode.
PALETTE = {
    "basalt": ("#292d35", "Базальт"),
    "graphite": ("#35465d", "Графит"),
    "indigo": ("#292f59", "Индиго"),
    "denim": ("#325e92", "Деним"),
    "petrol": ("#173f48", "Петрол"),
    "teal": ("#266d70", "Бирюза"),
    "pine": ("#28493e", "Хвоя"),
    "olive": ("#506749", "Олива"),
    "plum": ("#503551", "Слива"),
    "clay": ("#95565d", "Терракота"),
}


def next_color():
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
        raise UserError("Выберите цвет или укажите фон в формате #RRGGBB")
    return value.lower()


def color(name):
    try:
        return validate((device.STATE / name / "home-color").read_text())
    except FileNotFoundError:
        return None


def change(name, value):
    """Stage a launcher change for the next provisioning pass, including stopped devices."""
    folder = device.folder(name)
    if value == color(name):
        return
    stock = folder / "home-stock"
    path = folder / "home-color"
    if value is None:
        stock.touch()
        path.unlink(missing_ok=True)
    else:
        temp = path.with_suffix(".tmp")
        temp.write_text(validate(value))
        temp.replace(path)
        stock.unlink(missing_ok=True)
    (folder / "home-installed").unlink(missing_ok=True)


def provision(name):
    """Called under the phone lock. Do not override later changes made in Android."""
    folder = device.STATE / name
    mark = folder / "home-installed"
    if mark.exists():
        return
    rgb = color(name)
    if rgb is None:
        stock = folder / "home-stock"
        if stock.exists():
            choices = device.adb(name, "shell", "cmd", "package", "query-activities", "--brief",
                                 "--user", "0", "-a", "android.intent.action.MAIN",
                                 "-c", "android.intent.category.HOME").decode().splitlines()
            launcher = next((x.strip() for x in choices if re.fullmatch(r"[\w.]+/[\w.$]+", x.strip())
                             and not x.strip().startswith(PACKAGE + "/")), None)
            if not launcher:
                raise UserError("Штатный лаунчер Android не найден")
            select_launcher(name, launcher)
            stock.unlink()
        return
    result = device.adb(name, "install", "-r", str(APK), timeout=90)
    if b"Success" not in result:
        raise UserError("Не удалось установить Cloudephones Home")
    if rgb in PALETTE:
        rgb = PALETTE[rgb][0]
    reply = device.adb(name, "shell", "am", "broadcast", "--user", "0", "--include-stopped-packages",
                       "-n", PACKAGE + "/.ColorReceiver", "--es", "rgb", rgb[1:])
    if b"result=1" not in reply:
        raise UserError("Android не подтвердил цвет фона")
    select_launcher(name, ACTIVITY)
    mark.touch()


def select_launcher(name, activity):
    device.adb(name, "shell", "cmd", "package", "set-home-activity", "--user", "0", activity)
    active = device.adb(name, "shell", "cmd", "package", "resolve-activity", "--brief", "--user", "0",
                        "-a", "android.intent.action.MAIN", "-c", "android.intent.category.HOME")
    if activity.encode() not in active:
        raise UserError("Android не подтвердил выбор лаунчера")
    device.adb(name, "shell", "input", "keyevent", "3")
