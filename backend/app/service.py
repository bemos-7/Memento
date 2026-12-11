"""Gift lifecycle: creation, server-side countdown, completion, archive."""

from __future__ import annotations

import secrets
import sqlite3
import time
from datetime import datetime, timezone

from .config import DEFAULT_COLOR
from .db import connect
from .security import message_hash, owner_key_hash

GIFT_ID_RE = r"^[A-Za-z0-9_-]{8,64}$"


def now_ms() -> int:
    return int(time.time() * 1000)


def iso(ms: int | None) -> str | None:
    if ms is None:
        return None
    return (
        datetime.fromtimestamp(ms / 1000, tz=timezone.utc)
        .isoformat(timespec="milliseconds")
        .replace("+00:00", "Z")
    )


def _new_id(conn: sqlite3.Connection) -> str:
    for _ in range(8):
        candidate = secrets.token_urlsafe(9)
        row = conn.execute(
            "SELECT 1 FROM gifts WHERE id = ?", (candidate,)
        ).fetchone()
        if row is None:
            return candidate
    # Practically unreachable, but never hand out a colliding id.
    raise RuntimeError("could not generate a unique gift id")


def _stage(progress: float, completed: bool) -> str:
    if completed:
        return "completed"
    if progress < 0.33:
        return "fresh"
    if progress < 0.72:
        return "wilting"
    return "fading"


def gift_payload(row: sqlite3.Row, now: int) -> dict:
    created = int(row["created_at_ms"])
    expires = int(row["expires_at_ms"])
    duration = int(row["duration_seconds"])
    completed = row["completed_at_ms"] is not None

    elapsed_ms = max(0, min(now - created, duration * 1000))
    remaining_ms = 0 if completed else max(0, expires - now)
    progress = 1.0 if completed else min(1.0, max(0.0, elapsed_ms / (duration * 1000)))

    return {
        "id": row["id"],
        "recipient": row["recipient"],
        "sender": row["sender"],
        "message": row["message"],
        "durationSeconds": duration,
        "color": row["color"],
        "createdAt": iso(created),
        "expiresAt": iso(expires),
        "completedAt": iso(row["completed_at_ms"]),
        "serverTime": iso(now),
        "elapsedSeconds": round(elapsed_ms / 1000),
        "remainingSeconds": round(remaining_ms / 1000),
        "progress": round(progress, 6),
        "wilt": round(progress ** 0.82, 6),
        "stage": _stage(progress, completed),
        "status": "completed" if completed else "active",
        "seed": int(row["seed"]),
    }


def complete_expired(now: int | None = None) -> int:
    """Mark every expired gift as completed. Returns the number touched."""
    stamp = now if now is not None else now_ms()
    with connect() as conn:
        cursor = conn.execute(
            """
            UPDATE gifts
               SET completed_at_ms = ?
             WHERE completed_at_ms IS NULL
               AND expires_at_ms <= ?
            """,
            (stamp, stamp),
        )
        return cursor.rowcount


def create_gift(
    owner_key: str,
    recipient: str,
    message: str,
    duration_seconds: int,
    sender: str = "",
    color: str = DEFAULT_COLOR,
) -> dict:
    stamp = now_ms()
    seed = secrets.randbits(31)
    expires = stamp + duration_seconds * 1000
    digest = message_hash(message)
    hashed_owner = owner_key_hash(owner_key)

    with connect() as conn:
        for _ in range(5):
            gift_id = _new_id(conn)
            try:
                conn.execute(
                    """
                    INSERT INTO gifts (
                        id, owner_hash, sender, recipient, message, message_hash,
                        duration_seconds, color, created_at_ms, expires_at_ms,
                        completed_at_ms, seed
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)
                    """,
                    (
                        gift_id,
                        hashed_owner,
                        sender,
                        recipient,
                        message,
                        digest,
                        duration_seconds,
                        color,
                        stamp,
                        expires,
                        seed,
                    ),
                )
                break
            except sqlite3.IntegrityError as exc:
                if "UNIQUE" not in str(exc).upper():
                    raise
        else:
            raise RuntimeError("could not persist gift")

        row = conn.execute(
            "SELECT * FROM gifts WHERE id = ?", (gift_id,)
        ).fetchone()

    assert row is not None
    return gift_payload(row, stamp)


def get_gift(gift_id: str) -> dict | None:
    stamp = now_ms()
    with connect() as conn:
        row = conn.execute(
            "SELECT * FROM gifts WHERE id = ?", (gift_id,)
        ).fetchone()
        if row is None:
            return None

        if row["completed_at_ms"] is None and row["expires_at_ms"] <= stamp:
            conn.execute(
                """
                UPDATE gifts
                   SET completed_at_ms = ?
                 WHERE id = ? AND completed_at_ms IS NULL
                """,
                (stamp, gift_id),
            )
            row = conn.execute(
                "SELECT * FROM gifts WHERE id = ?", (gift_id,)
            ).fetchone()

    assert row is not None
    return gift_payload(row, stamp)


def list_gifts(owner_key: str, limit: int = 60) -> dict:
    stamp = now_ms()
    complete_expired(stamp)
    hashed_owner = owner_key_hash(owner_key)

    with connect() as conn:
        active_rows = conn.execute(
            """
            SELECT * FROM gifts
             WHERE owner_hash = ?
               AND completed_at_ms IS NULL
               AND expires_at_ms > ?
             ORDER BY created_at_ms DESC
             LIMIT ?
            """,
            (hashed_owner, stamp, limit),
        ).fetchall()

        completed_rows = conn.execute(
            """
            SELECT * FROM gifts
             WHERE owner_hash = ?
               AND completed_at_ms IS NOT NULL
             ORDER BY completed_at_ms DESC
             LIMIT ?
            """,
            (hashed_owner, limit),
        ).fetchall()

        total = conn.execute(
            "SELECT COUNT(*) AS n FROM gifts WHERE owner_hash = ?",
            (hashed_owner,),
        ).fetchone()["n"]

        counted = conn.execute(
            """
            SELECT
                SUM(CASE WHEN completed_at_ms IS NULL AND expires_at_ms > ? THEN 1 ELSE 0 END) AS active,
                SUM(CASE WHEN completed_at_ms IS NOT NULL THEN 1 ELSE 0 END) AS completed
              FROM gifts
             WHERE owner_hash = ?
            """,
            (stamp, hashed_owner),
        ).fetchone()

    return {
        "serverTime": iso(stamp),
        "active": [gift_payload(row, stamp) for row in active_rows],
        "completed": [gift_payload(row, stamp) for row in completed_rows],
        "counts": {
            "active": int(counted["active"] or 0),
            "completed": int(counted["completed"] or 0),
            "total": int(total),
        },
    }


def stats() -> dict:
    stamp = now_ms()
    complete_expired(stamp)
    with connect() as conn:
        row = conn.execute(
            """
            SELECT
                COUNT(*) AS total,
                SUM(CASE WHEN completed_at_ms IS NULL THEN 1 ELSE 0 END) AS active,
                SUM(CASE WHEN completed_at_ms IS NOT NULL THEN 1 ELSE 0 END) AS completed
            FROM gifts
            """
        ).fetchone()
    return {
        "total": int(row["total"] or 0),
        "active": int(row["active"] or 0),
        "completed": int(row["completed"] or 0),
        "serverTime": iso(stamp),
    }
