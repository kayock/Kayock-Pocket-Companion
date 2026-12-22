#!/usr/bin/env python3
"""Optional HTTP wrapper around deploy/portable_vision_worker.py.

Use this when you want a vision worker on another machine or port without SSH.
It uses only the Python standard library and runs the same worker script
(which needs tesseract and a local OpenAI-compatible vision model endpoint).

Start on the vision machine:
    POCKET_VISION_URL=http://127.0.0.1:8011/v1/chat/completions \\
    POCKET_VISION_MODEL=your-vision-model \\
    python3 deploy/portable_vision_http_worker.py --host 0.0.0.0 --port 8790

Endpoints:
    GET  /health  -> worker status JSON (200 when ready, 503 otherwise)
    POST /analyze -> JSON job {image_b64, question, mode, context, ocr}
                     returns the worker result JSON
    POST /cancel  -> best-effort "not supported" acknowledgement

Then in Pocket Setup choose Vision -> HTTP worker and enter
http://<vision-machine>:8790 (single-computer mode allows localhost;
Distributed LAN mode blocks localhost and accepts LAN addresses).
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

WORKER = Path(__file__).resolve().parent / "portable_vision_worker.py"
TIMEOUT = float(os.environ.get("KPC_VISION_HTTP_TIMEOUT", "170"))
MAX_BODY = 12 * 1024 * 1024


def run_worker(args: list[str], stdin_data: bytes | None = None) -> tuple[int, dict]:
    try:
        proc = subprocess.run(
            [sys.executable, str(WORKER), *args],
            input=stdin_data,
            capture_output=True,
            timeout=TIMEOUT,
        )
    except subprocess.TimeoutExpired:
        return 1, {"ok": False, "error": "vision worker timed out"}
    text = (proc.stdout or b"").decode("utf-8", "replace").strip()
    line = text.splitlines()[-1] if text else ""
    try:
        data = json.loads(line) if line else {}
    except Exception:
        data = {"ok": False, "error": "bad worker output", "detail": line[:300]}
    if not isinstance(data, dict):
        data = {"ok": False, "error": "bad worker output"}
    return proc.returncode, data


class Handler(BaseHTTPRequestHandler):
    server_version = "PocketVisionHTTP/2.2"

    def log_message(self, *args):  # noqa: D401 - quiet default logging
        return

    def _send(self, code: int, data: dict) -> None:
        body = json.dumps(data).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path.split("?", 1)[0] != "/health":
            self._send(404, {"ok": False, "error": "not found"})
            return
        rc, data = run_worker(["--status"])
        ok = rc == 0 and bool(data.get("ok"))
        self._send(200 if ok else 503, data)

    def do_POST(self):
        path = self.path.split("?", 1)[0]
        if path == "/cancel":
            self._send(200, {"ok": False, "detail": "HTTP worker does not support remote cancel"})
            return
        if path != "/analyze":
            self._send(404, {"ok": False, "error": "not found"})
            return
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            length = 0
        if length <= 0 or length > MAX_BODY:
            self._send(413, {"ok": False, "error": "invalid or too large request body"})
            return
        raw = self.rfile.read(length)
        try:
            job = json.loads(raw.decode("utf-8"))
            if not isinstance(job, dict):
                raise ValueError("JSON object required")
        except Exception as exc:
            self._send(400, {"ok": False, "error": f"bad JSON: {exc}"})
            return
        rc, data = run_worker([], json.dumps(job).encode("utf-8"))
        ok = rc == 0 and bool(data.get("ok"))
        self._send(200 if ok else 503, data)


def main() -> int:
    ap = argparse.ArgumentParser(description="Pocket Companion optional HTTP vision worker")
    ap.add_argument("--host", default=os.environ.get("KPC_VISION_HTTP_HOST", "0.0.0.0"))
    ap.add_argument("--port", type=int, default=int(os.environ.get("KPC_VISION_HTTP_PORT", "8790")))
    args = ap.parse_args()
    if not WORKER.is_file():
        print(f"Worker script not found: {WORKER}", file=sys.stderr)
        return 2
    srv = ThreadingHTTPServer((args.host, args.port), Handler)
    print(f"Pocket vision HTTP worker on http://{args.host}:{args.port} (analyze at /analyze, health at /health)")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        srv.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
