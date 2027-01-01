"""Virtual Wi-Fi for the experimental ``wifi1-radio`` phone.

This is the first panel-side incarnation of the setup that was built by hand
on the dev stand: two mac80211_hwsim radios inside the container netns,
hostapd on wlan1, a DHCP server and NAT in the container, and the netd-table
hairpin workaround for wlan0.

The identity is persisted in ``state/<phone>/wifi.json``.  An existing phone
keeps its SSID/BSSID/MAC/channel/subnet after a boot; a new phone gets a
deterministic identity from its name.  Only a phone whose meta has
``wifi: true`` is touched.
"""
import hashlib
import json
import platform
import re
import shutil
import shlex
import subprocess
import tempfile
import threading
import time
from pathlib import Path

import device
from proxies import UserError, run


HERE = Path(__file__).resolve().parent
ASSETS = HERE / "wifi_assets"
build_lock = threading.Lock()
# Bump when the Dockerfile build recipe changes without an asset change.
IMAGE_RECIPE = "wifi-builder-apex-rssi-v1"


def versions():
    """Android versions for which the harvested Wi-Fi vendor stack is known."""
    return ("13",)


def _assets_stamp():
    h = hashlib.sha256()
    for path in sorted(ASSETS.rglob("*")):
        if path.is_file() and not path.name.startswith("._") and path.name != ".DS_Store":
            h.update(str(path.relative_to(ASSETS)).encode("utf-8"))
            h.update(path.read_bytes())
    return h.hexdigest()


def image(android, google, root):
    """Build (once) and return a derived Wi-Fi image for the requested phone."""
    if android not in versions():
        raise UserError("Wi-Fi-образ доступен для Android: " + ", ".join(versions()))
    import gapps
    import images
    import magisk
    # Resolve the normal Google/Magisk base first; the Wi-Fi layer goes on top.
    if root:
        base = magisk.image(android, google)
    elif google:
        base = gapps.image(android)
    else:
        base = images.base(android)
    stamp = hashlib.sha256((base + "|" + _assets_stamp() + "|" + IMAGE_RECIPE).encode("utf-8")).hexdigest()[:12]
    tag = "cloudphones/wifi:%s-%s-%s" % (android, platform.machine(), stamp)
    with build_lock:
        if run(["docker", "images", "-q", tag]).strip():
            return tag
        work = Path(tempfile.mkdtemp(prefix="wifi-build-"))
        try:
            ctx = work / "context"
            # macOS tar can create AppleDouble "._*" files on extraction; they
            # are metadata, not Android files, and must never enter the image.
            shutil.copytree(ASSETS / "vendor", ctx / "vendor",
                            ignore=shutil.ignore_patterns("._*", ".DS_Store"))
            shutil.copytree(ASSETS / "sim", ctx / "sim",
                            ignore=shutil.ignore_patterns("._*", ".DS_Store"))
            for name in ("vendor_hals.xml", "wpa_supplicant.rc", "wifi-iface-rro.apk",
                         "mac80211_create_radios", "cloudphones-wan0.sh", "cloudphones-wan0.rc"):
                shutil.copy2(ASSETS / name, ctx / name)
            (ctx / "Dockerfile").write_text(
                "FROM %s\n"
                "COPY vendor /vendor\n"
                "COPY vendor_hals.xml /vendor/etc/wifi/vendor_hals/redroid.xml\n"
                "COPY wpa_supplicant.rc /vendor/etc/init/wpa_supplicant.android.rc\n"
                "COPY wifi-iface-rro.apk /system/product/overlay/CloudphonesWifiIfaceRRO.apk\n"
                "COPY mac80211_create_radios /vendor/bin/mac80211_create_radios\n"
                "COPY cloudphones-wan0.sh /system/etc/cloudphones-wan0.sh\n"
                "COPY cloudphones-wan0.rc /system/etc/init/cloudphones-wan0.rc\n"
                "COPY sim/framework.jar /system/framework/framework.jar\n"
                "COPY sim/framework-wifi.jar /system/apex/com.android.wifi/javalib/framework-wifi.jar\n"
                "COPY sim/framework-wifi.jar /apex/com.android.wifi/javalib/framework-wifi.jar\n"
                "COPY sim/zz_redro_profile.rc /system/etc/init/zz_redro_profile.rc\n"
                "COPY sim/zz_redro_telephony.rc /system/etc/init/zz_redro_telephony.rc\n"
                "COPY sim/android.hardware.telephony.gsm.xml "
                "/vendor/etc/permissions/android.hardware.telephony.gsm.xml\n" % base,
                encoding="utf-8")
            run(["docker", "build", "-t", tag, str(ctx)], timeout=1800)
        finally:
            shutil.rmtree(work, ignore_errors=True)
    return tag


