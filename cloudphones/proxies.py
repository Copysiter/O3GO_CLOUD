import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path
from urllib.parse import unquote, urlsplit

DIR = Path(__file__).resolve().parent / "proxy"
HOST = re.compile(r"[A-Za-z0-9]([A-Za-z0-9.-]{0,251}[A-Za-z0-9])?")
CHECK_URLS = ("https://ipv4-internet.yandex.net/api/v0/ip", "https://api.ipify.org")


class UserError(Exception):
    pass


def run(args, timeout=60):
    try:
        p = subprocess.run(args, capture_output=True, timeout=timeout)
    except subprocess.TimeoutExpired:
        raise UserError("Команда не ответила вовремя")
    if p.returncode:
        message = (p.stderr or p.stdout).decode("utf-8", "replace").strip()
        raise UserError(message[-500:] or "Команда завершилась с ошибкой")
    return p.stdout


def phone_ip(port):
    return f"10.77.0.{port - 5591}"


def parse(text, kind):
    text = text.strip()
    if "://" in text:
        url = urlsplit(text)
        kind, host, user, password = url.scheme, url.hostname, url.username, url.password
        user, password = unquote(user or ""), unquote(password or "")
        try:
            port = url.port
        except ValueError:
            port = None
    else:
        if "@" in text:
            login, address = text.rsplit("@", 1)
            user, _, password = login.partition(":")
            host, _, port = address.partition(":")
        else:
            host, port, user, password = (text.split(":", 3) + [""] * 3)[:4]
        port = int(port) if port.isascii() and port.isdigit() else None
    kind = {"socks5": "socks", "socks5h": "socks", "http": "http"}.get(kind)
    if not kind:
        raise UserError("Поддерживаются прокси SOCKS5 и HTTP")
    if not host or not HOST.fullmatch(host) or not port or not 0 < port < 65536:
        raise UserError("Неверный прокси. Пример: host:port:логин:пароль")
    proxy = {"type": kind, "tag": "proxy", "server": host, "server_port": port}
    if user:
        proxy.update(username=user, password=password)
    return proxy


def config(port, proxy):
    return {
        "log": {"level": "warn"},
        "dns": {"servers": [{"type": "local", "tag": "local"},
                            {"type": "tcp", "tag": "remote", "server": "8.8.8.8", "detour": "proxy"}],
                "final": "remote", "strategy": "ipv4_only"},
        "inbounds": [{"type": "tun", "tag": "in", "interface_name": f"cpt{port}",
                      "address": [f"10.78.{port - 5600}.1/30"], "mtu": 1500,
                      "auto_route": False, "stack": "gvisor"}],
        "outbounds": [proxy],
        "route": {"rules": [{"port": 53, "action": "hijack-dns"},
                            {"network": "udp", "action": "reject"}],
                  "final": "proxy", "default_domain_resolver": "local"},
    }


def describe(port):
    path = DIR / f"{port}.json"
    if not path.exists():
        return None
    p = json.loads(path.read_text(encoding="utf-8"))["outbounds"][0]
    return f"{'SOCKS5' if p['type'] == 'socks' else 'HTTP'} {p['server']}:{p['server_port']}"


def guard(port):
    # The blackhole stays when the tunnel is down, so the phone never falls back to the server IP.
    run(["ip", "route", "replace", "blackhole", "default", "metric", "4000", "table", str(port)])
    if not run(["ip", "rule", "show", "pref", str(port)]).strip():
        run(["ip", "rule", "add", "pref", str(port), "from", phone_ip(port), "lookup", str(port)])


def attach(port):
    device = f"cpt{port}"
    for _ in range(50):
        if Path(f"/sys/class/net/{device}").exists():
            break
        time.sleep(0.2)
    run(["sysctl", "-qw", f"net.ipv4.conf.{device}.rp_filter=2"])
    run(["ip", "route", "replace", "default", "dev", device, "table", str(port)])


def apply(port, proxy):
    guard(port)
    DIR.mkdir(mode=0o700, exist_ok=True)
    path = DIR / f"{port}.json"
    temp = path.with_suffix(".tmp")
    fd = os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(config(port, proxy), f, ensure_ascii=False)
    os.replace(temp, path)
    unit = f"cloudphone-proxy@{port}"
    run(["systemctl", "enable", unit])
    run(["systemctl", "restart", unit])


def clear(port):
    path = DIR / f"{port}.json"
    if not path.exists():
        return
    run(["systemctl", "disable", "--now", f"cloudphone-proxy@{port}"])
    if run(["ip", "rule", "show", "pref", str(port)]).strip():
        run(["ip", "rule", "del", "pref", str(port)])
    run(["ip", "route", "flush", "table", str(port)])
    path.unlink()


def exit_ip(port):
    for url in CHECK_URLS:
        try:
            out = run(["curl", "-sS", "--fail", "--max-time", "12", "--interface", f"if!cpt{port}", url], timeout=15)
        except UserError:
            continue
        found = re.search(rb"\d{1,3}(\.\d{1,3}){3}", out)
        if found:
            return found[0].decode()
    raise UserError("Прокси не отвечает. Интернет на телефоне заблокирован, пока прокси не заработает")


if __name__ == "__main__":
    if sys.argv[1] == "boot":
        for file in DIR.glob("*.json"):
            guard(int(file.stem))
    elif sys.argv[1] == "attach":
        attach(int(sys.argv[2]))
