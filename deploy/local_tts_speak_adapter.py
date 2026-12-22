#!/usr/bin/env python3
"""Optional local adapter: OpenAI-compatible TTS -> Pocket /speak endpoint.

Pocket's voice provider expects:
    GET  /v2/health (or /health) -> 200 JSON
    POST /speak  {"text","voice","speed"} -> audio bytes (audio/wav, etc.)

Many local TTS servers (for example Kokoro-compatible servers) expose
OpenAI's /v1/audio/speech contract instead:
    POST /v1/audio/speech {"model","input","voice","speed","response_format"}
This adapter translates between them. It uses only the Python standard library
and runs no model itself.

Example:
    # 1. Start your local OpenAI-compatible TTS server on 127.0.0.1:8880.
    # 2. Start this adapter:
    python deploy/local_tts_speak_adapter.py \\
        --upstream http://127.0.0.1:8880/v1/audio/speech \\
        --port 8765 --model kokoro --format wav
    # 3. In Pocket Setup enable Voice output and enter:
    #    URL http://127.0.0.1:8765, speak path /speak,
    #    health path /v2/health, default voice (use a voice your TTS supports,
    #    for example af_heart for Kokoro).

Use 127.0.0.1 for single-computer mode. For a distributed-LAN setup, run the
adapter on the TTS machine with --host 0.0.0.0 (firewall it to your LAN) and
enter that machine's LAN URL in Setup; Pocket blocks localhost in LAN mode.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

MAX_TEXT = 5000


class Config:
    upstream = "http://127.0.0.1:8880/v1/audio/speech"
    model = "kokoro"
    default_voice = ""
    response_format = "wav"
    timeout = 60.0
    api_key = ""


class Handler(BaseHTTPRequestHandler):
    server_version = "PocketTTSAdapter/2.2"

    def log_message(self, *args):  # noqa: D401 - quiet default logging
        return

    def _send(self, code: int, body: bytes, ctype: str = "application/json") -> None:
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _json(self, code: int, data: dict) -> None:
        self._send(code, json.dumps(data).encode("utf-8"))

    def do_GET(self):
        path = self.path.split("?", 1)[0]
        if path in ("/health", "/v2/health", "/"):
            self._json(200, {"ok": True, "adapter": "pocket-tts", "upstream": Config.upstream})
        elif path == "/voices":
            self._json(200, {"voices": [], "note": "Adapter forwards voice ids to the upstream TTS server."})
        else:
            self._json(404, {"ok": False, "error": "not found"})

    def do_POST(self):
        path = self.path.split("?", 1)[0]
        if path != "/speak":
            self._json(404, {"ok": False, "error": "not found"})
            return
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            length = 0
        if length <= 0 or length > 1024 * 1024:
            self._json(400, {"ok": False, "error": "invalid request body size"})
            return
        try:
            req = json.loads(self.rfile.read(length).decode("utf-8"))
            if not isinstance(req, dict):
                raise ValueError("JSON object required")
        except Exception as exc:
            self._json(400, {"ok": False, "error": f"bad JSON: {exc}"})
            return
        text = str(req.get("text") or "").strip()[:MAX_TEXT]
        if not text:
            self._json(400, {"ok": False, "error": "text is required"})
            return
        voice = str(req.get("voice") or Config.default_voice or "af_heart").strip()
        try:
            speed = float(req.get("speed") if req.get("speed") is not None else 1.0)
        except (TypeError, ValueError):
            speed = 1.0
        speed = max(0.25, min(4.0, speed))
        payload = {
            "model": Config.model,
            "input": text,
            "voice": voice,
            "speed": speed,
            "response_format": Config.response_format,
        }
        headers = {"Content-Type": "application/json", "Accept": "audio/*"}
        if Config.api_key:
            headers["Authorization"] = f"Bearer {Config.api_key}"
        upstream_req = urllib.request.Request(
            Config.upstream,
            data=json.dumps(payload).encode("utf-8"),
            headers=headers,
            method="POST",
        )
        try:
            with urllib.request.urlopen(upstream_req, timeout=Config.timeout) as resp:
                audio = resp.read()
                ctype = resp.headers.get("Content-Type") or (
                    "audio/wav" if Config.response_format == "wav" else "audio/mpeg"
                )
            if not audio:
                self._json(502, {"ok": False, "error": "TTS upstream returned empty audio"})
                return
            self._send(200, audio, ctype.split(";")[0])
        except urllib.error.HTTPError as exc:
            detail = ""
            try:
                detail = exc.read().decode("utf-8", "replace")[:400]
            except Exception:
                pass
            self._json(502, {"ok": False, "error": f"TTS upstream HTTP {exc.code}: {detail}"})
        except Exception as exc:
            self._json(502, {"ok": False, "error": f"TTS upstream failed: {type(exc).__name__}: {exc}"})


def main() -> int:
    ap = argparse.ArgumentParser(description="Pocket Companion optional /speak adapter for local OpenAI-compatible TTS")
    ap.add_argument("--host", default=os.environ.get("KPC_TTS_ADAPTER_HOST", "127.0.0.1"))
    ap.add_argument("--port", type=int, default=int(os.environ.get("KPC_TTS_ADAPTER_PORT", "8765")))
    ap.add_argument(
        "--upstream",
        default=os.environ.get("KPC_TTS_UPSTREAM", "http://127.0.0.1:8880/v1/audio/speech"),
        help="Full upstream /v1/audio/speech URL",
    )
    ap.add_argument("--model", default=os.environ.get("KPC_TTS_MODEL", "kokoro"))
    ap.add_argument("--voice", default=os.environ.get("KPC_TTS_DEFAULT_VOICE", ""), help="Fallback voice when /speak sends none")
    ap.add_argument("--format", default=os.environ.get("KPC_TTS_RESPONSE_FORMAT", "wav"))
    ap.add_argument("--timeout", type=float, default=float(os.environ.get("KPC_TTS_TIMEOUT", "60")))
    args = ap.parse_args()
    Config.upstream = args.upstream
    Config.model = args.model
    Config.default_voice = args.voice
    Config.response_format = args.format
    Config.timeout = args.timeout
    Config.api_key = os.environ.get("KPC_TTS_API_KEY", "")
    srv = ThreadingHTTPServer((args.host, args.port), Handler)
    print(f"Pocket TTS adapter on http://{args.host}:{args.port} -> {args.upstream}")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        srv.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
