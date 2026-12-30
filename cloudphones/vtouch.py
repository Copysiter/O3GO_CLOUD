"""Virtual hardware touchscreen (uinput) so touches are not flagged as injected.

This is opt-in per phone.  When it is enabled, the panel creates a `vtouch<port>`
uinput device after Android has booted, restarts the framework once so InputReader
notices it, and routes taps/swipes/gestures through its FIFO instead of `input` or
scrcpy injection.  `/dev/uinput` belongs to the host kernel: names must be unique
and stale daemons cleaned up inside the owning container only.
"""
import json
import hashlib
import shlex
import threading
import time

import device
from proxies import run, UserError

HERE = device.HERE
DIR = HERE / "vtouch"
STATUS = "touch-status.json"
PINS = {"vtouch-x86_64": "de134ac274e87335b54357e898edb4137f0e64dd945f5a24c247d53aeccf1c0f"}
_guard = threading.Lock()


def wanted(name):
    return (device.folder(name) / "touch").exists()


def _path(name):
    return device.folder(name) / STATUS


def _save(name, **data):
    path = _path(name)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    tmp.replace(path)


def status(name):
    try:
        return json.loads(_path(name).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {"wanted": wanted(name), "state": "выключено" if not wanted(name) else "не применялась"}


def binary():
    """The binary for this server architecture, pinned by the build script's filename."""
    names = {"x86_64": "vtouch-x86_64", "amd64": "vtouch-x86_64",
             "aarch64": "vtouch-aarch64", "arm64": "vtouch-aarch64"}
    import platform
    name = names.get(platform.machine())
    if not name:
        raise UserError("Для этой архитектуры нет сборки vtouch")
    path = DIR / name
    if not path.is_file():
        raise UserError("На сервере нет бинарника vtouch для " + platform.machine())
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    if PINS.get(name) and digest != PINS[name]:
        raise UserError("Бинарник vtouch не совпал с закреплённой контрольной суммой")
    return path


def up(name):
    """Cheap check: the daemon runs and its FIFO is open, so it was started this boot."""
    try:
        out = device.as_root(name, "pgrep vtouch >/dev/null 2>&1 && [ -p /data/local/tmp/vf ] && echo UP || echo DOWN",
                             timeout=20)
        return out.strip() == b"UP"
    except (UserError, OSError):
        return False


# redroid does not populate /dev/input.  The node is created by hand because the
# input subsystem is shared; InputReader scans at startup, hence one framework
# restart.  __TAG__ is the ADB port, which keeps names unique across containers.
_SCRIPT = r"""
chmod 755 /data/local/tmp/vtouch
pkill -9 vtouch 2>/dev/null; sleep 0.5; rm -f /data/local/tmp/vf
mkfifo /data/local/tmp/vf
setsid /system/bin/sh -c "exec 4<>/data/local/tmp/vf; /data/local/tmp/vtouch __W__ __H__ __TAG__ <&4 >/data/local/tmp/vt.out 2>&1" </dev/null >/dev/null 2>&1 &
sleep 1.3
EV=$(awk '/Name=.vtouch__TAG__.$/{f=1} f&&/Handlers=/{print; exit}' /proc/bus/input/devices | grep -o 'event[0-9]*' | head -1)
[ -n "$EV" ] || { echo NODEV; exit 1; }
N=${EV#event}; MINOR=$((64+N))
rm -f /dev/input/$EV
mknod /dev/input/$EV c 13 $MINOR
chown 0:1004 /dev/input/$EV
chmod 0660 /dev/input/$EV
stop; sleep 3; start
for i in $(seq 1 25); do [ "$(getprop sys.boot_completed)" = 1 ] && break; sleep 2; done
echo DONE
"""


def ensure(name, width, height, port):
    """Bring the touchscreen up when needed; returns True if this call restarted it."""
    if not wanted(name):
        return False
    if up(name):
        _save(name, wanted=True, state="подключена", port=int(port), width=int(width), height=int(height),
              at=int(time.time()))
        return False
    path = binary()
    # docker cp walks the destination filesystem and on proxied redroid hits the
    # read-only /dev/tun.  A stdin copy avoids that and needs no container path.
    run(["docker", "exec", "-i", f"cp-{name}", "/system/bin/sh", "-c",
         "cat > /data/local/tmp/vtouch"], input=path.read_bytes(), timeout=60)
    script = (_SCRIPT.replace("__W__", str(int(width)))
                     .replace("__H__", str(int(height)))
                     .replace("__TAG__", str(int(port))))
    device.as_root(name, script, timeout=100)
    if not up(name):
        _save(name, wanted=True, state="ошибка", error="vtouch не запустился после перезапуска framework",
              port=int(port), at=int(time.time()))
        raise UserError("vtouch не запустился")
    _save(name, wanted=True, state="подключена", port=int(port), width=int(width), height=int(height),
          at=int(time.time()))
    return True


def activate_async(name, width, height, port):
    """Turn on the option immediately and let a background thread restart the framework."""
    mark = device.folder(name) / "touch"
    mark.write_text(str(int(port)))
    _save(name, wanted=True, state="подключается", port=int(port), at=int(time.time()))
    with _guard:
        def work():
            try:
                with device.lock(name):
                    if wanted(name):
                        ensure(name, width, height, port)
            except (UserError, OSError) as exc:
                _save(name, wanted=True, state="ошибка", error=str(exc)[:300], port=int(port), at=int(time.time()))
        threading.Thread(target=work, name=f"vtouch-{name}", daemon=True).start()


def set_wanted(name, on, width=None, height=None, port=None):
    mark = device.folder(name) / "touch"
    if on:
        if width is not None and port is not None:
            activate_async(name, width, height, port)
        else:
            mark.write_text("1")
        return
    mark.unlink(missing_ok=True)
    try:
        teardown(name)
    except (UserError, OSError):
        pass
    _save(name, wanted=False, state="выключено", at=int(time.time()))


def teardown(name):
    device.as_root(name, "pkill -9 vtouch 2>/dev/null; rm -f /data/local/tmp/vf /dev/input/event* 2>/dev/null; true",
                    timeout=20)


def send(name, line):
    """Deliver one FIFO command. False means it was not delivered."""
    try:
        out = device.as_root(name,
            "[ -p /data/local/tmp/vf ] && pgrep vtouch >/dev/null 2>&1 && "
            "{ echo " + shlex.quote(line) + " > /data/local/tmp/vf; echo OK; } || echo NO", timeout=20)
        return out.strip() == b"OK"
    except (UserError, OSError):
        return False


def tap(name, x, y):
    return send(name, f"T {int(x)} {int(y)}")


def swipe(name, x1, y1, x2, y2, ms):
    return send(name, f"S {int(x1)} {int(y1)} {int(x2)} {int(y2)} {int(ms)}")


def gesture(name, phase, x=None, y=None):
    if phase == "down":
        line = f"D {int(x)} {int(y)}"
    elif phase == "move":
        line = f"M {int(x)} {int(y)}"
    elif phase == "up":
        line = "U"
    else:
        raise UserError("Неизвестная фаза касания")
    return send(name, line)
