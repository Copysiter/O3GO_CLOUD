"""Connection metadata for test phones: off, cheap /proc/net snapshots, or PCAPdroid.

The cheap mode polls open sockets and never installs a VPN.  The deep mode ports the
PCAPdroid capture from the MVP: it gives raw `.pcap` files and application names, but
Android sees an active VPN, so it is opt-in per phone.
"""
import base64
import ipaddress
import json
import re
import secrets
import subprocess
import threading
import time

import device
import files
import pcaplog
from proxies import UserError

MODES = ("off", "proc", "pcap", "host")
MODE_TITLES = {"off": "Выключен", "proc": "Лёгкий: /proc/net", "pcap": "Глубокий: PCAPdroid",
               "host": "Хостовый захват (без VPN)"}
APP = "com.emanuelef.remote_capture"
FOLDER = "/sdcard/Download/PCAPdroid"
SESSION = 10 * 1024 ** 2
KEEP = 100 * 1024 ** 2
SHOW = 20 * 1024 ** 2
RETRY = 600
errors, pcap_status, retry_at = {}, {}, {}
host_status = {}
host_captures = {}
host_guard = threading.Lock()
PACKET = re.compile(r"^(\d+(?:\.\d+)?)\s+(?:\S+\s+(?:In|Out|P|B|M|O)\s+)?IP ([\d.]+)\.(\d+) > ([\d.]+)\.(\d+): (.*)$")


def _mode_path(name):
    return device.STATE / name / "log-mode"


def mode(name):
    try:
        value = _mode_path(name).read_text().strip()
        if value in MODES:
            return value
    except OSError:
        pass
    return "proc" if (device.STATE / name / "log-on").exists() else "off"


def enabled(name):
    return mode(name) != "off"


def _set_marker(name, value):
    on = device.folder(name) / "log-on"
    if value == "off":
        on.unlink(missing_ok=True)
    else:
        on.touch()


def _try_stop_pcap(name):
    try:
        if running(name):
            stop_pcap(name)
    except (UserError, OSError):
        pass


def set_mode(name, value, *, live=True, stop=True):
    if value not in MODES:
        raise UserError("Неизвестный режим журнала соединений")
    old = mode(name)
    if old == "pcap" and value != "pcap" and live and stop:
        _try_stop_pcap(name)
    if old == "host" and value != "host":
        stop_host(name)
    path = device.folder(name) / "log-mode"
    path.write_text(value)
    _set_marker(name, value)
    errors.pop(name, None)
    pcap_status.pop(name, None)
    retry_at.pop(name, None)
    if old == "pcap" and value != "pcap":
        _try_stop_pcap(name)
    return {"mode": value, "title": MODE_TITLES[value]}


def switch(name, on):
    """Compatibility used by checks and old callers: on means the cheap mode."""
    return set_mode(name, "proc" if on else "off")


def forget(name):
    stop_host(name)
    errors.pop(name, None)
    pcap_status.pop(name, None)
    retry_at.pop(name, None)


def describe(name):
    value = mode(name)
    if value == "off":
        return "выключен"
    if value == "pcap":
        return pcap_status.get(name, "запускается")
    if value == "host":
        return host_status.get(name, "запускается")
    return errors.get(name, "пишется")


def mode_info(name):
    value = mode(name)
    return {"mode": value, "title": MODE_TITLES[value], "status": describe(name)}


def packages(name):
    out = device.adb(name, "shell", "pm", "list", "packages", "-U").decode("utf-8", "replace")
    return {p: int(u) for p, u in re.findall(r"^package:([A-Za-z0-9._]+) uid:(\d+)", out, re.M)}


# --- cheap snapshots

def parse(text, apps):
    proto = None
    for line in text.splitlines():
        if line.strip() in {"tcp", "tcp6", "udp", "udp6"}:
            proto = line.strip()[:3]
            continue
        row = line.split()
        if not proto or len(row) < 8:
            continue
        try:
            uid = int(row[7])
            raw, port = row[2].split(":")
            if uid < 10000 or not int(port, 16):
                continue
            host = ipaddress.ip_address(b"".join(bytes.fromhex(raw[i:i + 8])[::-1] for i in range(0, len(raw), 8)))
            yield {"app": apps.get(uid, str(uid)), "host": str(getattr(host, "ipv4_mapped", None) or host),
                   "port": int(port, 16), "protocol": proto, "time": int(time.time())}
        except ValueError:
            continue


