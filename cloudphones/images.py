import platform

from proxies import UserError

VERSIONS = {"aarch64": ("12", "13", "14", "15", "16"), "x86_64": ("13",)}


def is_x86():
    return platform.machine() == "x86_64"


def versions():
    # Windows reports AMD64; the panel itself only runs on Linux.
    return VERSIONS.get(platform.machine(), ())


def base(android):
    if android not in versions():
        raise UserError("На этом сервере доступны версии Android: " + (", ".join(versions()) or "нет, процессор не поддерживается"))
    return f"redroid/redroid:{android}.0.0_64only-latest"
