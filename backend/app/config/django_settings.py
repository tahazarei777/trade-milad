
import os
import sys
from pathlib import Path

from dotenv import load_dotenv


# Base project directory
BASE_DIR = Path(__file__).resolve().parents[2]

# Load environment variables before reading them
load_dotenv(BASE_DIR / ".env")

# Database location
if getattr(sys, "frozen", False):
    # Production: next to Trade.exe
    DATA_DIR = Path(sys.executable).resolve().parent
else:
    # Development: project backend directory
    DATA_DIR = Path(
        os.getenv("TRADE_DATA_DIR", str(BASE_DIR))
    ).resolve()

DATA_DIR.mkdir(parents=True, exist_ok=True)

# Django settings
SECRET_KEY = os.getenv(
    "DJANGO_SECRET_KEY",
    "local-development-only-change-this",
)

DEBUG = os.getenv(
    "DJANGO_DEBUG",
    "true",
).lower() in {"1", "true", "yes", "on"}

ALLOWED_HOSTS = [
    host.strip()
    for host in os.getenv(
        "DJANGO_ALLOWED_HOSTS",
        "127.0.0.1,localhost",
    ).split(",")
    if host.strip()
]

INSTALLED_APPS = [
    "app.infrastructure.persistence.django_app.apps.PersistenceConfig",
]

MIDDLEWARE = []

# SQLite only
DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.sqlite3",
        "NAME": DATA_DIR / "trade.sqlite3",
    }
}

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

USE_TZ = True
TIME_ZONE = "UTC"

LANGUAGE_CODE = "en-us"

APPEND_SLASH = True