def _identity_path(name):
    return device.folder(name) / "wifi.json"


# A phone's router should not always be a TP-Link.  Pick a vendor family
# deterministically from the name hash, with a matching real router OUI.
WIFI_VENDORS = (
    ("tp-link", "TP-Link_%s", "50:c7:bf", "9c:e0:63"),
    ("netgear", "NETGEAR%s", "a0:40:a0", "a4:2b:8c"),
    ("asus", "ASUS_%s", "2c:4d:54", "04:d4:c4"),
    ("keenetic", "Keenetic-%s", "50:ff:20", "cc:2d:e0"),
    ("d-link", "D-Link_%s", "c8:d3:a3", "fc:ec:da"),
    ("xiaomi", "Xiaomi_%s", "64:cc:2e", "8c:be:be"),
)

WIFI_FREQUENCY = {1: 2412, 6: 2437, 11: 2462}

# The same small carrier table used by the redro network-profile layer.
# The country comes from the phone's proxy exit (or TG fallback).
SIM_CARRIERS = {
    "tg": (("61501", "Togo Cell"), ("61503", "Moov Togo")),
    "mx": (("334020", "Telcel"), ("334030", "Movistar"), ("334050", "AT&T")),
    "in": (("40410", "airtel"), ("40492", "airtel"), ("40445", "airtel"),
           ("405872", "Jio"), ("405874", "Jio"), ("405861", "Jio"),
           ("40411", "Vi India"), ("40420", "Vi India"), ("40486", "Vi India")),
    "us": (("310260", "T-Mobile"), ("310410", "AT&T"), ("311480", "Verizon")),
}


def identity(name):
    """Return the saved Wi-Fi identity; create a deterministic one if absent."""
    path = _identity_path(name)
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(data, dict) and data.get("ssid"):
            if not data.get("wpa_passphrase"):
                data["wpa_passphrase"] = _wpa2_passphrase(name)
                path.write_text(json.dumps(data, ensure_ascii=False, indent=2),
                                encoding="utf-8")
            return data
    except (OSError, ValueError):
        pass
    h = hashlib.sha256(name.encode("utf-8")).hexdigest()
    vendor, pattern, router_oui, client_oui = WIFI_VENDORS[int(h[14:16], 16) % len(WIFI_VENDORS)]
    suffix = h[-4:].upper()
    data = {
        "vendor": vendor,
        "ssid": pattern % suffix,
        "bssid": router_oui + ":" + ":".join((h[0:2], h[2:4], h[4:6])),
        "mac": client_oui + ":" + ":".join((h[6:8], h[8:10], h[10:12])),
        "channel": (1, 6, 11)[int(h[12:14], 16) % 3],
        "subnet": int(h, 16) % 254 + 1,       # wifi1-radio -> 192.168.94.0/24
        "host": 1,
        "client": 82,
        "dns": ["8.8.8.8", "1.1.1.1"],
        "hostapd_conf": "/etc/cloudphones-wifi-lab/%s.hostapd.conf" % name,
        "dnsmasq_conf": "/etc/cloudphones-wifi-lab/%s.dnsmasq.conf" % name,
        "wpa_passphrase": _wpa2_passphrase(name),
    }
    device.folder(name)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    return data


def _wpa2_passphrase(name):
    """Stable per-phone 16-character WPA2-PSK passphrase; never printed."""
    return hashlib.sha256(("cloudphones-wifi-wpa2:" + name).encode("utf-8")).hexdigest()[:16]


def _ensure_radio_fields(name, data):
    """Complete old state files with deterministic per-phone radio fields."""
    h = hashlib.sha256(name.encode("utf-8")).hexdigest()
    changed = False
    for key, value in (
            ("frequency", WIFI_FREQUENCY.get(int(data.get("channel", 6)), 2437)),
            ("rssi", -45 - int(h[16:18], 16) % 25),
            ("link_speed", 130),
            ("wifi_standard", 4)):
        if key not in data:
            data[key] = value
            changed = True
    if changed:
        _identity_path(name).write_text(json.dumps(data, ensure_ascii=False, indent=2),
                                        encoding="utf-8")
    return data


