"""Memento REST API.

A small, self-hosted service: create a gift, share its link, let the server
count down the lifetime, and keep the finished gift as an immutable memory.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import secrets
import time
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, Header, HTTPException, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from . import __version__, service
from .config import ALLOWED_DURATIONS, DURATION_CHOICES, ROSE_COLORS, settings
from .db import connect, init_db
from .models import GiftCreate
from .security import (
    client_ip,
    enforce_rate_limit,
    require_owner_key,
)

logger = logging.getLogger("memento")

API_PREFIX = "/api"
_STARTED_AT = time.monotonic()


# --------------------------------------------------------------------- tasks
async def _completion_sweeper() -> None:
    """Complete expired gifts even when nobody opens them."""
    while True:
        try:
            touched = await asyncio.to_thread(service.complete_expired)
            if touched:
                logger.info("completed %s expired gift(s)", touched)
        except asyncio.CancelledError:
            raise
        except Exception:  # pragma: no cover - defensive, keep the loop alive
            logger.exception("completion sweeper failed")
        await asyncio.sleep(max(5.0, settings.completion_interval_seconds))


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    logger.info("Memento API %s ready (db=%s)", __version__, settings.database_path)
    task = asyncio.create_task(_completion_sweeper())
    try:
        yield
    finally:
        task.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await task


# ----------------------------------------------------------------------- app
app = FastAPI(
    title="Memento API",
    version=__version__,
    description="Digital gifts that live for a while and then become memories.",
    docs_url=f"{API_PREFIX}/docs",
    redoc_url=None,
    openapi_url=f"{API_PREFIX}/openapi.json",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=list(settings.allowed_origins),
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "X-Owner-Key", "X-Admin-Key"],
    expose_headers=["Retry-After"],
    max_age=600,
)


class BodySizeLimitMiddleware:
    """Reject oversized payloads before they reach the application."""

    def __init__(self, app, max_bytes: int) -> None:
        self.app = app
        self.max_bytes = max_bytes

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["method"] not in ("POST", "PUT", "PATCH"):
            await self.app(scope, receive, send)
            return

        body = b""
        while True:
            message = await receive()
            if message["type"] != "http.request":
                return
            body += message.get("body", b"")
            if len(body) > self.max_bytes:
                response = JSONResponse(
                    {"detail": "Request body is too large."},
                    status_code=413,
                )
                await response(scope, receive, send)
                return
            if not message.get("more_body", False):
                break

        replayed = False

        async def replay():
            nonlocal replayed
            if not replayed:
                replayed = True
                return {"type": "http.request", "body": body, "more_body": False}
            return await receive()

        await self.app(scope, replay, send)


app.add_middleware(BodySizeLimitMiddleware, max_bytes=settings.max_request_bytes)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("Referrer-Policy", "no-referrer")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault(
        "Permissions-Policy", "geolocation=(), microphone=(), camera=()"
    )
    response.headers.setdefault("Cross-Origin-Resource-Policy", "cross-origin")

    path = request.url.path
    if path.startswith(API_PREFIX):
        response.headers.setdefault("Cache-Control", "no-store")
        if "/docs" not in path and "openapi" not in path:
            response.headers.setdefault(
                "Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'"
            )

    forwarded_proto = request.headers.get("x-forwarded-proto", "")
    if forwarded_proto.split(",")[0].strip() == "https" or request.url.scheme == "https":
        response.headers.setdefault(
            "Strict-Transport-Security", "max-age=31536000; includeSubDomains"
        )
    return response


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    logger.exception("unhandled error on %s %s", request.method, request.url.path)
    return JSONResponse(
        {"detail": "Internal server error."},
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
    )


# -------------------------------------------------------------------- helpers
def _read_limit(request: Request) -> None:
    enforce_rate_limit(
        "read",
        client_ip(request),
        settings.rate_read_per_minute,
        60,
        request,
    )


def _admin_key_header(
    x_admin_key: str | None = Header(default=None, alias="X-Admin-Key"),
) -> str:
    if not settings.admin_api_key:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND)
    if not x_admin_key or not secrets.compare_digest(
        x_admin_key, settings.admin_api_key
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid admin key.",
        )
    return x_admin_key


# --------------------------------------------------------------------- routes
@app.get(f"{API_PREFIX}/health")
def health() -> dict:
    with connect() as conn:
        conn.execute("SELECT 1").fetchone()
    return {
        "status": "ok",
        "service": settings.service_name,
        "version": __version__,
        "time": service.iso(service.now_ms()),
    }


@app.get(f"{API_PREFIX}/config")
def public_config() -> dict:
    return {
        "durations": [
            {"seconds": seconds, "label": label}
            for seconds, label in DURATION_CHOICES
        ],
        "colors": [dict(item) for item in ROSE_COLORS],
        "maxMessageLength": settings.max_message_length,
        "maxRecipientLength": settings.max_recipient_length,
        "tests": [60, 120],
    }


@app.post(f"{API_PREFIX}/gifts", status_code=status.HTTP_201_CREATED)
def create_gift(
    payload: GiftCreate,
    request: Request,
    owner_key: str = Depends(require_owner_key),
) -> dict:
    enforce_rate_limit(
        "create",
        client_ip(request),
        settings.rate_create_per_hour,
        3600,
        request,
    )
    gift = service.create_gift(
        owner_key=owner_key,
        recipient=payload.recipient,
        message=payload.message,
        duration_seconds=payload.duration_seconds,
        sender=payload.sender,
        color=payload.color,
    )
    logger.info(
        "gift %s created (%ss, color=%s, recipient=%r)",
        gift["id"],
        gift["durationSeconds"],
        gift["color"],
        gift["recipient"],
    )
    return {"gift": gift}


@app.get(f"{API_PREFIX}/gifts/{{gift_id}}")
def read_gift(gift_id: str, request: Request) -> dict:
    _read_limit(request)
    if not 8 <= len(gift_id) <= 64:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Gift not found."
        )
    gift = service.get_gift(gift_id)
    if gift is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Gift not found."
        )
    return {"gift": gift}


@app.get(f"{API_PREFIX}/memories")
def memories(
    request: Request,
    owner_key: str = Depends(require_owner_key),
    limit: int = 60,
) -> dict:
    _read_limit(request)
    limit = max(1, min(limit, 100))
    return service.list_gifts(owner_key, limit=limit)


@app.get(f"{API_PREFIX}/admin/stats")
def admin_stats(
    _: str = Depends(_admin_key_header),
) -> dict:
    return {
        "stats": service.stats(),
        "uptimeSeconds": int(time.monotonic() - _STARTED_AT),
    }


@app.get("/")
def index() -> dict:
    return {
        "service": settings.service_name,
        "version": __version__,
        "docs": f"{API_PREFIX}/docs",
        "health": f"{API_PREFIX}/health",
    }
