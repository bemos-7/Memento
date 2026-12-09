"""Access control, owner keys and light-weight rate limiting.

Everything here is deliberately dependency-free: a single container on a
home server should not need Redis to protect a personal gift API.
"""

from __future__ import annotations

import hashlib
import re
import threading
import time
from collections import deque
from typing import Annotated

from fastapi import Header, HTTPException, Request, status

from .config import settings

_OWNER_KEY_RE = re.compile(r"^[A-Za-z0-9_-]{32,128}$")


def owner_key_hash(owner_key: str) -> str:
    """Derive the stored identifier from the client-held secret."""
    return hashlib.sha256(("memento:owner:" + owner_key).encode("utf-8")).hexdigest()


def message_hash(message: str) -> str:
    return hashlib.sha256(message.encode("utf-8")).hexdigest()


def require_owner_key(
    x_owner_key: Annotated[str | None, Header(alias="X-Owner-Key")] = None,
) -> str:
    if not x_owner_key or not _OWNER_KEY_RE.fullmatch(x_owner_key):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="A valid X-Owner-Key header is required.",
        )
    return x_owner_key


def client_ip(request: Request) -> str:
    """Resolve the visitor IP, honouring Cloudflare Tunnel headers."""
    if settings.trust_proxy:
        cf = request.headers.get("cf-connecting-ip")
        if cf:
            return cf.strip()
        forwarded = request.headers.get("x-forwarded-for")
        if forwarded:
            # nearest hop added by our own proxy is the last entry
            return forwarded.split(",")[-1].strip()
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


class SlidingWindowLimiter:
    """Per-key sliding window, kept in memory.

    Memento runs as a single uvicorn worker, so process memory is enough.
    Restarting the container resets the windows, which is acceptable.
    """

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._hits: dict[str, deque[float]] = {}
        self._last_sweep = 0.0

    def hit(self, key: str, capacity: int, window_seconds: float) -> float:
        """Record a hit. Returns seconds to wait, or 0 when allowed."""
        if capacity <= 0:
            return 0.0

        now = time.monotonic()
        with self._lock:
            self._sweep(now, window_seconds)
            bucket = self._hits.setdefault(key, deque())
            cutoff = now - window_seconds
            while bucket and bucket[0] < cutoff:
                bucket.popleft()
            if len(bucket) >= capacity:
                return max(0.0, bucket[0] + window_seconds - now)
            bucket.append(now)
            return 0.0

    def _sweep(self, now: float, window_seconds: float) -> None:
        if now - self._last_sweep < 60:
            return
        self._last_sweep = now
        horizon = now - max(window_seconds, 3600.0)
        for key in list(self._hits):
            bucket = self._hits[key]
            while bucket and bucket[0] < horizon:
                bucket.popleft()
            if not bucket:
                del self._hits[key]


limiter = SlidingWindowLimiter()


def enforce_rate_limit(
    scope: str, identity: str, capacity: int, window_seconds: float, request: Request
) -> None:
    retry_after = limiter.hit(f"{scope}:{identity}", capacity, window_seconds)
    if retry_after > 0:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many requests. Please slow down.",
            headers={"Retry-After": str(max(1, int(retry_after + 0.999)))},
        )
