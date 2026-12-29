"""Turns PCAPdroid dumps into a list of who connected where. The input comes from a phone: do not trust it."""
import ipaddress
import re
import struct

TRAILER = 0x01072021
MAX_FLOWS = 200_000
HOST = re.compile(r"[A-Za-z0-9_-][A-Za-z0-9._-]{0,252}")


def clean(raw):
    text = raw.decode("ascii", "replace").rstrip(".").lower()
    return text if HOST.fullmatch(text) else None


def tls_name(data):
    if data[:1] != b"\x16" or data[5:6] != b"\x01":
        return None
    at = 43                                                   # record, handshake, version, random
    at += 1 + data[at]                                        # session id
    at += 2 + struct.unpack_from(">H", data, at)[0]           # ciphers
    at += 1 + data[at]                                        # compression
    end = at + 2 + struct.unpack_from(">H", data, at)[0]
    at += 2
    while at + 4 <= min(end, len(data)):
        kind, size = struct.unpack_from(">HH", data, at)
        if kind == 0:
            length = struct.unpack_from(">H", data, at + 7)[0]
            raw = data[at + 9:at + 9 + length]
            return clean(raw) if len(raw) == length else None
        at += 4 + size
    return None


def http_name(data):
    found = re.match(rb"[A-Z]{3,7} [^\r\n]* HTTP/1\.[01]\r\n(?:[^\r\n]+\r\n)*?host: *([^\r\n:]+)", data, re.I)
    return clean(found[1].strip()) if found else None


def dns_label(data, at):
    parts, end = [], None
    for _ in range(64):
        size = data[at]
        if size == 0:
            return b".".join(parts), end or at + 1
        if size >= 0xC0:
            end = end or at + 2
            at = (size & 0x3F) << 8 | data[at + 1]
        else:
            parts.append(data[at + 1:at + 1 + size])
            at += 1 + size
    raise ValueError("DNS name loop")


def dns_answers(data):
    questions, answers = struct.unpack_from(">HH", data, 4)
    if questions != 1:
        return
    raw, at = dns_label(data, 12)
    name, at = clean(raw), at + 4
    for _ in range(min(answers, 64)):
        _, at = dns_label(data, at)
        kind, _, _, size = struct.unpack_from(">HHIH", data, at)
        at += 10
        if name and (kind, size) in ((1, 4), (28, 16)):
            yield str(ipaddress.ip_address(data[at:at + size])), name
        at += size


def packets(data):
    if len(data) < 24 or struct.unpack_from("<I", data)[0] != 0xA1B2C3D4:
        return
    if struct.unpack_from("<I", data, 20)[0] != 1:
        return
    at = 24
    while at + 16 <= len(data):
        seconds, _, size, _ = struct.unpack_from("<IIII", data, at)
        at += 16
        if at + size > len(data):
            return
        yield seconds, data[at:at + size]
        at += size


def decode(frame):
    """(app, protocol, source, source port, target, target port, tcp flags, payload) or None"""
    ip, app = frame[14:], ""
    if len(frame) >= 46 and struct.unpack_from(">I", frame, len(frame) - 32)[0] == TRAILER:
        app = frame[-24:-4].split(b"\0")[0].decode("utf-8", "replace")
        ip = frame[14:-32]
    if ip[0] >> 4 == 4:
        size, proto, start = struct.unpack_from(">H", ip, 2)[0], ip[9], (ip[0] & 15) * 4
        source, target = ip[12:16], ip[16:20]
    elif ip[0] >> 4 == 6:
        size, proto, start = struct.unpack_from(">H", ip, 4)[0] + 40, ip[6], 40
        source, target = ip[8:24], ip[24:40]
    else:
        return None
    if proto not in (6, 17):
        return None
    body = ip[start:size]
    sport, dport = struct.unpack_from(">HH", body)
    skip, flags = ((body[12] >> 4) * 4, body[13]) if proto == 6 else (8, 0)
    return app, "TCP" if proto == 6 else "UDP", source, sport, target, dport, flags, body[skip:]


def flows(data):
    names, active, found = {}, {}, []
    for seconds, frame in packets(data):
        try:
            packet = decode(frame)
            if not packet:
                continue
            app, proto, source, sport, target, dport, flags, payload = packet
            if proto == "UDP" and sport == 53:
                names.update(dns_answers(payload))
            if 53 in (sport, dport):
                continue
            key = (proto, source, sport, target, dport)
            if (proto, target, dport, source, sport) in active:
                continue                                      # an answer from the server
            flow = active.get(key)
            if flow is None or flags & 0x12 == 0x02 and flow["data"]:
                if len(found) >= MAX_FLOWS:
                    break
                address = str(ipaddress.ip_address(target))
                flow = active[key] = {"time": seconds, "app": app, "proto": proto, "ip": address,
                                      "port": dport, "host": names.get(address), "data": b"", "named": False}
                found.append(flow)
            flow["app"] = flow["app"] or app
            if payload and not flow["named"] and len(flow["data"]) < 8192:
                flow["data"] += payload
                name = tls_name(flow["data"]) or http_name(flow["data"])
                if name:
                    flow.update(host=name, named=True)
        except (struct.error, IndexError, ValueError):
            continue
    return found


def summary(dumps, limit=1000):
    """One row per app, site and port; newest first."""
    rows = {}
    for data in dumps:
        for f in flows(data):
            key = (f["app"], f["host"] or f["ip"], f["port"], f["proto"])
            row = rows.setdefault(key, {"app": f["app"], "host": key[1], "port": f["port"], "proto": f["proto"],
                                        "count": 0, "first": f["time"], "last": f["time"]})
            row["count"] += 1
            row["first"], row["last"] = min(row["first"], f["time"]), max(row["last"], f["time"])
    return sorted(rows.values(), key=lambda r: r["last"], reverse=True)[:limit]
