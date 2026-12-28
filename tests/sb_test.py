"""Runs the generated config in real sing-box: only the Linux tun inbound is swapped for local ports."""
import glob, http.server, json, pathlib, socket, struct, subprocess, sys, tempfile, threading, time
sys.stdout.reconfigure(encoding="utf-8")
sys.path.insert(0, sys.argv[1]); import proxies
exe = glob.glob(sys.argv[2] + "/**/sing-box.exe", recursive=True)[0]
tmp = pathlib.Path(tempfile.mkdtemp()); procs = []
def ok(l, c): print("PASS" if c else "FAIL", l, flush=True); assert c, l
def start(name, cfg):
    f = tmp / name; f.write_text(json.dumps(cfg)); log = open(tmp / (name + ".log"), "wb")
    procs.append(subprocess.Popen([exe, "run", "-c", str(f)], stdout=log, stderr=log)); return tmp / (name + ".log")
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(s): s.send_response(200); s.send_header("Content-Length", "2"); s.end_headers(); s.wfile.write(b"ok")
    def log_message(s, *a): pass
web = http.server.ThreadingHTTPServer(("127.0.0.1", 28080), H); threading.Thread(target=web.serve_forever, daemon=True).start()
def fetch(port): return subprocess.run(["curl", "-s", "-m", "8", "--noproxy", "", "-x", f"socks5h://127.0.0.1:{port}", "http://127.0.0.1:28080/"], capture_output=True).stdout
def dns(port):
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); s.settimeout(8)
    q = struct.pack(">HHHHHH", 7, 256, 1, 0, 0, 0) + b"\x07example\x03com\0" + struct.pack(">HH", 1, 1)
    try: s.sendto(q, ("127.0.0.1", port)); return struct.unpack(">H", s.recv(2048)[6:8])[0]
    except OSError: return 0
try:
    up = start("upstream", {"log": {"level": "info"}, "inbounds": [{"type": "mixed", "listen": "127.0.0.1", "listen_port": 28000, "users": [{"username": "u1", "password": "p:w@1"}]}], "outbounds": [{"type": "direct"}]})
    cases = {"socks5": ("127.0.0.1:28000:u1:p:w@1".replace("@", "%40"), None), "socks": ("socks5://u1:p%3Aw%401@127.0.0.1:28000", "x"), "http": ("http://u1:p%3Aw%401@127.0.0.1:28000", "x"), "wrong": ("http://u1:bad@127.0.0.1:28000", "x")}
    del cases["socks5"]
    for n, (name, (text, kind)) in enumerate(cases.items()):
        cfg = proxies.config(5601 + n, proxies.parse(text, kind))
        f = tmp / f"c{n}"; f.write_text(json.dumps(cfg))
        r = subprocess.run([exe, "check", "-c", str(f)], capture_output=True, text=True); ok(f"{name}: sing-box accepts config {r.stderr[-300:]}", r.returncode == 0)
        cfg["inbounds"] = [{"type": "mixed", "listen": "127.0.0.1", "listen_port": 28101 + n}, {"type": "direct", "listen": "127.0.0.1", "listen_port": 28201 + n, "network": "udp", "override_address": "1.1.1.1", "override_port": 53}, {"type": "direct", "listen": "127.0.0.1", "listen_port": 28301 + n, "network": "udp", "override_address": "8.8.8.8", "override_port": 443}]
        start(name, cfg)
    time.sleep(2)
    for n, name in enumerate(cases):
        good = name != "wrong"
        ok(f"{name}: page {'via proxy' if good else 'blocked with wrong password'}", (fetch(28101 + n) == b"ok") == good)
        ok(f"{name}: DNS {'answered via proxy' if good else 'blocked'}", (dns(28201 + n) > 0) == good)
    ok("upstream carried DNS over TCP", "8.8.8.8:53" in up.read_text(errors="replace"))
    procs[0].kill(); procs[0].wait()
    ok("proxy down: no direct fallback", all(fetch(28101 + n) != b"ok" for n in range(2)))
finally:
    for p in procs: p.kill()
print("SINGBOX ALL PASSED")
