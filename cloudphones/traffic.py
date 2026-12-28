"""Opt-in connection metadata for test devices. No packet capture or payloads."""
import ipaddress
import json
import re
import time

import device
from proxies import UserError

errors = {}


def packages(name):
    out = device.adb(name, "shell", "pm", "list", "packages", "-U").decode("utf-8", "replace")
    return {p: int(u) for p, u in re.findall(r"^package:([A-Za-z0-9._]+) uid:(\d+)", out, re.M)}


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


def enabled(name):
    return (device.STATE / name / "log-on").exists()


def describe(name):
    return errors.get(name, "пишется") if enabled(name) else "выключен"


def forget(name):
    errors.pop(name, None)


def view(name):
    try:
        return json.loads((device.STATE / name / "connections.json").read_text())
    except FileNotFoundError:
        return []


def keep(name):
    if not enabled(name):
        return
    try:
        apps = {uid: app for app, uid in packages(name).items()}
        text = device.as_root(name, "for p in tcp tcp6 udp udp6; do echo $p; cat /proc/net/$p; done").decode()
        rows = list(parse(text, apps))
        path = device.folder(name) / "connections.json"
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps((rows + view(name))[:2000]))
        tmp.replace(path)
        forget(name)
    except (UserError, OSError):
        errors[name] = "не удалось прочитать соединения"


def switch(name, on):
    mark = device.folder(name) / "log-on"
    if on:
        mark.touch()
        keep(name)
    else:
        mark.unlink(missing_ok=True)
        forget(name)


def stop(name):
    keep(name)
    switch(name, False)
