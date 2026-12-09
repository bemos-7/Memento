#!/usr/bin/env python3
"""Local development server for the Memento frontend.

* serves the `web/` directory;
* falls back to index.html for client-side routes such as /gift/<id>;
* proxies /api/* to the FastAPI process (default http://127.0.0.1:8000),
  so the browser only ever talks to one origin.

Usage:
    python3 web/serve.py
    PORT=4173 MEMENTO_API=http://127.0.0.1:8000 python3 web/serve.py
"""

from __future__ import annotations

import os
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

ROOT = os.path.dirname(os.path.abspath(__file__))
API_ORIGIN = os.environ.get("MEMENTO_API", "http://127.0.0.1:8000").rstrip("/")
HOST = os.environ.get("HOST", "127.0.0.1")
PORT = int(os.environ.get("PORT", "4173"))

HOP_BY_HOP = {
    "connection",
    "keep-alive",
    "proxy-authenticate",
    "proxy-authorization",
    "te",
    "trailers",
    "transfer-encoding",
    "upgrade",
    "content-length",
    "content-encoding",
}


class MementoHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def log_message(self, fmt: str, *args) -> None:  # keep the console readable
        sys.stderr.write("  %s\n" % (fmt % args))

    # ------------------------------------------------------------- proxying
    def _proxy(self) -> bool:
        path = urlsplit(self.path).path
        if path != "/api" and not path.startswith("/api/"):
            return False

        length = int(self.headers.get("Content-Length") or 0)
        body = self.rfile.read(length) if length else None
        headers = {
            key: value
            for key, value in self.headers.items()
            if key.lower() not in HOP_BY_HOP and key.lower() != "host"
        }
        request = Request(
            API_ORIGIN + self.path,
            data=body,
            headers=headers,
            method=self.command,
        )

        try:
            with urlopen(request, timeout=30) as response:
                payload = response.read()
                self.send_response(response.status)
                for key, value in response.headers.items():
                    if key.lower() not in HOP_BY_HOP:
                        self.send_header(key, value)
                self.send_header("Content-Length", str(len(payload)))
                self.end_headers()
                self.wfile.write(payload)
        except HTTPError as error:
            payload = error.read()
            self.send_response(error.code)
            content_type = error.headers.get("Content-Type", "application/json")
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
        except (URLError, ConnectionError, TimeoutError):
            payload = (
                b'{"detail":"Memento API is not running. Start uvicorn on '
                + API_ORIGIN.encode()
                + b'."}'
            )
            self.send_response(502)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)

        return True

    # -------------------------------------------------------------- methods
    def do_GET(self) -> None:  # noqa: N802
        if self._proxy():
            return
        path = urlsplit(self.path).path
        filesystem_path = self.translate_path(path)
        if not os.path.exists(filesystem_path) and not os.path.splitext(path)[1]:
            # client-side route: /create, /memories, /gift/<id>
            self.path = "/index.html"
        super().do_GET()

    def do_HEAD(self) -> None:  # noqa: N802
        if self._proxy():
            return
        super().do_HEAD()

    def do_POST(self) -> None:  # noqa: N802
        if not self._proxy():
            self.send_error(405, "Method not allowed")

    def do_PUT(self) -> None:  # noqa: N802
        if not self._proxy():
            self.send_error(405, "Method not allowed")

    def do_PATCH(self) -> None:  # noqa: N802
        if not self._proxy():
            self.send_error(405, "Method not allowed")

    def do_OPTIONS(self) -> None:  # noqa: N802
        if self._proxy():
            return
        self.send_response(204)
        self.send_header("Allow", "GET, HEAD, OPTIONS")
        self.end_headers()


def main() -> None:
    server = ThreadingHTTPServer((HOST, PORT), MementoHandler)
    print(f"Memento frontend: http://{HOST}:{PORT}")
    print(f"API proxy:        {API_ORIGIN}/api/*")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nstopped")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
