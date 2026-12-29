import platform

from proxies import UserError

# Official x86 images cannot run ARM apps such as Instagram.  This pinned image
# includes Google's libndk translator and was the working x86 base in the MVP.
X86_IMAGE = "erstt/redroid@sha256:26884891bc012a9e26e803b187a1f01c4d4ef3ddfef68afbbb3a508683b5dfa0"
VERSIONS = {"aarch64": ("12", "13", "14", "15", "16"), "x86_64": ("13",)}


def is_x86():
    return platform.machine() == "x86_64"


def versions():
    # Windows reports AMD64; the panel itself only runs on Linux.
    return VERSIONS.get(platform.machine(), ())


def base(android):
    if android not in versions():
        raise UserError("На этом сервере доступны версии Android: " + (", ".join(versions()) or "нет, процессор не поддерживается"))
    return X86_IMAGE if is_x86() else f"redroid/redroid:{android}.0.0_64only-latest"
