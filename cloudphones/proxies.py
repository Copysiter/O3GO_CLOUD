import ipaddress
import json
import os
import re
import subprocess
import sys
import threading
import time
from pathlib import Path
from urllib.parse import unquote, urlsplit

DIR = Path(__file__).resolve().parent / "proxy"
HOST = re.compile(r"[A-Za-z0-9]([A-Za-z0-9.-]{0,251}[A-Za-z0-9])?")
PRIVATE = "10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,100.64.0.0/10,169.254.0.0/16"
TRACE_URLS = ("https://www.cloudflare.com/cdn-cgi/trace", "https://1.1.1.1/cdn-cgi/trace")
COUNTRY = re.compile(r"_c_([A-Za-z]{2})(?=_|$)")        # the country inside an Infatica login
CHECK_URLS = ("https://ipv4-internet.yandex.net/api/v0/ip", "https://api.ipify.org")

seen_lock = threading.Lock()


class UserError(Exception):
    pass


def run(args, timeout=60, input=None):
    try:
        p = subprocess.run(args, capture_output=True, timeout=timeout, input=input)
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
    if user and not (user + password).isprintable():
        raise UserError("Недопустимые символы в логине или пароле")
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


def saved(port):
    path = DIR / f"{port}.json"
    return json.loads(path.read_text(encoding="utf-8"))["outbounds"][0] if path.exists() else None


def short(p):
    return f"{'SOCKS5' if p['type'] == 'socks' else 'HTTP'} {p['server']}:{p['server_port']}"


def country_of(p):
    found = COUNTRY.search(p.get("username", ""))
    return found and found[1].upper()


def describe(port):
    p = saved(port)
    return p and short(p)


def with_country(p, country):
    if not re.fullmatch(r"[A-Za-z]{2}", country):
        raise UserError("Страна - две латинские буквы, например US или DE")
    if not country_of(p):
        raise UserError("В логине этого прокси нет страны, смени строку целиком")
    return p | {"username": COUNTRY.sub("_c_" + country.upper(), p["username"], count=1)}


def full(p):
    """Everything about the proxy, the password too. Asked for only when its window is open."""
    if not p:
        return {"line": "", "type": "socks5", "country": None}
    user = p.get("username", "")
    login = f"{user}:{p.get('password', '')}@" if user else ""
    return {"line": f"{login}{p['server']}:{p['server_port']}", "type": "socks5" if p["type"] == "socks" else "http",
            "country": country_of(p)}


def set_country(port, country):
    apply(port, with_country(saved(port) or {}, country))


def remember(port, seen):
    with seen_lock:
        path = DIR / f"{port}.seen"
        path.write_text(json.dumps(seen)) if seen else path.unlink(missing_ok=True)


def last_check(port):
    try:
        with seen_lock:
            return json.loads((DIR / f"{port}.seen").read_text())
    except (OSError, ValueError):
        return None


def guard(port):
    # The blackhole stays when the tunnel is down, so the phone never falls back to the server IP.
    run(["ip", "route", "replace", "blackhole", "default", "metric", "4000", "table", str(port)])
    if not run(["ip", "rule", "show", "pref", str(port)]).strip():
        run(["ip", "rule", "add", "pref", str(port), "from", phone_ip(port), "lookup", str(port)])


def wall():
    """Phones may open connections to the internet, but not to the server or its local network."""
    new = ["-m", "conntrack", "--ctstate", "NEW", "-j", "DROP"]
    rules = [["iptables", "-s", "10.77.0.0/24", "-d", net, *new] for net in PRIVATE.split(",")]
    # Never install a wildcard rule that also changes unrelated Docker networks.
    for tool, *rule in rules:
        # Before routing, so it covers both the server itself and everything behind it.
        try:
            run([tool, "-w", "-t", "mangle", "-C", "PREROUTING", *rule])
        except UserError:
            run([tool, "-w", "-t", "mangle", "-I", "PREROUTING", *rule])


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
    remember(port, None)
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
    remember(port, None)
    if not path.exists():
        return
    run(["systemctl", "disable", "--now", f"cloudphone-proxy@{port}"])
    if run(["ip", "rule", "show", "pref", str(port)]).strip():
        run(["ip", "rule", "del", "pref", str(port)])
    run(["ip", "route", "flush", "table", str(port)])
    path.unlink()


def look(url, *way, input=None):
    limit = 6 if url in TRACE_URLS else 12
    try:
        out = run(["curl", "-4", "-sS", "--fail", "--max-time", str(limit), *way, url],
                  timeout=limit + 3, input=input)
    except UserError:
        return None
    # Trace also includes the destination host (h=1.1.1.1). Only ip= is the exit IP.
    fields = dict(line.split(b"=", 1) for line in out.splitlines() if b"=" in line)
    raw = fields.get(b"ip", out.strip())
    try:
        # Yandex returns a JSON string, ipify returns plain text.
        ip = str(ipaddress.IPv4Address(json.loads(raw) if raw.startswith(b'"') else raw.decode("ascii")))
    except ValueError:
        return None
    country = fields.get(b"loc", b"")
    return {"ip": ip, "country": country.decode() if re.fullmatch(rb"[A-Z]{2}", country) else None}


def seen_from(*way, input=None):
    """What the internet sees: IP, its country, and whether the IP changes with every connection."""
    seen = None
    for source in TRACE_URLS:
        result = look(source, *way, input=input)
        if result:
            url, seen = source, result
            if seen["country"]:
                break
    if not seen:
        for url in CHECK_URLS:
            seen = look(url, *way, input=input)
            if seen:
                break
    if not seen:
        return None
    again = look(url, *way, input=input)
    return seen | {"changes": bool(again and again["ip"] != seen["ip"]), "time": int(time.time())}


def check_direct(p):
    """Tries a proxy no phone uses. The password goes through stdin: arguments are visible to every process."""
    quote = lambda x: '"' + x.replace("\\", "\\\\").replace('"', '\\"') + '"'
    lines = ["proxy = " + quote(f"{'socks5h' if p['type'] == 'socks' else 'http'}://{p['server']}:{p['server_port']}")]
    if p.get("username"):
        lines.append("proxy-user = " + quote(f"{p['username']}:{p.get('password', '')}"))
    return seen_from("-K", "-", input="\n".join(lines).encode())


def check(port):
    seen = seen_from("--interface", f"if!cpt{port}")
    if seen:
        remember(port, seen)
        return seen
    remember(port, None)
    raise UserError("Прокси не отвечает. Интернет на телефоне заблокирован, пока прокси не заработает")


if __name__ == "__main__":
    if sys.argv[1] == "boot":
        wall()
        for file in DIR.glob("*.json"):
            guard(int(file.stem))
    elif sys.argv[1] == "attach":
        attach(int(sys.argv[2]))
