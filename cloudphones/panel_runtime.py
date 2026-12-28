"""Local Linux metrics, a bounded event log and Android screenshot conversion."""
from collections import deque
import io
import json
import os
import shutil
import struct
import threading
import time
from pathlib import Path

try:
    from PIL import Image
except ImportError:  # Existing installations can still serve the original PNG endpoint.
    Image = None


def jpeg(raw, thumbnail):
    """Android screencap without -p. Android 8+ appends a dataspace word."""
    if Image is None or len(raw) < 12:
        return None
    w, h, pixel_format = struct.unpack_from("<3I", raw)
    offset = len(raw) - w * h * 4
    if not (0 < w <= 8192 and 0 < h <= 8192 and pixel_format in (1, 2) and offset in (12, 16)):
        return None
    # Redroid uses opaque RGBA_8888 or RGBX_8888. Ignore alpha, including for resize.
    image = Image.frombuffer("RGBX", (w, h), memoryview(raw)[offset:], "raw", "RGBX", 0, 1)
    if thumbnail:
        image.thumbnail((360, 640), Image.Resampling.BILINEAR)
    result = io.BytesIO()
    image.convert("RGB").save(result, format="JPEG", quality=76 if thumbnail else 86)
    return result.getvalue()


def sample():
    # Ignore guest time (already included in user/nice) and virtual bridge traffic.
    cpu = list(map(int, Path("/proc/stat").read_text().splitlines()[0].split()[1:9]))
    devices = [line.split()[0] for line in Path("/proc/net/route").read_text().splitlines()[1:]
               if line.split()[1] == "00000000"]
    traffic = 0
    for device in set(devices):
        folder = Path("/sys/class/net") / device / "statistics"
        traffic += sum(int((folder / f"{direction}_bytes").read_text()) for direction in ("rx", "tx"))
    return (time.monotonic(), sum(cpu), cpu[3] + cpu[4], traffic if devices else None)


_metrics_lock = threading.Lock()
_last_sample = None
_last_rates = (None, None)
_history = deque(maxlen=31)


def collect_rates():
    """Keep a minute of real CPU/network readings even when the page is closed."""
    global _last_sample, _last_rates
    with _metrics_lock:
        now = sample()
        if _last_sample is not None:
            t, total, idle, net = _last_sample
            busy = 1 - (now[2] - idle) / max(1, now[1] - total)
            rate = None if net is None or now[3] is None else max(0, now[3] - net) * 8 / (now[0] - t) / 1e6
            _last_rates = (round(100 * min(1, max(0, busy))), round(rate, 3) if rate is not None else None)
            _history.append(dict(cpu=_last_rates[0], network=_last_rates[1]))
        _last_sample = now


def sample_loop():
    while True:
        try:
            collect_rates()
        except (OSError, KeyError, ValueError, IndexError):
            pass
        time.sleep(2)


def metrics(folder):
    disk = shutil.disk_usage(folder)
    data = {"disk": disk.used, "diskTotal": disk.total, "cpu": None, "memory": None,
            "memoryTotal": None, "network": None}
    try:
        mem = {p[0].rstrip(":"): int(p[1]) * 1024
               for p in (line.split() for line in Path("/proc/meminfo").read_text().splitlines())}
        data["memoryTotal"] = mem["MemTotal"]
        data["memory"] = mem["MemTotal"] - mem["MemAvailable"]
        with _metrics_lock:
            data["cpu"], data["network"] = _last_rates
            data["recent"] = list(_history)
    except (OSError, KeyError, ValueError, IndexError):
        pass  # The preview server also runs on non-Linux hosts.
    return data


event_types = frozenset(("create", "start", "stop", "delete", "reset", "proxy", "direct", "check", "apk", "code", "url", "text"))
_journal_lock = threading.Lock()


def journal(folder, *, name=None, action=None, level="info", clear=False, actor=None):
    """Keep only the operation name, never credentials, URLs, text, file names or error contents."""
    path = folder / ".panel-events.json"
    with _journal_lock:
        try:
            records = json.loads(path.read_text())
            if not isinstance(records, list):
                records = []
        except (FileNotFoundError, ValueError):
            records = []
        # Older panels only recorded a boolean result. Preserve their local history.
        for record in records:
            record.setdefault("level", "info" if record.get("ok") else "error")
        if clear:
            records = []
        elif name and (action in event_types or (actor and isinstance(action, str))):
            records.insert(0, {"at": int(time.time() * 1000), "name": name, "action": action, "actor": actor,
                               "level": level, "ok": level == "info"})
            records = records[:300]
        else:
            return records
        folder.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(".tmp")
        with os.fdopen(os.open(tmp, os.O_CREAT | os.O_WRONLY | os.O_TRUNC, 0o600), "w") as f:
            json.dump(records, f)
        os.replace(tmp, path)
        return records

