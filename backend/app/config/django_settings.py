
import os
from pathlib import Path

from dotenv import load_dotenv


BASE_DIR = Path(__file__).resolve().parents[2]

load_dotenv(BASE_DIR / ".env")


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


# Django applications
INSTALLED_APPS = [
    "app.infrastructure.persistence.django_app.apps.PersistenceConfig",
]


# Django is used only as an ORM provider.
MIDDLEWARE = []


# PostgreSQL configuration
DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.postgresql",

        "NAME": os.getenv("POSTGRES_DB", "trade_db"),
        "USER": os.getenv("POSTGRES_USER", "trade"),
        "PASSWORD": os.getenv("POSTGRES_PASSWORD", ""),

        "HOST": os.getenv("POSTGRES_HOST", "127.0.0.1"),
        "PORT": os.getenv("POSTGRES_PORT", "5432"),

        # Disable persistent connections in our async application.
        "CONN_MAX_AGE": 0,

        "OPTIONS": {
            "connect_timeout": 5,
        },
    }
}


# Django configuration
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

USE_TZ = True
TIME_ZONE = "UTC"

LANGUAGE_CODE = "en-us"

APPEND_SLASH = True