def _view_proc(name):
    try:
        return json.loads((device.STATE / name / "connections.json").read_text())
    except (FileNotFoundError, ValueError):
        return []


def _keep_proc(name):
    if mode(name) != "proc":
        return
    try:
        apps = {uid: app for app, uid in packages(name).items()}
        text = device.as_root(name, "for p in tcp tcp6 udp udp6; do echo $p; cat /proc/net/$p; done").decode()
        rows = list(parse(text, apps))
        path = device.folder(name) / "connections.json"
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps((rows + _view_proc(name))[:2000]))
        tmp.replace(path)
        errors.pop(name, None)
    except (UserError, OSError):
        errors[name] = "не удалось прочитать соединения"


# --- deep PCAPdroid

def logs(name):
    path = device.STATE / name / "logs"
    return sorted(path.glob("cp-*.pcap")) if path.exists() else []


def app_filter(installed):
    by_uid = {}
    for package, uid in sorted(installed.items()):
        if uid >= 10000 and package != APP:
            by_uid.setdefault(uid, package)
    return ",".join(sorted(by_uid.values()))


def prepare(name, installed):
    key_file = device.folder(name) / "key"
    if APP in installed and key_file.exists():
        return
    device.adb(name, "install", "-r", "-g", files.get("pcapdroid.apk"), timeout=300)
    device.adb(name, "shell", "appops", "set", APP, "ACTIVATE_VPN", "allow")
    device.adb(name, "shell", "am", "force-stop", APP)
    key = secrets.token_hex(16)
    xml = f"<?xml version='1.0' encoding='utf-8' standalone='yes' ?><map><string name=\"api_key\">{key}</string></map>"
    text = base64.b64encode(xml.encode()).decode()
    device.as_root(name, f"set -e; d=/data/data/{APP}; p=$d/shared_prefs; mkdir -p $p; "
                         f"echo {text} | base64 -d > $p/{APP}_preferences.xml; "
                         f"chown -R $(stat -c %u:%g $d) $p; chmod 771 $p; chmod 660 $p/{APP}_preferences.xml; "
                         f"restorecon -R $p 2>/dev/null || true")
    key_file.touch(mode=0o600)
    key_file.write_text(key)


def running(name):
    out = device.adb(name, "shell", "dumpsys", "activity", "services", APP + "/.CaptureService")
    return re.search(rb"ServiceRecord\{[^}]*CaptureService", out) is not None


def control(name, action, *extras):
    key = (device.STATE / name / "key").read_text()
    pairs = [x for k, v in (("action", action), ("api_key", key), *extras) for x in ("--es", k, v)]
    device.adb(name, "shell", "am", "start", "-W", "-n", f"{APP}/.activities.CaptureCtrl", *pairs)


def _wait_pcap(name, state):
    for _ in range(15):
        if running(name) == state:
            return
        time.sleep(1)
    raise UserError("PCAPdroid не запустил запись" if state else "PCAPdroid не остановил запись")


def stop_pcap(name):
    if running(name):
        control(name, "stop")
        _wait_pcap(name, False)


def sync(name):
    found = logs(name)
    if not found:
        return 0
    size = found[-1].stat().st_size
    data = device.adb(name, "exec-out", f"tail -c +{size + 1} {FOLDER}/{found[-1].name} 2>/dev/null | head -c {2 * SESSION}",
                      timeout=120)
    with open(found[-1], "ab") as f:
        f.write(data)
    total = 0
    for path in reversed(found):
        total += path.stat().st_size
        if total > KEEP and path != found[-1]:
            path.unlink()
    return size + len(data)


