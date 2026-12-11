import sqlite3

from app import service
from app.db import connect


def create(client, owner_key, **overrides):
    payload = {
        "recipient": "Аня",
        "message": "Спасибо за этот год. Пусть всё цветёт.",
        "durationSeconds": 3600,
    }
    payload.update(overrides)
    return client.post("/api/gifts", json=payload, headers={"X-Owner-Key": owner_key})


def test_health(client):
    response = client.get("/api/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["version"]


def test_create_requires_owner_key(client):
    response = client.post(
        "/api/gifts",
        json={"recipient": "Аня", "message": "Привет", "durationSeconds": 60},
    )
    assert response.status_code == 401


def test_create_and_read_gift(client, owner_key):
    response = create(client, owner_key)
    assert response.status_code == 201, response.text

    gift = response.json()["gift"]
    assert gift["recipient"] == "Аня"
    assert gift["status"] == "active"
    assert gift["durationSeconds"] == 3600
    assert gift["remainingSeconds"] > 3500
    assert 0 <= gift["progress"] < 0.01
    assert gift["stage"] == "fresh"

    public = client.get(f"/api/gifts/{gift['id']}")
    assert public.status_code == 200
    body = public.json()["gift"]
    assert body["message"] == gift["message"]
    assert body["id"] == gift["id"]
    assert "owner" not in body


def test_sender_is_optional(client, owner_key):
    anonymous = create(client, owner_key).json()["gift"]
    assert anonymous["sender"] == ""

    signed = create(client, owner_key, sender="Мира").json()["gift"]
    assert signed["sender"] == "Мира"
    fetched = client.get(f"/api/gifts/{signed['id']}").json()["gift"]
    assert fetched["sender"] == "Мира"

    explicit_null = create(client, owner_key, sender=None).json()["gift"]
    assert explicit_null["sender"] == ""


def test_sender_is_cleaned(client, owner_key):
    gift = create(client, owner_key, sender="  Мира   Ли  ").json()["gift"]
    assert gift["sender"] == "Мира Ли"


def test_rejects_overlong_sender(client, owner_key):
    response = create(client, owner_key, sender="x" * 200)
    assert response.status_code == 422


def test_sender_is_immutable_at_database_level(client, owner_key):
    gift = create(client, owner_key, sender="Мира").json()["gift"]

    with connect() as conn:
        try:
            conn.execute(
                "UPDATE gifts SET sender = 'other' WHERE id = ?", (gift["id"],)
            )
        except sqlite3.DatabaseError as exc:
            assert "immutable" in str(exc)
        else:  # pragma: no cover - the trigger must always fire
            raise AssertionError("sender update was allowed")

    fetched = client.get(f"/api/gifts/{gift['id']}").json()["gift"]
    assert fetched["sender"] == "Мира"


def test_color_defaults_to_red(client, owner_key):
    gift = create(client, owner_key).json()["gift"]
    assert gift["color"] == "red"
    fetched = client.get(f"/api/gifts/{gift['id']}").json()["gift"]
    assert fetched["color"] == "red"


def test_every_palette_color_is_accepted(client, owner_key):
    for color in ("red", "pink", "white", "blue", "purple", "gold"):
        response = create(client, owner_key, color=color)
        assert response.status_code == 201, response.text
        gift = response.json()["gift"]
        assert gift["color"] == color
        fetched = client.get(f"/api/gifts/{gift['id']}").json()["gift"]
        assert fetched["color"] == color


def test_color_is_normalised(client, owner_key):
    gift = create(client, owner_key, color="  BLUE  ").json()["gift"]
    assert gift["color"] == "blue"


def test_rejects_unknown_color(client, owner_key):
    response = create(client, owner_key, color="chartreuse")
    assert response.status_code == 422


def test_empty_color_falls_back_to_red(client, owner_key):
    gift = create(client, owner_key, color="   ").json()["gift"]
    assert gift["color"] == "red"


def test_color_is_immutable_at_database_level(client, owner_key):
    gift = create(client, owner_key, color="blue").json()["gift"]

    with connect() as conn:
        try:
            conn.execute(
                "UPDATE gifts SET color = 'gold' WHERE id = ?", (gift["id"],)
            )
        except sqlite3.DatabaseError as exc:
            assert "immutable" in str(exc)
        else:  # pragma: no cover - the trigger must always fire
            raise AssertionError("color update was allowed")

    fetched = client.get(f"/api/gifts/{gift['id']}").json()["gift"]
    assert fetched["color"] == "blue"


def test_config_exposes_the_palette(client):
    body = client.get("/api/config").json()
    assert [item["key"] for item in body["colors"]] == [
        "red", "pink", "white", "blue", "purple", "gold"
    ]
    assert all(item["label"] and item["hex"] for item in body["colors"])


def test_test_lifetimes_are_allowed(client, owner_key):
    for seconds in (60, 120):
        response = create(client, owner_key, durationSeconds=seconds)
        assert response.status_code == 201, response.text
        assert response.json()["gift"]["durationSeconds"] == seconds


def test_rejects_unknown_duration(client, owner_key):
    response = create(client, owner_key, durationSeconds=42)
    assert response.status_code == 422


def test_rejects_empty_message(client, owner_key):
    response = create(client, owner_key, message="   \n  ")
    assert response.status_code == 422


def test_rejects_overlong_message(client, owner_key):
    response = create(client, owner_key, message="x" * 5000)
    assert response.status_code == 422


def test_markup_is_stored_verbatim(client, owner_key):
    raw = "<script>alert('x')</script> & <b>привет</b>"
    response = create(client, owner_key, message=raw)
    assert response.status_code == 201
    gift = response.json()["gift"]
    fetched = client.get(f"/api/gifts/{gift['id']}").json()["gift"]
    assert fetched["message"] == raw


def test_message_is_immutable_at_database_level(client, owner_key):
    gift = create(client, owner_key).json()["gift"]

    with connect() as conn:
        try:
            conn.execute(
                "UPDATE gifts SET message = 'replaced' WHERE id = ?", (gift["id"],)
            )
        except sqlite3.DatabaseError as exc:
            assert "immutable" in str(exc)
        else:  # pragma: no cover - the trigger must always fire
            raise AssertionError("message update was allowed")

    fetched = client.get(f"/api/gifts/{gift['id']}").json()["gift"]
    assert fetched["message"] == gift["message"]


def test_completed_gift_moves_to_memories(client, owner_key, monkeypatch):
    gift = create(client, owner_key, durationSeconds=60).json()["gift"]

    # move the server clock past the lifetime instead of waiting a minute
    future = service.now_ms() + 61_000
    monkeypatch.setattr(service, "now_ms", lambda: future)

    completed = client.get(f"/api/gifts/{gift['id']}").json()["gift"]
    assert completed["status"] == "completed"
    assert completed["stage"] == "completed"
    assert completed["remainingSeconds"] == 0
    assert completed["progress"] == 1
    assert completed["completedAt"] is not None
    # the message survives completion unchanged
    assert completed["message"] == gift["message"]

    memories = client.get("/api/memories", headers={"X-Owner-Key": owner_key})
    assert memories.status_code == 200
    body = memories.json()
    assert body["counts"]["completed"] >= 1
    assert all(item["status"] == "completed" for item in body["completed"])
    assert any(item["id"] == gift["id"] for item in body["completed"])
    assert not any(item["id"] == gift["id"] for item in body["active"])


def test_memories_are_scoped_to_owner(client, owner_key):
    gift = create(client, owner_key).json()["gift"]
    other = "Z" * 43

    body = client.get("/api/memories", headers={"X-Owner-Key": other}).json()
    assert not any(item["id"] == gift["id"] for item in body["active"])
    assert not any(item["id"] == gift["id"] for item in body["completed"])


def test_unknown_gift_is_404(client):
    assert client.get("/api/gifts/doesnotexist123").status_code == 404


def test_owner_hash_is_not_stored_in_the_clear(client, owner_key):
    gift = create(client, owner_key).json()["gift"]
    with connect() as conn:
        row = conn.execute(
            "SELECT owner_hash FROM gifts WHERE id = ?", (gift["id"],)
        ).fetchone()
    assert row["owner_hash"] != owner_key
    assert len(row["owner_hash"]) == 64


def test_create_rate_limit(client, owner_key):
    from app.config import settings

    old = settings.rate_create_per_hour
    settings.rate_create_per_hour = 1
    try:
        first = create(client, owner_key)
        second = create(client, owner_key)
        assert first.status_code == 201
        assert second.status_code == 429
        assert "retry-after" in {key.lower() for key in second.headers}
    finally:
        settings.rate_create_per_hour = old


def test_oversized_body_is_rejected(client, owner_key):
    response = client.post(
        "/api/gifts",
        content=b"{" + b" " * (20 * 1024) + b"}",
        headers={"X-Owner-Key": owner_key, "Content-Type": "application/json"},
    )
    assert response.status_code == 413


def test_cors_allows_configured_origin(client):
    response = client.options(
        "/api/gifts",
        headers={
            "Origin": "http://testserver",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "X-Owner-Key,Content-Type",
        },
    )
    assert response.status_code in (200, 204)
    assert response.headers.get("access-control-allow-origin") == "http://testserver"


def test_admin_stats_requires_key(client):
    assert client.get("/api/admin/stats").status_code == 401
    response = client.get(
        "/api/admin/stats", headers={"X-Admin-Key": "test-admin-key"}
    )
    assert response.status_code == 200
    assert "total" in response.json()["stats"]
