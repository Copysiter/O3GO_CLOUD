"""One-time provisioning of the optional solid-color Android home screen."""
from pathlib import Path
import re

import device
from proxies import UserError

APK = Path(__file__).with_name("home.apk")
PACKAGE = "app.cloudephones.home"
ACTIVITY = PACKAGE + "/.Home"


def validate(value):
    if value is None:
        return None   # stock Android, including legacy phones
    if not isinstance(value, str) or not re.fullmatch(r"#[a-fA-F0-9]{6}", value):
        raise UserError("Цвет фона должен быть в формате #RRGGBB")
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
    # Only the six validated digits travel through the Android shell.
    reply = device.adb(name, "shell", "am", "broadcast", "--user", "0", "--include-stopped-packages",
                       "-n", PACKAGE + "/.ColorReceiver", "--es", "rgb", rgb[1:])
    if b"result=1" not in reply:
        raise UserError("Android не подтвердил цвет фона")
    device.adb(name, "shell", "cmd", "package", "set-home-activity", "--user", "0", ACTIVITY)
    active = device.adb(name, "shell", "cmd", "package", "resolve-activity", "--brief", "--user", "0",
                        "-a", "android.intent.action.MAIN", "-c", "android.intent.category.HOME")
    if ACTIVITY.encode() not in active:
        raise UserError("Android не выбрал Cloudephones Home")
    device.adb(name, "shell", "input", "keyevent", "3")
    mark.touch()
