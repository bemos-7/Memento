"""SQLite storage for Memento.

The database is intentionally tiny: one table of gifts, WAL mode, and a
trigger that makes the content of a sent gift impossible to rewrite.
"""

from __future__ import annotations

import os
import sqlite3
import threading
from contextlib import contextmanager

from .config import settings

_SCHEMA = """
CREATE TABLE IF NOT EXISTS gifts (
    id               TEXT PRIMARY KEY,
    owner_hash       TEXT NOT NULL,
    sender           TEXT NOT NULL DEFAULT '',
    recipient        TEXT NOT NULL,
    message          TEXT NOT NULL,
    message_hash     TEXT NOT NULL,
    duration_seconds INTEGER NOT NULL,
    color            TEXT NOT NULL DEFAULT 'red',
    created_at_ms    INTEGER NOT NULL,
    expires_at_ms    INTEGER NOT NULL,
    completed_at_ms  INTEGER,
    seed             INTEGER NOT NULL,
    CHECK (length(id) BETWEEN 8 AND 64),
    CHECK (length(owner_hash) = 64),
    CHECK (length(recipient) BETWEEN 1 AND 200),
    CHECK (length(message) BETWEEN 1 AND 4000),
    CHECK (duration_seconds > 0),
    CHECK (expires_at_ms > created_at_ms)
);

CREATE INDEX IF NOT EXISTS idx_gifts_owner
    ON gifts (owner_hash, created_at_ms DESC);

CREATE INDEX IF NOT EXISTS idx_gifts_expiry
    ON gifts (expires_at_ms)
    WHERE completed_at_ms IS NULL;

CREATE INDEX IF NOT EXISTS idx_gifts_completed
    ON gifts (owner_hash, completed_at_ms DESC)
    WHERE completed_at_ms IS NOT NULL;
"""

# A gift, once sent, is a record. Only the lifecycle timestamp may change.
_TRIGGER = """
DROP TRIGGER IF EXISTS gifts_content_immutable;

CREATE TRIGGER gifts_content_immutable
BEFORE UPDATE OF
    id, owner_hash, sender, recipient, message, message_hash,
    duration_seconds, color, created_at_ms, expires_at_ms, seed
ON gifts
BEGIN
    SELECT RAISE(ABORT, 'gift content is immutable');
END;
"""

_init_lock = threading.Lock()
_initialized = False


def _ensure_parent_dir(path: str) -> None:
    if path in (":memory:", ""):
        return
    parent = os.path.dirname(os.path.abspath(path))
    if parent:
        os.makedirs(parent, exist_ok=True)


def _migrate(conn: sqlite3.Connection) -> None:
    """Bring older databases up to the current schema without losing gifts."""
    columns = {row[1] for row in conn.execute("PRAGMA table_info(gifts)")}
    if "sender" not in columns:
        conn.execute("ALTER TABLE gifts ADD COLUMN sender TEXT NOT NULL DEFAULT ''")
    if "color" not in columns:
        conn.execute("ALTER TABLE gifts ADD COLUMN color TEXT NOT NULL DEFAULT 'red'")


def init_db() -> None:
    """Create the database file and schema once per process."""
    global _initialized
    if _initialized:
        return

    with _init_lock:
        if _initialized:
            return

        _ensure_parent_dir(settings.database_path)
        conn = sqlite3.connect(settings.database_path, timeout=15)
        try:
            conn.execute("PRAGMA journal_mode = WAL")
            conn.execute("PRAGMA synchronous = NORMAL")
            conn.execute("PRAGMA foreign_keys = ON")
            conn.executescript(_SCHEMA)
            _migrate(conn)
            conn.executescript(_TRIGGER)
            conn.commit()
        finally:
            conn.close()

        _initialized = True


@contextmanager
def connect():
    """Open a short-lived connection. SQLite handles concurrent readers well."""
    init_db()
    conn = sqlite3.connect(
        settings.database_path,
        timeout=15,
        isolation_level=None,  # autocommit; service code uses explicit statements
    )
    conn.row_factory = sqlite3.Row
    try:
        conn.execute("PRAGMA busy_timeout = 8000")
        yield conn
    finally:
        conn.close()
