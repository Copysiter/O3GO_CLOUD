"""Ubuntu host checks. Only the Redroid start queue waits for this service."""
import json
import os
import shutil
import socket
import subprocess
import sys
import time
from pathlib import Path

STATUS = Path("/run/cloudphones-host.status")
BINDER = Path("/dev/binderfs")
DEVICES = ("binder", "hwbinder", "vndbinder")
ICC = "com.docker.network.bridge.enable_icc"
SUBNET = "10.77.0.0/24"
TOOLS = {"adb": "adb", "modprobe": "kmod", "ip": "iproute2", "iptables": "iptables",
         "curl": "curl", "zstd": "zstd", "setfacl": "acl", "xz": "xz-utils", "tar": "tar",
         "tcpdump": "tcpdump"}


def binder_ready():
    return BINDER.is_mount() and all((BINDER / dev).is_char_device() for dev in DEVICES)


def problem(status):
    """Read a boot-local heartbeat without running privileged commands per phone."""
    try:
        message = status.read_text().strip()
        if time.time() - status.stat().st_mtime > 180:
            return "Нет ответа от службы проверки сервера"
    except OSError:
        return "Проверка сервера ещё не завершена"
    if message != "ok":
        return message or "Идёт проверка сервера"
    if not binder_ready():
        return "Недоступны устройства Binder"
    return None


def publish(message):
    tmp = STATUS.with_suffix(".tmp")
    tmp.write_text(message + "\n")
    tmp.replace(STATUS)


def run(*args, timeout=15):
    return subprocess.run(args, check=True, stdout=subprocess.PIPE, text=True, timeout=timeout).stdout


def install(packages):
    # Only known Ubuntu packages. Never replace an existing Docker installation,
    # upgrade the OS or interrupt dpkg mid-transaction with a process timeout.
    print("Installing missing host dependencies:", *packages, flush=True)
    run("apt-get", "-y", "--no-remove", "--no-upgrade", "--no-install-recommends",
        "-o", "DPkg::Lock::Timeout=45", "-o", "Acquire::Retries=2",
        "-o", "Acquire::http::Timeout=20", "-o", "Acquire::https::Timeout=20",
        "install", *packages, timeout=None)


def tools():
    missing = [package for binary, package in TOOLS.items() if not shutil.which(binary)]
    if missing:
        install(missing)
        if any(not shutil.which(binary) for binary in TOOLS):
            raise RuntimeError("Missing host tools after package installation")


def binder():
    if binder_ready():
        return
    # Some kernels have Binder built in. Others ship it in a versioned package.
    if not any(line.split()[-1:] == ["binder"] for line in Path("/proc/filesystems").read_text().splitlines()):
        if subprocess.run(["modinfo", "-F", "filename", "binder_linux"], capture_output=True).returncode:
            install(["linux-modules-extra-" + os.uname().release])
        run("modprobe", "binder_linux")  # /etc/modprobe.d/cloudphones.conf
    run("systemctl", "start", "dev-binderfs.mount", timeout=45)
    if not binder_ready():
        raise RuntimeError("Missing binderfs character devices: " + ", ".join(
            name for name in DEVICES if not (BINDER / name).is_char_device()))


def docker():
    # Docker is shared. Never restart it or replace an existing network.
    run("docker", "info", "--format", "{{.ServerVersion}}")
    networks = run("docker", "network", "ls", "--format", "{{.Name}}").splitlines()
    if "cloudphones" not in networks:
        run("docker", "network", "create", "--subnet", SUBNET, "-o", ICC + "=false", "cloudphones")
    net = json.loads(run("docker", "network", "inspect", "cloudphones"))[0]
    if (net["Driver"] != "bridge" or net["Options"].get(ICC) != "false"
            or not any(c.get("Subnet") == SUBNET for c in net["IPAM"]["Config"])):
        raise RuntimeError("Unexpected subnet or isolation settings on the cloudphones bridge")


def adb():
    # Let the persistent unit own a new daemon, not this short-lived checker.
    try:
        socket.create_connection(("127.0.0.1", 5037), timeout=2).close()
    except OSError:
        run("systemctl", "restart", "cloudphones-adb.service", timeout=25)
    if "List of devices attached" not in run("adb", "devices", timeout=8):
        raise RuntimeError("Invalid ADB response")


def recover():
    for check, message in (
        (tools, "Не удалось установить компоненты сервера"),
        (binder, "Недоступен Binder для ядра " + os.uname().release),
        (docker, "Недоступен Docker или сеть cloudphones"),
        (adb, "Нет ответа от ADB"),
    ):
        try:
            check()
        except (OSError, subprocess.SubprocessError, RuntimeError, ValueError, LookupError) as error:
            publish(message)
            print(f"{message}. {error}", file=sys.stderr)
            return 1
    if not STATUS.exists() or STATUS.read_text().strip() != "ok":
        print("Binder, Docker network and ADB are ready")
    publish("ok")
    return 0


if __name__ == "__main__":
    sys.exit(recover())