def start_pcap(name, apps):
    if not apps:
        raise UserError("Не удалось получить список приложений")
    stop_pcap(name)
    sync(name)
    file = time.strftime("cp-%Y%m%d-%H%M%S.pcap", time.gmtime())
    control(name, "start", ("pcap_dump_mode", "pcap_file"), ("pcap_name", file), ("app_filter", apps),
            ("dump_extensions", "true"), ("max_pkts_per_flow", "12"), ("max_dump_size", str(2 * SESSION)))
    _wait_pcap(name, True)
    old = [p.name for p in logs(name)]
    folder = device.folder(name) / "logs"
    folder.mkdir(mode=0o700, exist_ok=True)
    (folder / file).touch(mode=0o600)
    (device.folder(name) / "apps").write_text(apps)
    if old:
        device.adb(name, "shell", "rm", "-f", *(f"{FOLDER}/{x}" for x in old))


def _keep_pcap(name):
    if mode(name) != "pcap" or time.time() < retry_at.get(name, 0):
        return
    try:
        installed = packages(name)
        if not installed:
            raise UserError("Android ещё не готов")
        prepare(name, installed)
        apps, saved = app_filter(installed), device.STATE / name / "apps"
        size = sync(name)
        if (size >= SESSION or not running(name) or not saved.exists()
                or saved.read_text() != apps or not logs(name)):
            start_pcap(name, apps)
        pcap_status[name] = "пишется"
    except (UserError, OSError) as exc:
        pcap_status[name] = "ошибка запуска PCAPdroid: " + str(exc)[:120]
        retry_at[name] = time.time() + RETRY


def _pcap_rows(name):
    dumps = [p.read_bytes() for p in logs(name)]
    rows = []
    for item in pcaplog.summary(dumps, limit=1000):
        rows.append({"app": item["app"], "host": item["host"], "port": item["port"],
                     "protocol": item["proto"].lower(), "time": item["last"],
                     "first": item["first"], "count": item["count"]})
    return rows


# --- host capture: the same packets seen before they enter sing-box

_HOST_BRIDGE = None


def _bridge():
    global _HOST_BRIDGE
    if _HOST_BRIDGE:
        return _HOST_BRIDGE
    for line in subprocess.check_output(["ip", "-o", "-4", "addr", "show"], text=True).splitlines():
        if "10.77.0.1/" in line:
            _HOST_BRIDGE = line.split(":", 1)[1].split()[0].strip()
            return _HOST_BRIDGE
    raise UserError("Не найдена сеть телефонов 10.77.0.0/24")


def _port_apps(name):
    """Map local source ports to app labels using the same cheap sockets."""
    try:
        apps = {uid: app for app, uid in packages(name).items()}
        text = device.as_root(name, "for p in tcp tcp6 udp udp6; do echo $p; cat /proc/net/$p; done").decode()
    except (UserError, OSError):
        return {}
    result = {}
    proto = None
    for line in text.splitlines():
        if line.strip() in {"tcp", "tcp6", "udp", "udp6"}:
            proto = line.strip()[:3]
            continue
        row = line.split()
        if not proto or len(row) < 8:
            continue
        try:
            local, _sep, port = row[1].rpartition(":")
            if int(port, 16) and int(row[7]) >= 10000:
                result[(proto, int(port, 16))] = apps.get(int(row[7]), str(row[7]))
        except (ValueError, IndexError):
            continue
    return result


def _host_file(name):
    return device.STATE / name / "connections-host.json"


def _host_view(name):
    try:
        value = json.loads(_host_file(name).read_text())
        return value if isinstance(value, list) else []
    except (OSError, ValueError):
        return []


