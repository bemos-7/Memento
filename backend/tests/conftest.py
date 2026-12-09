import os
import pathlib
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

_TMP = tempfile.mkdtemp(prefix="memento-tests-")
os.environ.setdefault("DATABASE_PATH", os.path.join(_TMP, "memento.db"))
os.environ.setdefault("ADMIN_API_KEY", "test-admin-key")
os.environ.setdefault("RATE_CREATE_PER_HOUR", "1000")
os.environ.setdefault("RATE_READ_PER_MINUTE", "10000")
os.environ.setdefault("TRUST_PROXY", "false")
os.environ.setdefault("ALLOWED_ORIGINS", "http://testserver")

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402


@pytest.fixture()
def client():
    from app.main import app
    from app.security import limiter

    limiter._hits.clear()
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture()
def owner_key():
    # 43 characters, matching the browser-generated key shape
    return "A" * 21 + "b" * 22