def _sim_profile(name, port, by_proxy):
    h = hashlib.sha256(name.encode("utf-8")).hexdigest()
    country = "tg"
    if by_proxy:
        try:
            import proxies
            place = proxies.geo(port)
            if place and place.get("country"):
                country = str(place["country"]).lower()
        except Exception:
            pass
    carriers = SIM_CARRIERS.get(country) or SIM_CARRIERS["tg"]
    if country not in SIM_CARRIERS:
        country = "tg"
    numeric, operator = carriers[int(h[16:18], 16) % len(carriers)]
    return {"country": country, "numeric": numeric, "name": operator, "net_type": 13}


def boot_args(name, port, by_proxy=False):
    """Kernel boot properties that seed per-phone SIM and WifiInfo patches."""
    data = _ensure_radio_fields(name, identity(name))
    sim = _sim_profile(name, port, by_proxy)
    # Android boot args are whitespace-separated.  A non-breaking space keeps
    # operator names such as "Moov Togo" as one argument and renders the same.
    operator = sim["name"].replace(" ", "\u00a0")
    return [
        "androidboot.cloudphone_tel_country=%s" % sim["country"],
        "androidboot.cloudphone_tel_name=%s" % operator,
        "androidboot.cloudphone_tel_net_type=%d" % sim["net_type"],
        "androidboot.cloudphone_tel_numeric=%s" % sim["numeric"],
        "androidboot.cloudphone_wifi_ssid=%s" % data["ssid"],
        "androidboot.cloudphone_wifi_bssid=%s" % data["bssid"],
        "androidboot.cloudphone_wifi_mac=%s" % data["mac"],
        "androidboot.cloudphone_wifi_rssi=%d" % data["rssi"],
        "androidboot.cloudphone_wifi_freq=%d" % data["frequency"],
        "androidboot.cloudphone_wifi_speed=%d" % data["link_speed"],
        "androidboot.cloudphone_wifi_std=%d" % data["wifi_standard"],
    ]


def wanted(name):
    import meta
    return bool(meta.read(name).get("wifi"))


def _run(args, timeout=60):
    return subprocess.run(args, capture_output=True, text=True, timeout=timeout)


def _docker(*args, timeout=60):
    return _run(["docker", *args], timeout=timeout)


def _dsh(name, script, timeout=60):
    return _docker("exec", "cp-" + name, "/system/bin/sh", "-c", script, timeout=timeout)


def _ns(pid, *args, timeout=60):
    return _run(["nsenter", "-t", str(pid), "-n", *args], timeout=timeout)


def _pid(name):
    out = _docker("inspect", "-f", "{{.State.Pid}} {{.State.Running}}", "cp-" + name).stdout.split()
    if len(out) != 2 or out[1] != "true":
        return None
    return int(out[0])


def _booted(name):
    return _dsh(name, "getprop sys.boot_completed", 10).stdout.strip() == "1"


def _interfaces(name):
    out = _dsh(name, "ls /sys/class/net 2>/dev/null", 10).stdout.split()
    return {x for x in out if x.startswith("wlan")}


def _uplink(name):
    """Return the phone's internet-facing interface.

    New Wi-Fi images rename eth0 to wan0 in early-boot so Android/netd hides
    Ethernet; older images and images without the rename helper still use eth0.
    """
    out = _dsh(name, "ls /sys/class/net 2>/dev/null", 10).stdout.split()
    return "wan0" if "wan0" in out else "eth0"


def _prefix(data):
    return "%d.%d.%d" % (192, 168, int(data["subnet"]))


def _write_configs(name, data):
    """Write hostapd/dnsmasq configs for the persisted identity (idempotent)."""
    cfg_h = Path(data["hostapd_conf"])
    cfg_d = Path(data["dnsmasq_conf"])
    cfg_h.parent.mkdir(parents=True, exist_ok=True)
    cfg_d.parent.mkdir(parents=True, exist_ok=True)
    host = _prefix(data) + "." + str(data["host"])
    client = _prefix(data) + "." + str(data["client"])
    first = _prefix(data) + ".50"
    last = _prefix(data) + ".150"
    cfg_h.write_text(
        "interface=wlan1\n"
        "driver=nl80211\n"
        "ssid=%s\n"
        "hw_mode=g\n"
        "channel=%d\n"
        "ieee80211n=1\n"
        "wmm_enabled=1\n"
        "auth_algs=1\n"
        "wpa=2\n"
        "wpa_passphrase=%s\n"
        "wpa_key_mgmt=WPA-PSK\n"
        "rsn_pairwise=CCMP\n"
        % (data["ssid"], int(data["channel"]), data["wpa_passphrase"]),
        encoding="utf-8")
    cfg_d.write_text(
        "interface=wlan1\n"
        "bind-interfaces\n"
        "port=0\n"
        "dhcp-range=%s,%s,255.255.255.0,12h\n"
        "dhcp-option=3,%s\n"
        "dhcp-option=6,%s\n"
        "dhcp-host=%s,%s,12h\n"
        "dhcp-authoritative\n"
        "pid-file=/run/dnsmasq-%s.pid\n"
        "dhcp-leasefile=/run/dnsmasq-%s.leases\n"
        % (first, last, host, ",".join(data["dns"]), data["mac"], client,
           re.sub(r"[^a-z0-9-]", "", name), re.sub(r"[^a-z0-9-]", "", name)),
        encoding="utf-8")
    return str(cfg_h), str(cfg_d)


