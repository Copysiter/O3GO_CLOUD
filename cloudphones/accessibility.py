"""Turn an app's accessibility service on or off. Phones have root, so the panel writes the
secure settings directly instead of the user walking through Android's Settings screens."""
import re
import shlex

import device
from proxies import UserError

QUERY = "cmd package query-services --components -a android.accessibilityservice.AccessibilityService"
COMP = re.compile(r"[A-Za-z0-9_.]+/[A-Za-z0-9_.$]+")


def _installed(name):
    """Components of every installed accessibility service, e.g. com.app/.MyService."""
    out = device.adb(name, "shell", QUERY).decode("utf-8", "replace")
    comps = []
    for line in out.splitlines():
        line = line.strip()
        if COMP.fullmatch(line) and line not in comps:
            comps.append(line)
    return comps


def _enabled(name):
    raw = device.adb(name, "shell", "settings get secure enabled_accessibility_services").decode("utf-8", "replace").strip()
    return [] if raw in ("", "null") else [c for c in raw.split(":") if c]


def services(name):
    """Installed accessibility services and whether each is on."""
    enabled = set(_enabled(name))
    return [{"component": c, "package": c.split("/")[0], "on": c in enabled} for c in _installed(name)]


def _write(name, enabled):
    enabled = list(dict.fromkeys(enabled))
    value = ":".join(enabled)
    device.as_root(name, "settings put secure enabled_accessibility_services %s && settings put secure accessibility_enabled %d"
                   % (shlex.quote(value) if value else "''", 1 if value else 0))


def set_service(name, component, package, on):
    """Enable or disable one accessibility service, named by component or by package."""
    if not component:
        if not package:
            raise UserError("Не указано приложение")
        found = [c for c in _installed(name) if c.split("/")[0] == package]
        if not found:
            raise UserError(f"У приложения {package} нет службы спец. возможностей")
        if len(found) != 1:
            raise UserError("Выберите конкретную службу в настройках телефона")
        component = found[0]
    if not COMP.fullmatch(component or "") or component not in _installed(name):
        raise UserError("Неверная служба")
    enabled = _enabled(name)
    if on and component not in enabled:
        enabled.append(component)
    elif not on:
        enabled = [c for c in enabled if c != component]
    _write(name, enabled)
    return {"component": component, "on": on}
