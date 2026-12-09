"""Memento API configuration.

All settings come from environment variables so the same image can run
locally and on UmbrelOS/Portainer without changes.
"""

from __future__ import annotations

import os


def _int(name: str, default: int) -> int:
    raw = os.getenv(name)
    if raw is None or raw.strip() == "":
        return default
    try:
        return int(raw)
    except ValueError:
        return default


def _float(name: str, default: float) -> float:
    raw = os.getenv(name)
    if raw is None or raw.strip() == "":
        return default
    try:
        return float(raw)
    except ValueError:
        return default


def _bool(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    return raw.strip().lower() not in ("0", "false", "no", "off", "")


def _list(name: str, default: tuple[str, ...]) -> tuple[str, ...]:
    raw = os.getenv(name)
    if raw is None:
        return default
    return tuple(item.strip().rstrip("/") for item in raw.split(",") if item.strip())


# Lifespan choices offered by the product. 1 and 2 minutes are deliberate
# testing windows; the rest are the real product durations.
DURATION_CHOICES: tuple[tuple[int, str], ...] = (
    (60, "1 минута"),
    (120, "2 минуты"),
    (3600, "1 час"),
    (10800, "3 часа"),
    (21600, "6 часов"),
    (43200, "12 часов"),
    (86400, "24 часа"),
)
ALLOWED_DURATIONS: frozenset[int] = frozenset(seconds for seconds, _ in DURATION_CHOICES)


class Settings:
    def __init__(self) -> None:
        self.database_path: str = os.getenv("DATABASE_PATH", "./data/memento.db")
        self.allowed_origins: tuple[str, ...] = _list(
            "ALLOWED_ORIGINS",
            (
                "http://127.0.0.1:4173",
                "http://localhost:4173",
                "http://127.0.0.1:4180",
                "http://localhost:4180",
            ),
        )
        self.public_base_url: str = os.getenv("PUBLIC_BASE_URL", "").rstrip("/")
        self.trust_proxy: bool = _bool("TRUST_PROXY", True)
        self.rate_create_per_hour: int = _int("RATE_CREATE_PER_HOUR", 12)
        self.rate_read_per_minute: int = _int("RATE_READ_PER_MINUTE", 180)
        self.completion_interval_seconds: float = _float("COMPLETION_INTERVAL_SECONDS", 15.0)
        self.max_message_length: int = _int("MAX_MESSAGE_LENGTH", 1200)
        self.max_recipient_length: int = _int("MAX_RECIPIENT_LENGTH", 80)
        self.max_request_bytes: int = _int("MAX_REQUEST_BYTES", 16 * 1024)
        self.admin_api_key: str = os.getenv("ADMIN_API_KEY", "")
        self.service_name: str = "memento-api"
        self.version: str = "1.0.0"


settings = Settings()