def _conf_paths(data):
    return Path(data["hostapd_conf"]), Path(data["dnsmasq_conf"])


def _hostapd_running(data):
    out = _run(["pgrep", "-af", "hostapd"], 10).stdout
    return any(str(_conf_paths(data)[0]) in line for line in out.splitlines())


def _dnsmasq_running(data):
    out = _run(["pgrep", "-af", "dnsmasq"], 10).stdout
    return any(str(_conf_paths(data)[1]) in line for line in out.splitlines())


def _ap_up(pid):
    out = _ns(pid, "/usr/sbin/iw", "dev", "wlan1", "info", timeout=10).stdout
    return "type AP" in out


def _kill_old(data):
    """Kill all hostapd/dnsmasq instances for this phone's configs (not only a pid file)."""
    cfg_h, cfg_d = _conf_paths(data)
    for pat in ("/usr/sbin/hostapd .*" + re.escape(str(cfg_h)),
                "/usr/sbin/dnsmasq .*" + re.escape(str(cfg_d))):
        _run(["pkill", "-TERM", "-f", pat], 10)
    time.sleep(0.4)
    for pat in ("/usr/sbin/hostapd .*" + re.escape(str(cfg_h)),
                "/usr/sbin/dnsmasq .*" + re.escape(str(cfg_d))):
        _run(["pkill", "-KILL", "-f", pat], 10)


