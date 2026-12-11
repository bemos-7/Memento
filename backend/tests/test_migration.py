"""Old databases gain the new columns without losing their gifts."""

import sqlite3

from app import db
from app.config import settings

_OLD_SCHEMA = """
CREATE TABLE gifts (
    id               TEXT PRIMARY KEY,
    owner_hash       TEXT NOT NULL,
    recipient        TEXT NOT NULL,
    message          TEXT NOT NULL,
    message_hash     TEXT NOT NULL,
    duration_seconds INTEGER NOT NULL,
    created_at_ms    INTEGER NOT NULL,
    expires_at_ms    INTEGER NOT NULL,
    completed_at_ms  INTEGER,
    seed             INTEGER NOT NULL
);
"""


def test_old_database_gets_sender_and_color_defaults(tmp_path, monkeypatch):
    path = tmp_path / "old.db"
    conn = sqlite3.connect(path)
    try:
        conn.executescript(_OLD_SCHEMA)
        conn.execute(
            """
            INSERT INTO gifts (
                id, owner_hash, recipient, message, message_hash,
                duration_seconds, created_at_ms, expires_at_ms, seed
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                "oldgift123",
                "a" * 64,
                "Аня",
                "старое послание",
                "b" * 64,
                3600,
                1_700_000_000_000,
                1_700_003_600_000,
                7,
            ),
        )
        conn.commit()
    finally:
        conn.close()

    monkeypatch.setattr(settings, "database_path", str(path))
    monkeypatch.setattr(db, "_initialized", False)
    try:
        db.init_db()
    finally:
        monkeypatch.setattr(db, "_initialized", False)

    conn = sqlite3.connect(path)
    conn.row_factory = sqlite3.Row
    try:
        row = conn.execute("SELECT * FROM gifts WHERE id = 'oldgift123'").fetchone()
    finally:
        conn.close()

    assert row["sender"] == ""
    assert row["color"] == "red"
    assert row["message"] == "старое послание"