class _HostCapture:
    def __init__(self, name, port):
        self.name, self.port = name, port
        self.proc = None
        self.raw = None
        self.rows = {}
        self.port_apps = {}
        self.last_poll = 0
        self.lock = threading.Lock()
        self.stop = threading.Event()
        self.thread = threading.Thread(target=self.work, name="hostcap-" + name, daemon=True)
        self.flush_at = 0

    def start(self):
        with host_guard:
            if self.name in host_captures:
                return
            host_captures[self.name] = self
        self.thread.start()

    def work(self):
        bridge = None
        try:
            bridge = _bridge()
            self.port_apps = _port_apps(self.name)
            self.last_poll = time.monotonic()
            self.proc = subprocess.Popen(
                ["tcpdump", "-i", bridge, "-nn", "-tt", "-l", "-s", "96", "src", "host",
                 f"10.77.0.{self.port - 5591}",
                 "and", "not", "port", "5555"],
                stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, bufsize=1)
            raw_dir = device.STATE / self.name / "hostcap"
            raw_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
            self.raw = subprocess.Popen(
                ["tcpdump", "-i", bridge, "-nn", "-s", "96", "-U", "-w", str(raw_dir / "host.pcap"),
                 "-Z", "root", "-C", "50", "-W", "3", "src", "host", f"10.77.0.{self.port - 5591}",
                 "and", "not", "port", "5555"],
                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            host_status[self.name] = "пишется (хост)"
            for line in self.proc.stdout:
                if self.stop.is_set():
                    break
                self.ingest(line)
                now = time.monotonic()
                if now - self.flush_at >= 2:
                    self.flush()
                    self.flush_at = now
                if now - self.last_poll >= 20:
                    self.port_apps = _port_apps(self.name)
                    self.last_poll = now
            if not self.stop.is_set() and self.proc.poll() is not None:
                host_status[self.name] = f"ошибка хостового захвата (tcpdump {self.proc.returncode})"
                errors[self.name] = "tcpdump завершился до остановки"
        except (OSError, UserError) as exc:
            host_status[self.name] = "ошибка хостового захвата"
            errors[self.name] = str(exc)[:300]
        finally:
            if self.proc:
                try:
                    self.proc.terminate()
                except (OSError, subprocess.TimeoutExpired):
                    pass
            if self.raw:
                try:
                    self.raw.terminate()
                    self.raw.wait(timeout=2)
                except (OSError, subprocess.TimeoutExpired):
                    pass
            self.flush()
            with host_guard:
                if host_captures.get(self.name) is self:
                    host_captures.pop(self.name, None)

    def ingest(self, line):
        m = PACKET.match(line.strip())
        if not m:
            return
        ts, _src, sport, dst, dport, rest = m.groups()
        proto = "tcp" if rest.startswith("Flags ") else "udp" if rest.startswith("UDP") else "icmp"
        if proto == "icmp":
            return
        app = self.port_apps.get((proto, int(sport)), "не определено (хост)")
        key = (app, dst, int(dport), proto)
        with self.lock:
            row = self.rows.get(key)
            if row is None:
                self.rows[key] = {"app": app, "host": dst, "port": int(dport), "protocol": proto,
                                  "time": int(float(ts)), "first": int(float(ts)), "count": 1}
            else:
                row["time"] = max(row["time"], int(float(ts)))
                row["count"] += 1

    def flush(self):
        with self.lock:
            rows = sorted(self.rows.values(), key=lambda r: r["time"], reverse=True)[:1000]
        tmp = _host_file(self.name).with_suffix(".tmp")
        if not tmp.parent.is_dir():
            return
        tmp.write_text(json.dumps(rows, ensure_ascii=False))
        tmp.replace(_host_file(self.name))


def _keep_host(name):
    phone = device.find(name)
    if phone["state"] != "running":
        return
    with host_guard:
        if name in host_captures:
            return
    _HostCapture(name, phone["port"]).start()
    host_status[name] = "запускается"


def stop_host(name):
    with host_guard:
        capture = host_captures.pop(name, None)
    if capture:
        capture.stop.set()
        try:
            capture.proc.terminate()
        except (AttributeError, OSError):
            pass
    host_status.pop(name, None)


def view(name):
    value = mode(name)
    if value == "pcap":
        return _pcap_rows(name)
    if value == "host":
        return _host_view(name)
    return _view_proc(name)


def keep(name):
    if mode(name) == "proc":
        _keep_proc(name)
    elif mode(name) == "pcap":
        _keep_pcap(name)
    elif mode(name) == "host":
        _keep_host(name)


def stop(name):
    if mode(name) == "pcap":
        _try_stop_pcap(name)
        set_mode(name, "off", live=False)
    else:
        _keep_proc(name)
        set_mode(name, "off")


def capture_files(name):
    """Extra files for the ZIP: raw PCAP dumps in deep mode."""
    if mode(name) == "host":
        return [(p.name, p.read_bytes()) for p in sorted((device.STATE / name / "hostcap").glob("*.pcap"))]
    if mode(name) != "pcap":
        return []
    try:
        sync(name)
    except (UserError, OSError):
        pass
    return [(p.name, p.read_bytes()) for p in logs(name)]
