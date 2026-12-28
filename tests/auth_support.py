"""Authenticated fixture for the local HTTP integration tests."""
import secrets
from pathlib import Path


def provision(accounts, root):
    accounts.DIR = Path(root) / "accounts"
    accounts.init()
    password = secrets.token_urlsafe(24)
    if not accounts.bootstrap(password):
        raise RuntimeError("The accounts test fixture needs a fresh temporary directory")
    return "cp_session=" + accounts.sign_in("admin", password)
