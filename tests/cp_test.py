import http.client, json, pathlib, struct, sys, tempfile, threading, time, zlib
sys.stdout.reconfigure(encoding="utf-8")
sys.path.insert(0, sys.argv[1])
import panel, proxies, gapps, magisk, sqlite3; roots = {}
images, goog, real_image = set(), {}, gapps.image
gapps.platform.machine = lambda: 'aarch64'
gapps.download = lambda u, d, t: pathlib.Path(t).write_bytes(APK if 'agisk' in u else ZIP)
from auth_support import provision
sandbox = tempfile.TemporaryDirectory()
scratch = pathlib.Path(sandbox.name)
cookie = provision(panel.accounts, scratch)
panel.device.STATE = scratch / "state"
panel.api.FILE = scratch / "api.db"
panel.archives.store.path = scratch / "archives"
panel.library.DIR = scratch / "library"
panel.templates.FILE = scratch / "templates.json"
panel.pool.FILE = scratch / "pool.json"
panel.checks.DIR = scratch / "reports"
proxies.DIR = scratch / "proxy"
proxies.DIR.mkdir()
rules, dead = set(), set()

panel.DATA = panel.device.DATA = scratch / "data"
panel.DATA.mkdir()
box, calls, vers = {}, [], {}

def png(w=720, h=1520):
    raw = b"".join(b"\0" + bytes((30, 90 + y * 100 // h, 160)) * w for y in range(h))
    c = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
    return b"\x89PNG\r\n\x1a\n" + c(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + c(b"IDAT", zlib.compress(raw)) + c(b"IEND", b"")
PNG = png()

def fake(a, timeout=60, input=None):
    calls.append(a)
    if a[:2] == ["docker", "ps"]:
        return "".join(f"{n}\t{s}\t{p}\t{vers[n]}\t{goog[n]}\t{roots[n]}\n" for n, (s, p) in box.items()).encode()
    if a[:2] == ["docker", "create"]:
        port = next(x for x in a if x.startswith("cloudphone.port=")).split("=")[1]
        goog[a[a.index("--name") + 1]] = next(x for x in a if x.startswith("cloudphone.google=")).split("=")[1]
        roots[a[a.index("--name") + 1]] = next(x for x in a if x.startswith("cloudphone.root=")).split("=")[1]
        vers[a[a.index("--name") + 1]] = next(x for x in a if x.startswith("cloudphone.android=")).split("=")[1]
        box[a[a.index("--name") + 1]] = ("created", port)
    elif a[:2] == ["docker", "exec"]:
        return b"1" if a[-1] == "sys.boot_completed" else b""
    elif a[:2] == ["docker", "rm"]: del box[a[-1]]
    elif a[:2] == ["docker", "images"]: return b"id" if a[-1] in images else b""
    elif a[:2] == ["docker", "build"]:
        c = pathlib.Path(a[-1]); built.append(((c / "Dockerfile").read_text(), sorted(str(x.relative_to(c)).replace("\\", "/") for x in c.rglob("*") if x.is_file()))); images.add(a[3])
    elif a[:3] == ["ip", "rule", "show"]: return b"x" if a[4] in rules else b""
    elif a[:3] == ["ip", "rule", "add"]: rules.add(a[4])
    elif a[:3] == ["ip", "rule", "del"]: rules.remove(a[4])
    elif a[0] == "curl":
        if dead: raise proxies.UserError("timeout")
        return b"203.0.113.7"
    elif a[0] == "docker": box[a[2]] = ("running" if a[1] == "start" else "exited", box[a[2]][1])
    elif "screencap" in a: return PNG
    return b""
panel.run = panel.device.run = panel.conditions.run = proxies.run = gapps.run = magisk.run = fake
import io, zipfile
built = []; bio = io.BytesIO()
with zipfile.ZipFile(bio, "w") as z:
    for n in ("META-INF/x", "toybox", "system/addon.d/a", "system/product/priv-app/GmsCore/GmsCore.apk", "system/system_ext/priv-app/SetupWizard/S.apk"): z.writestr(n, "x")
ZIP = bio.getvalue(); bio = io.BytesIO()
with zipfile.ZipFile(bio, "w") as z:
    for n in ("AndroidManifest.xml", "lib/arm64-v8a/libmagisk.so", "lib/arm64-v8a/libinit-ld.so", "lib/x86_64/libmagisk.so", "assets/util_functions.sh", "assets/dexopt/x.sh", "assets/main.jar"): z.writestr(n, "x")
APK = bio.getvalue()
srv = panel.ThreadingHTTPServer(("127.0.0.1", 0), panel.Handler)
panel.PORT = srv.server_port
threading.Thread(target=srv.serve_forever, daemon=True).start()

def req(m, p, body=None, **h):
    c = http.client.HTTPConnection("127.0.0.1", panel.PORT, timeout=10)
    head = {"X-Panel": "1", "Cookie": cookie}; head.update({k.replace("_", "-"): v for k, v in h.items()})
    c.request(m, p, body if isinstance(body, (bytes, type(None))) else json.dumps(body), head)
    r = c.getresponse(); return r.status, r.read()

def ok(label, cond):
    print("PASS" if cond else "FAIL", label); assert cond, label
P = "/api/phones"
ok("anonymous denied", req("GET", P, Cookie="")[0] == 401)
ok("index", req("GET", "/")[0] == 200)
status, flag = req("GET", "/flags/4x3/mx.svg?v=1", Cookie="")
ok("SVG flag", status == 200 and b"<svg" in flag and b"flag-icons-mx" in flag)
ok("only country flags exposed", all(req("GET", "/flags/" + name)[0] == 404 for name in
                                     ("4x3/zz.svg", "1x1/us.svg", "../index.html", "4x3/../../country.json")))
ok("foreign Host blocked", req("GET", P, Host="evil.test")[0] == 403)
ok("POST without header blocked", req("POST", P, {"name": "x"}, X_Panel="0")[0] == 403 and not box)
for bad in ("../x", "A", "", "-a", "a;b", "a" * 25): ok(f"bad name {bad!r}", req("POST", P, {"name": bad})[0] == 400)
ok("create", req("POST", P, {"name": "test-1"})[0] == 200 and req("POST", P, {"name": "test-2"})[0] == 200)
ok("queued before boot", all(state == "created" for state, port in box.values()))
ok("serial boot", panel.start_next() and box["cp-test-1"][0] == "running" and box["cp-test-2"][0] == "created")
ok("second boot and empty queue", panel.start_next() and not panel.start_next())
ok("stream access", json.loads(req("GET", "/api/stream-access?port=5601")[1])["name"] == "test-1")
ok("stream access requires sign-in", req("GET", "/api/stream-access?port=5601", Cookie="")[0] == 401)
ok("duplicate refused", req("POST", P, {"name": "test-1"})[0] == 400)
ok("ports differ", {p for _, p in box.values()} == {"5601", "5602"})
ok("ADB only on loopback", all(c[c.index("-p") + 1].startswith("127.0.0.1:") for c in calls if c[:2] == ["docker", "create"]))
ok("30 Hz display", all("androidboot.redroid_fps=30" in c for c in calls if c[:2] == ["docker", "create"]))
ok("host metrics", json.loads(req("GET", "/api/metrics")[1])["diskTotal"] > 0)
ok("fallback from invalid raw capture", req("GET", P + "/test-1/screen?format=thumb")[1] == PNG)
if panel.runtime.Image:
    for pad in (0, 4):
        raw = struct.pack("<3I", 400, 800, 1) + bytes(pad) + bytes((20, 40, 60, 255)) * 400 * 800
        for thumb, size in ((False, (400, 800)), (True, (320, 640))):
            frame = panel.runtime.Image.open(io.BytesIO(panel.runtime.jpeg(raw, thumb)))
            ok(f"JPEG {pad} {size}", frame.size == size and frame.format == "JPEG")
ok("connect", req("POST", P + "/test-1", {"action": "connect"})[0] == 200 and calls[-1][-1] == "get-state")
ok("all apps", req("POST", P + "/test-1", {"action": "apps"})[0] == 200 and calls[-1][-5:] == ["shell", "am", "start", "-a", "android.intent.action.ALL_APPS"])
ok("Android display", all((d["screen"]["width"], d["screen"]["height"]) == (720,1520) for d in json.loads(req("GET", P)[1])))
ok("screen", req("GET", P + "/test-1/screen")[1] == PNG)
ok("tap", req("POST", P + "/test-1", {"action": "tap", "x": 5, "y": 6})[0] == 200 and calls[-1][-3:] == ["tap", "5", "6"])
ok("tap injection", req("POST", P + "/test-1", {"action": "tap", "x": "1;reboot", "y": 6})[0] == 400)
req("POST", P + "/test-1", {"action": "text", "text": "a b;reboot"}); ok("text quoted", calls[-1][-1] == "'a%sb;reboot'")
req("POST", P + "/test-1", {"action": "url", "url": "https://a.b/?x=1&y=$(id)"}); ok("url quoted", calls[-1][-1] == "'https://a.b/?x=1&y=$(id)'")
ok("bad url", req("POST", P + "/test-1", {"action": "url", "url": "file:///x"})[0] == 400)
ok("invalid apk", req("POST", P + "/test-1/apk", b"PK123")[0] == 400)
ok("apk", req("POST", P + "/test-1/apk", APK)[0] == 200 and "install" in calls[-1] and not pathlib.Path(calls[-1][-1]).exists())
ok("bad json", req("POST", P, b"[1")[0] == 400 and req("POST", P, b"[]")[0] == 400)
ok("unknown phone", req("POST", P + "/nope", {"action": "delete"})[0] == 400)
f = panel.DATA / "test-1" / "f"; f.write_text("x")
ok("reset wipes only its data", req("POST", P + "/test-1", {"action": "reset"})[0] == 200 and not f.exists() and (panel.DATA / "test-2").exists())
T1 = P + "/test-1"
def state(n): return next(x for x in json.loads(req("GET", P)[1]) if x["name"] == n)
s_, b_ = req("POST", T1, {"action": "proxy", "type": "socks5", "proxy": "1.2.3.4:1080:user:secret:x"})
ok("set proxy returns IP", s_ == 200 and json.loads(b_)["ip"] == "203.0.113.7")
ok("proxy shown without password", state("test-1")["proxy"] == "SOCKS5 1.2.3.4:1080" and b"secret" not in req("GET", P)[1])
status, summary = req("GET", T1 + "/proxy?summary")
ok("connection summary excludes credentials", status == 200 and b"secret" not in summary and b"user" not in summary and json.loads(summary)["connection"]["auth"])
status, probe = req("POST", "/api/pool", {"probe": "192.0.2.3:8000:another:secret", "type": "http"})
ok("probe returns IP without secrets", status == 200 and json.loads(probe)["seen"]["ip"] == "203.0.113.7" and b"secret" not in probe)
ok("probe leaves phone and pool alone", state("test-1")["proxy"] == "SOCKS5 1.2.3.4:1080" and not panel.pool.load())
ok("password kept whole", json.loads((proxies.DIR / "5601.json").read_text())["outbounds"][0]["password"] == "secret:x")
ok("no secrets in commands", not any("secret" in str(x) for c in calls for x in c))
ok("other phone untouched", state("test-2")["proxy"] is None)
req("POST", T1, {"action": "reset"}); ok("reset keeps proxy and port", state("test-1")["proxy"] and state("test-1")["port"] == 5601)
calls.clear(); req("POST", P, {"name": "px", "type": "http", "proxy": "u:p@h.example:80"})
kinds = [c[:2] for c in calls]; ok("traffic blocked before phone starts", kinds.index(["ip", "rule"]) < kinds.index(["docker", "create"]))
ok("fixed phone IP", "10.77.0.12" in next(c for c in calls if c[:2] == ["docker", "create"]))
dead.add(1); n_, w_ = req("POST", P, {"name": "px2", "type": "http", "proxy": "h:80"}); ok("dead proxy: created with warning and block", n_ == 200 and "warning" in json.loads(w_) and "5604" in rules)
ok("dead proxy: check reports error", req("POST", P + "/px2", {"action": "check"})[0] == 400); dead.clear()
for bad in ("host", "h:0", "h:99999", "h:x", "ftp://h:1", "a b:80", "-x:80", "http://h:99999", "h:\u00b2"): ok(f"bad proxy {bad!r}", req("POST", T1, {"action": "proxy", "type": "socks5", "proxy": bad})[0] == 400)
ok("bad proxy keeps old one", state("test-1")["proxy"] == "SOCKS5 1.2.3.4:1080")
req("POST", T1, {"action": "proxy", "proxy": ""}); ok("remove proxy", state("test-1")["proxy"] is None and "5601" not in rules)
for n in ("px", "px2"): req("POST", P + "/" + n, {"action": "delete"})
ok("delete cleans proxy", not rules and not list(proxies.DIR.iterdir()))
calls.clear(); g_ = req("POST", P, {"name": "g1", "android": "14", "google": True})[0]
ok("google image built and used", g_ == 200 and any("cloudphones/google:14-aarch64-20250203_200051" in c for c in calls if c[:2] == ["docker", "create"]) and state("g1")["google"])
ok("only needed files in image", built[0][1] == ["Dockerfile", "system/product/priv-app/GmsCore/GmsCore.apk"] and built[0][0].startswith("FROM redroid/redroid:14.0.0_64only-latest"))
ok("build folder removed", not list(gapps.HERE.glob("build-*")))
req("POST", P, {"name": "g2", "android": "14", "google": True}); ok("image built once", len(built) == 1)
ok("google refused on 12", req("POST", P, {"name": "g3", "android": "12", "google": True})[0] == 400 and "cp-g3" not in box)
ok("code not ready", req("POST", P + "/g1", {"action": "code"})[0] == 400)
def gsf(n):
    d = panel.DATA / n / "data/com.google.android.gsf/databases"; d.mkdir(parents=True); q = sqlite3.connect(d / "gservices.db")
    q.execute("CREATE TABLE main(name TEXT, value TEXT)"); q.execute("INSERT INTO main VALUES('android_id','4012345678901234567')"); q.commit(); q.close()
gsf("g1"); ok("registration code", json.loads(req("POST", P + "/g1", {"action": "code"})[1])["code"] == "4012345678901234567")
ok("no code without google", req("POST", P + "/test-1", {"action": "code"})[0] == 400)
req("POST", P + "/g1", {"action": "reset"}); ok("reset keeps google", state("g1")["google"] and state("g1")["android"] == "14")
for n in ("g1", "g2"): req("POST", P + "/" + n, {"action": "delete"})
built.clear(); calls.clear()
runs = lambda: [c for c in calls if c[:2] == ["docker", "create"]]
ok("root image built and used", req("POST", P, {"name": "r1", "android": "13", "root": True})[0] == 200 and "cloudphones/magisk:13-31.1" in runs()[-1] and state("r1")["root"] and not state("r1")["google"])
M = "system/etc/init/magisk/"
ok("root image files", built[0][1] == sorted(["Dockerfile", "system/etc/init/bootanim.rc", "system/etc/init/bootanim.rc.gz", M + "init-ld", M + "magisk", M + "magisk.apk", M + "util_functions.sh"]) and built[0][0] == "FROM redroid/redroid:13.0.0_64only-latest\nCOPY sbin /sbin\nCOPY system /system\n")
ok("no wizard flag without google", "ro.setupwizard.mode=DISABLED" not in runs()[-1])
req("POST", P, {"name": "r2", "android": "14", "root": True, "google": True})
ok("root on top of google", "cloudphones/magisk:14-google-20250203_200051-31.1" in runs()[-1] and built[-1][0].startswith("FROM cloudphones/google:14-aarch64-20250203_200051\n") and "ro.setupwizard.mode=DISABLED" in runs()[-1])
n_ = len(built); req("POST", P + "/r2", {"action": "reset"}); ok("reset keeps root, no rebuild", state("r2")["root"] and state("r2")["google"] and len(built) == n_ and "cloudphones/magisk:14-google-20250203_200051-31.1" in runs()[-1])
for v, g in (("15", False), ("16", True), ("12", True)): ok(f"root refused on {v} google={g}", req("POST", P, {"name": "r3", "android": v, "root": True, "google": g})[0] == 400 and "cp-r3" not in box)
req("POST", P, {"name": "r4", "root": "yes"}); ok("root only by explicit true", not state("r4")["root"])
ok("root build folder removed", not list(magisk.HERE.glob("build-*")))
for n in ("r1", "r2", "r4"): req("POST", P + "/" + n, {"action": "delete"})
ok("default Android 12", state("test-1")["android"] == "12")
for bad in ("11", "17", "12;id", "", None): ok(f"bad version {bad!r}", req("POST", P, {"name": "v0", "android": bad})[0] == 400 and "cp-v0" not in box)
for v in ("13", "14", "15", "16"):
    calls.clear(); req("POST", P, {"name": "v" + v, "android": v}); ok(f"Android {v} image", any(f"redroid/redroid:{v}.0.0_64only-latest" in c for c in calls))
req("POST", P + "/v16", {"action": "reset"}); ok("reset keeps version", state("v16")["android"] == "16")
for v in ("13", "14", "15", "16"): req("POST", P + "/v" + v, {"action": "delete"})
ok("stop", req("POST", P + "/test-2", {"action": "stop"})[0] == 200 and req("GET", P + "/test-2/screen")[0] == 400)

events = req("GET", "/api/events")[1]
ok("event metadata", {"at", "ok", "name", "action", "level", "actor"} == set(json.loads(events)[0]) and all(e["actor"] == "admin" for e in json.loads(events)))
ok("journal levels", {e["level"] for e in json.loads(events)} == {"info", "warning", "error"})
ok("created with failed proxy is a warning", any(e["action"] == "create" and e["name"] == "px2" and e["level"] == "warning" for e in json.loads(events)))
ok("event privacy", all(s not in events for s in (b"secret", b"reboot", b"a.b/", b"4012345678901234567")))
ok("event success and error states", {e["ok"] for e in json.loads(events)} == {True, False})
ok("clear journal", req("POST", "/api/events", {"action":"clear"})[0] == 200 and json.loads(req("GET", "/api/events")[1]) == [])
if "--api-only" in sys.argv:
    srv.shutdown()
    print("API CHECKS PASSED")
    sys.exit(0)

try:
    from playwright.sync_api import sync_playwright
except ImportError:
    sys.exit("UI NOT TESTED: no playwright")
with sync_playwright() as pw:
    try: b = pw.chromium.launch()
    except Exception: b = pw.chromium.launch(channel="chrome")
    pg = b.new_page(viewport={"width": 1100, "height": 900}); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("dialog", lambda d: d.accept())
    pg.context.add_cookies([dict(name="cp_session", value=cookie.split("=", 1)[1],
                                  domain="127.0.0.1", path="/api", httpOnly=True, sameSite="Strict")])
    pg.goto(f"http://127.0.0.1:{panel.PORT}/")
    pg.set_default_timeout(6000)
    def role(r, name):
        return pg.get_by_role(r, name=name, exact=True).first
    def click(name):
        role("button", name).click()
    def card(name):
        return pg.locator(f'[data-phone="{name}"]')
    def menu(name, action):
        click("Действия · " + name)
        role("menuitem", action).click()
    def version(v):
        role("combobox", "Версия Android").click()
        role("option", "Android " + v).click()
    def new(name):
        click("Создать телефон")
        pg.fill("#device-name", name)
    def create(name):
        click("Создать")
        card(name).wait_for()
        while panel.start_next():
            pass
    new("ui-1")
    create("ui-1")
    click("Прокси · ui-1")
    role("combobox", "Подключение").click()
    role("option", "Ввести строку прокси…").click()
    pg.fill("#proxy-value", "5.6.7.8:1080:u:p")
    click("Сохранить")
    pg.get_by_text("IP телефона: 203.0.113.7").wait_for()
    card("ui-1").get_by_text("SOCKS5 5.6.7.8:1080").wait_for()
    ok("UI proxy set", state("ui-1")["proxy"] == "SOCKS5 5.6.7.8:1080")
    click("Прокси · ui-1")
    pg.screenshot(path=sys.argv[2].replace(".png", "2.png"))
    role("combobox", "Подключение").click()
    role("option", "Без прокси · IP сервера").click()
    click("Убрать прокси")
    card("ui-1").get_by_text("Без прокси").wait_for()
    ok("UI proxy removed", state("ui-1")["proxy"] is None)
    new("ui-2")
    pg.fill("#proxy-value", "5.6.7.8:1080")
    version("15")
    create("ui-2")
    pg.get_by_text("IP через прокси: 203.0.113.7", exact=False).wait_for()
    ok("UI create with proxy and version", "Android 15" in card("ui-2").inner_text() and state("ui-2")["proxy"])
    menu("ui-1", "Снимок")
    pg.wait_for_function("document.getElementById('screen')?.naturalWidth === 720")
    pg.locator("#screen").wait_for()
    bb = pg.locator("#screen").bounding_box()
    cx, cy = bb["x"] + bb["width"] / 2, bb["y"] + bb["height"] / 2
    pg.mouse.click(cx, cy)
    time.sleep(.4)
    t = [c for c in calls if "tap" in c][-1]
    ok(f"UI tap centre {t[-2:]}", abs(int(t[-2]) - 360) < 4 and abs(int(t[-1]) - 760) < 4)
    pg.mouse.move(cx, cy); pg.mouse.down(); pg.mouse.move(cx, cy - 150); pg.mouse.up(); time.sleep(.4)
    ok("UI swipe", any("swipe" in c for c in calls))
    pg.screenshot(path=sys.argv[2])
    click("Закрыть")
    new("ui-3")
    version("12")
    google, root = role("switch", "Сервисы Google"), role("switch", "Root (Magisk)")
    ok("UI Google requires Android 13+", google.is_disabled() and root.is_enabled())
    version("16")
    ok("UI root unavailable after 14", root.is_disabled() and google.is_enabled())
    version("13")
    google.click()
    create("ui-3")
    ok("UI Google phone", state("ui-3")["google"] and not state("ui-3")["root"])
    gsf("ui-3")
    menu("ui-3", "Код Google")
    click("Получить код")
    pg.get_by_text("4012345678901234567", exact=True).wait_for()
    pg.screenshot(path=sys.argv[2].replace(".png", "3.png"))
    click("Закрыть")
    new("ui-4")
    google.click(); root.click()
    pg.locator("#rootNote").wait_for()
    pg.screenshot(path=sys.argv[2].replace(".png", "4.png"))
    create("ui-4")
    ok("UI root phone", state("ui-4")["root"] and state("ui-4")["google"] and state("ui-4")["android"] == "13")
    new("ui-5")
    ok("UI form reset", not root.is_checked() and not google.is_checked() and not pg.is_visible("#rootNote"))
    click("Отмена")
    menu("ui-1", "Сбросить")
    click("Отмена")
    marker = panel.DATA / "ui-1" / "sample"
    marker.write_text("test data")
    menu("ui-1", "Сбросить")
    click("Сбросить")
    pg.get_by_text("Телефон сброшен", exact=True).wait_for()
    ok("UI reset", not marker.exists() and state("ui-1")["android"] == "13")
    menu("ui-1", "Удалить")
    click("Удалить")
    card("ui-1").wait_for(state="detached")
    ok("UI delete", "cp-ui-1" not in box)
    click("Журнал")
    pg.get_by_text("Удаление телефона", exact=True).first.wait_for()
    click("Очистить")
    pg.locator("#clear").get_by_role("button", name="Очистить", exact=True).click()
    pg.get_by_text("Журнал пуст", exact=True).wait_for()
    ok("UI clear journal", json.loads(req("GET", "/api/events")[1]) == [])
    ok(f"no JS errors {errs}", not errs)
    b.close()
srv.shutdown()
print("ALL PASSED")
