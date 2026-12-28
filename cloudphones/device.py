import secrets
import re
import threading
import time
from pathlib import Path

import proxies
import screens
from proxies import UserError, run

HERE = Path(__file__).resolve().parent
DATA = HERE / "data"    # Android's own files, controlled by the phone
STATE = HERE / "state"  # the panel's notes and traffic logs, never mounted into a phone
LABELS = ("port", "android", "google", "root", "certs", "screen")
ready = set()           # phones that finished booting
addresses = {}          # where ADB last reached each phone
used, started = {}, time.time()   # when somebody last watched or controlled each phone
locks, locks_guard = {}, threading.Lock()


def touch(name):
    used[name] = time.time()


def unused(name):
    """Seconds since somebody watched or controlled this phone."""
    return time.time() - used.get(name, started)


def lock(name):
    with locks_guard:
        return locks.setdefault(name, threading.RLock())


def folder(name):
    path = STATE / name
    path.mkdir(mode=0o700, parents=True, exist_ok=True)
    return path


def identity(name):
    """A number of the phone that stays until it is deleted: a new phone may get an old name."""
    with locks_guard:
        path = folder(name) / "id"
        if not path.exists():
            path.write_text("ph_" + secrets.token_hex(8))
        return path.read_text()


def wanted(name):
    return (STATE / name / "on").exists()


def phones():
    fields = "\t".join(['{{.Names}}', '{{.State}}'] + [f'{{{{.Label "cloudphone.{x}"}}}}' for x in LABELS])
    out = run(["docker", "ps", "-a", "--filter", "label=cloudphone.port", "--format", fields])
    found = []
    for line in out.decode().splitlines():
        if line.startswith("cp-"):
            name, state, port, android, google, root, certs, screen = (line.split("\t") + ["", ""])[:8]
            if not re.fullmatch("cp-[a-z0-9][a-z0-9-]{0,23}", name) or not 5601 <= int(port) <= 5700:
                continue
            name = name.removeprefix("cp-")
            try:
                number = identity(name)
            except FileNotFoundError:   # it is being deleted at this moment
                continue
            found.append({"id": number, "name": name, "state": state, "port": int(port), "android": android,
                          "google": google == "1", "root": root == "1", "certs": certs == "1", "screen": screens.shape(screen),
                          "proxy": proxies.describe(int(port)), "seen": proxies.last_check(int(port)), "wanted": wanted(name),
                          "ready": state == "running" and name in ready})
    return sorted(found, key=lambda x: x["name"])


def find(name):
    for phone in phones():
        if phone["name"] == name:
            return phone
    raise UserError("Такого телефона нет")


def serial(name):
    if name in addresses:
        return addresses[name]
    phone = find(name)
    if phone["state"] != "running":
        raise UserError("Телефон выключен")
    address = f"127.0.0.1:{phone['port']}"
    addresses[name] = address
    return address


# uiautomator is a Java program and needs what Android gives its own processes.
JAVA = r"export $(tr '\0' '\n' </proc/$(pidof adbd)/environ | grep '^[A-Z0-9_]*='); "
direct = set()   # phones of automatic checks: their commands go through Docker, which does not break off like ADB


def adb(name, *args, timeout=60):
    if name in direct and args[0] in ("shell", "exec-out"):
        return as_root(name, JAVA + " ".join(args[1:]), timeout=timeout)
    address = serial(name)
    cmd = ["adb", "-s", address, *args]
    try:
        return run(cmd, timeout=timeout)
    except UserError as e:
        # Retry only a known missing transport. A timed-out input might have run.
        if not any(msg in str(e) for msg in (f"device '{address}' not found", "device offline", "no devices/emulators found")):
            raise
        addresses.pop(name, None)
        if serial(name) != address:
            raise UserError("Телефон изменился. Обновите список")
        run(["adb", "connect", address], timeout=10)
        return run(cmd, timeout=timeout)


LOST = re.compile(r"offline|error: closed|not found|не ответила|connect|no devices|protocol fault", re.I)


def steady(name, work, tries=4):
    """ADB breaks off when a neighbour starts (redroid-doc #904). Connects again and repeats the work."""
    for left in range(tries - 1, -1, -1):
        try:
            return work()
        except UserError as e:
            if not left or not LOST.search(str(e)):
                raise
            address = f"127.0.0.1:{find(name)['port']}"
            try:
                run(["adb", "disconnect", address], timeout=15)
            except UserError:
                pass   # it was not connected
            time.sleep(2)


def quick(name, *args):
    return adb(name, *args, timeout=15)


def as_root(name, script, timeout=60):
    # Goes through Docker, so it needs neither ADB nor a Magisk permission prompt.
    return run(["docker", "exec", f"cp-{name}", "/system/bin/sh", "-c",
                "export PATH=/sbin:/system/bin:/system/xbin:/vendor/bin; " + script], timeout=timeout)


def booted(name):
    try:
        return run(["docker", "exec", f"cp-{name}", "/system/bin/getprop", "sys.boot_completed"],
                   timeout=15).strip() == b"1"
    except UserError:
        return False
