"""Keep the bundled player on the private port used by the HTTPS gateway."""
import http.client
import json
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path

SERVICE = "ws-scrcpy-web.service"


def configure(path, port):
    # Older builds saved a new port when Docker temporarily occupied 8000.
    # Only change that key. Never reset credentials or allowed frame origins.
    if path.exists():
        config = json.loads(path.read_text())
        if config.get("webPort") == port:
            return
    else:
        config = {"firstRunComplete": True, "frameAncestors": [
            "http://127.0.0.1:8200", "http://127.0.0.1:28200"]}
    config["webPort"] = port
    with tempfile.NamedTemporaryFile("w", dir=path.parent, delete=False) as out:
        json.dump(config, out)
    os.replace(out.name, path)


def healthy(port):
    # /healthz alone is answered by the access guard even if the player
    # assets are missing. Check the actual JS without creating a session.
    try:
        player = (Path(__file__).parent / "app/dist/public/phone.js").read_bytes()
        for path, expected in (("/healthz", b"ok"), ("/phone.js", player)):
            conn = http.client.HTTPConnection("127.0.0.1", port, timeout=2)
            try:
                conn.request("GET", path)
                response = conn.getresponse()
                if not expected or response.status != 200 or response.read(len(expected) + 1) != expected:
                    return False
            finally:
                conn.close()
        return True
    except (OSError, http.client.HTTPException):
        return False


def check(port):
    # An operator may have deliberately stopped the service. systemd already
    # handles crashes and failed starts. Only recover a live, stuck process.
    if subprocess.run(["systemctl", "is-active", "--quiet", SERVICE]).returncode or healthy(port):
        return
    time.sleep(3)
    if not healthy(port):
        print(f"Player on 127.0.0.1:{port} failed two HTTP checks, requesting restart", flush=True)
        subprocess.run(["systemctl", "--no-block", "try-restart", SERVICE], check=True)


if __name__ == "__main__":
    port = int(os.environ["WS_SCRCPY_WEB_PORT"])
    if not 1024 <= port <= 65535:
        sys.exit("Invalid WS_SCRCPY_WEB_PORT")
    action = sys.argv[1]
    if action == "configure":
        configure(Path(os.environ["DATA_ROOT"]) / "config.json", port)
    elif action == "wait":
        deadline = time.monotonic() + 20
        while not healthy(port):
            if time.monotonic() >= deadline:
                sys.exit(f"Player is not ready on 127.0.0.1:{port}")
            time.sleep(1)
    elif action == "check":
        check(port)
    else:
        sys.exit("Expected configure, wait or check")
