"""Mock GPS coordinates derived from the phone proxy's exit location.

Uses Android's built-in test provider through container root (no Magisk needed).
The coordinates are marked as mock by Android; that flag itself is a known limit.
"""
import json
import time

import device
import proxies
from proxies import UserError

STATE = "geo.json"
PROVIDERS = ("gps", "network", "fused")


def _path(name):
    return device.folder(name) / STATE


def status(name):
    try:
        return json.loads(_path(name).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {"state": "не применялась"}


def _save(name, **data):
    path = _path(name)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    tmp.replace(path)


def ensure(name, port):
    """Set the proxy's coordinates on all three location providers, refreshed every 2 min."""
    place = proxies.geo(port)
    if not place:
        return False
    lat, lon = place["lat"], place["lon"]
    commands = [
        "set -e",
        "appops set --uid 0 android:mock_location allow",
        "cmd location set-location-enabled true",
    ]
    for provider in PROVIDERS:
        commands += [
            f"cmd location providers remove-test-provider {provider} >/dev/null 2>&1 || true",
            f"cmd location providers add-test-provider {provider}",
            f"cmd location providers set-test-provider-enabled {provider} true",
            f"cmd location providers set-test-provider-location {provider} "
            f"--location {lat},{lon} --accuracy 100",
        ]
    try:
        device.as_root(name, "; ".join(commands), timeout=90)
    except (UserError, OSError) as exc:
        _save(name, state="ошибка", error=str(exc)[:300], at=int(time.time()))
        raise
    _save(name, state="применена", lat=lat, lon=lon, country=place["country"],
          timezone=place["timezone"], at=int(time.time()))
    return True


def clear(name):
    """Remove the test providers when the per-proxy option is turned off."""
    if not _path(name).exists():
        return False
    script = "set -e; " + "; ".join(
        f"cmd location providers remove-test-provider {provider} >/dev/null 2>&1 || true"
        for provider in PROVIDERS
    ) + "; true"
    device.as_root(name, script, timeout=60)
    _path(name).unlink(missing_ok=True)
    return True
