"""Create unique local secrets once. Never overwrite an existing installation."""

import secrets
from pathlib import Path

from cryptography.fernet import Fernet

env = Path(__file__).resolve().parent.parent / ".env"
if not env.exists():
    if (env.parent / "backend/db.sqlite3").exists():
        raise SystemExit("Existing database found. Restore the original .env before startup.")
    with env.open("x", encoding="utf-8") as file:
        file.write(f"SECRET_KEY={secrets.token_urlsafe(64)}\n")
        file.write(f"SSH_ENCRYPTION_KEY={Fernet.generate_key().decode()}\n")
        file.write("LOCAL_MODE=true\n")
    env.chmod(0o600)