def cleanup(name):
    """Stop host Wi-Fi daemons for a phone that is leaving Wi-Fi or being removed."""
    try:
        data = json.loads(_identity_path(name).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return False
    if not isinstance(data, dict) or not data.get("hostapd_conf") or not data.get("dnsmasq_conf"):
        return False
    _kill_old(data)
    return True


def _load_hwsim():
    """Load the hwsim module if an older host setup did not persist it."""
    if list(Path("/sys/class/ieee80211").glob("phy*")):
        return
    result = _run(["modprobe", "mac80211_hwsim"], 30)
    if result.returncode:
        raise RuntimeError("modprobe mac80211_hwsim: " + result.stderr.strip()[-200:])


def _setup(name, data, pid):
    _kill_old(data)
    _load_hwsim()
    _dsh(name, "cmd wifi set-wifi-enabled disabled", 20)
    _dsh(name, "for n in /sys/class/net/wlan*; do [ -e \"$n\" ] || continue; "
               "iw dev \"${n##*/}\" del 2>/dev/null; done", 30)
    created = _dsh(name, "h=/vendor/bin/mac80211_create_radios; "
                         "[ -x $h ] || h=/data/local/tmp/mac80211_create_radios; $h 2 4660", 30)
    if created.returncode:
        raise RuntimeError("mac80211_create_radios: " + created.stderr.strip()[-200:])
    time.sleep(1)
    names = sorted(_interfaces(name))
    if len(names) != 2:
        raise RuntimeError("expected two hwsim radios, got %r" % names)
    client, ap = names
    _dsh(name, "ip link set %s down; ip link set %s name cfwifi0; "
               "ip link set %s down; ip link set %s name cfwifi1" % (client, client, ap, ap), 30)
    _dsh(name, "ip link set cfwifi0 name wlan0; ip link set wlan0 address %s; "
               "ip link set cfwifi1 name wlan1; ip link set wlan1 address %s; "
               "iw dev wlan1 set type __ap; ip link set wlan0 up; ip link set wlan1 up"
               % (data["mac"], data["bssid"]), 30)
    prefix = _prefix(data)
    _ns(pid, "/usr/sbin/ip", "addr", "add", prefix + "." + str(data["host"]) + "/24", "dev", "wlan1")
    _ns(pid, "/usr/sbin/ip", "link", "set", "wlan1", "up")
    up = _uplink(name)
    _dsh(name, "echo 1 > /proc/sys/net/ipv4/ip_forward; "
               f"iptables -I FORWARD 1 -i wlan0 -o {up} -j ACCEPT; "
               f"iptables -I FORWARD 1 -i {up} -o wlan0 -m conntrack --ctstate RELATED,ESTABLISHED -j ACCEPT; "
               f"iptables -t nat -I POSTROUTING 1 -s {prefix}.0/24 -o {up} -j MASQUERADE", 30)
    cfg_h, cfg_d = _write_configs(name, data)
    _ns(pid, "/usr/sbin/hostapd", "-B", cfg_h, "-P", "/tmp/%s-ap.pid" % name, "-f", "/tmp/%s-ap.log" % name,
        timeout=30)
    time.sleep(1)
    _ns(pid, "/usr/sbin/dnsmasq", "--conf-file=" + cfg_d, timeout=30)
    time.sleep(1)
    _suggest(name, data)
    _dsh(name, "cmd wifi set-wifi-enabled enabled; sleep 2; cmd wifi start-scan; sleep 4", 40)


def _assert_route(name, pid):
    """Re-assert the Pasha netd-table hairpin fix (table = ifindex + 1000)."""
    idx = _dsh(name, "cat /sys/class/net/wlan0/ifindex 2>/dev/null", 10).stdout.strip()
    if not idx.isdigit():
        return
    table = str(int(idx) + 1000)
    up = _uplink(name)
    _ns(pid, "/usr/sbin/ip", "route", "add", "10.77.0.0/24", "dev", up, "scope", "link", "table", table)
    _ns(pid, "/usr/sbin/ip", "route", "replace", "default", "via", "10.77.0.1", "dev", up, "table", table)


def _ensure_nat(name, data):
    """Restore forwarding/NAT after kernel table modules were (re)loaded."""
    prefix = _prefix(data)
    up = _uplink(name)
    _dsh(name,
         f"iptables -C FORWARD -i wlan0 -o {up} -j ACCEPT 2>/dev/null || "
         f"iptables -I FORWARD 1 -i wlan0 -o {up} -j ACCEPT; "
         f"iptables -C FORWARD -i {up} -o wlan0 -m conntrack --ctstate RELATED,ESTABLISHED -j ACCEPT 2>/dev/null || "
         f"iptables -I FORWARD 1 -i {up} -o wlan0 -m conntrack --ctstate RELATED,ESTABLISHED -j ACCEPT; "
         f"iptables -t nat -C POSTROUTING -s {prefix}.0/24 -o {up} -j MASQUERADE 2>/dev/null || "
         f"iptables -t nat -I POSTROUTING 1 -s {prefix}.0/24 -o {up} -j MASQUERADE", 30)


def _suggest(name, data):
    _dsh(name, "cmd wifi add-suggestion %s wpa2 %s; "
               "cmd wifi network-suggestions-set-user-approved com.android.shell yes"
               % (shlex.quote(data["ssid"]), shlex.quote(data["wpa_passphrase"])), 20)


def ensure(name):
    """Maintain the virtual Wi-Fi of one phone. Safe to call from panel.maintain()."""
    if not wanted(name):
        return False
    data = identity(name)
    pid = _pid(name)
    if not pid or not _booted(name):
        return False
    names = _interfaces(name)
    if (not {"wlan0", "wlan1"} <= names or not _hostapd_running(data)
            or not _dnsmasq_running(data) or not _ap_up(pid)):
        _setup(name, data, pid)
        return True
    _assert_route(name, pid)
    _ensure_nat(name, data)
    st = _dsh(name, "cmd wifi status | head -4", 20).stdout
    if "Wifi is disabled" in st:
        _dsh(name, "cmd wifi set-wifi-enabled enabled", 20)
    elif "Wifi is not connected" in st:
        # A system restart can forget ephemeral suggestions while the AP and
        # wlan interfaces survive; without the suggestion Android never
        # connects again. Re-add it in that case.
        suggestions = _dsh(name, "cmd wifi list-suggestions", 20).stdout
        if data["ssid"] not in suggestions:
            _suggest(name, data)
        _dsh(name, "cmd wifi start-scan", 20)
    return False


def maintain_all():
    """Run the 5 s wifi guard without blocking the panel's main maintain pass."""
    for phone in device.phones():
        if phone["state"] != "running" or not wanted(phone["name"]):
            continue
        try:
            ensure(phone["name"])
        except Exception as e:   # one broken phone must not stop the loop
            print("wifi %s: %r" % (phone["name"], e), flush=True)
