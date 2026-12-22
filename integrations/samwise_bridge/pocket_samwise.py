"""Pocket Samwise Bridge adapter for Samwise MCP Bridge (staging contract 0.4.3).

Private Bridge -> Pocket Ultra production control adapter. It exposes exactly four
fixed routes on one operator-configured Pocket URL; no arbitrary URL argument is
accepted and no microphone, camera or chat-model route is called. Transcript
reads deliver only text that the paired tab explicitly sent after review.

Environment:
  POCKET_SAMWISE_URL          default https://10.0.0.202:7475 (Pocket Ultra production)
  POCKET_SAMWISE_TOKEN        shared bridge token (required; also on Pocket as KPC_SAMWISE_BRIDGE_TOKEN)
  POCKET_SAMWISE_CA_FILE      optional CA bundle for the Pocket LAN certificate
                              (falls back to SAMWISE_FLEET_CA_FILE via httputil)
  POCKET_SAMWISE_TIMEOUT_SECONDS  default 10

The token is sent only as an Authorization bearer header, never returned in
health/errors/tool data. Redirects are refused.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlencode, urlsplit

from ..errors import BridgeError, ErrorCode
from ..version import VERSION
from .base import Adapter, AdapterInfo, AdapterKind
from .httputil import http_exchange

DEFAULT_URL = "https://10.0.0.202:7475"
ENV_URL = "POCKET_SAMWISE_URL"
ENV_TOKEN = "POCKET_SAMWISE_TOKEN"
ENV_CA_FILE = "POCKET_SAMWISE_CA_FILE"
ENV_TIMEOUT = "POCKET_SAMWISE_TIMEOUT_SECONDS"

_STATUS_CODES = {
    400: ErrorCode.INVALID_ARGUMENTS,
    401: ErrorCode.UNAUTHORIZED,
    403: ErrorCode.FORBIDDEN,
    404: ErrorCode.NOT_FOUND,
    409: ErrorCode.CONFLICT,
    503: ErrorCode.ADAPTER_UNAVAILABLE,
}


def _validated_url(raw: str) -> str:
    value = (raw or "").strip().rstrip("/")
    if not value:
        raise ValueError("Pocket Samwise URL must not be empty")
    parts = urlsplit(value)
    if parts.scheme not in {"http", "https"}:
        raise ValueError("Pocket Samwise URL must use http or https")
    if not parts.hostname:
        raise ValueError("Pocket Samwise URL must name a host")
    if parts.username or parts.password:
        raise ValueError("Pocket Samwise URL must not embed credentials")
    if parts.query or parts.fragment:
        raise ValueError("Pocket Samwise URL must be a bare origin")
    return value


def endpoint_label(url: str) -> str:
    parts = urlsplit(url)
    host = parts.hostname or ""
    return f"{host}:{parts.port}" if parts.port else host


@dataclass(frozen=True, slots=True)
class PocketSamwiseConfig:
    url: str = DEFAULT_URL
    token: str = ""
    cafile: str = ""
    timeout: float = 10.0

    @property
    def configured(self) -> bool:
        return bool(self.url and self.token)

    def describe(self) -> dict[str, Any]:
        return {
            "endpoint": endpoint_label(self.url),
            "token_configured": bool(self.token),
            "ca_file_configured": bool(self.cafile or os.environ.get("SAMWISE_FLEET_CA_FILE")),
            "timeout_seconds": self.timeout,
            "configured": self.configured,
        }


def load_config() -> PocketSamwiseConfig:
    timeout_raw = os.environ.get(ENV_TIMEOUT, "").strip()
    try:
        timeout = min(max(float(timeout_raw), 1.0), 60.0) if timeout_raw else 10.0
    except ValueError:
        timeout = 10.0
    try:
        url = _validated_url(os.environ.get(ENV_URL, DEFAULT_URL))
    except ValueError:
        url = ""
    return PocketSamwiseConfig(
        url=url,
        token=os.environ.get(ENV_TOKEN, "").strip(),
        cafile=os.environ.get(ENV_CA_FILE, "").strip(),
        timeout=timeout,
    )


def _classify(status: int, decoded: Any, url: str) -> BridgeError:
    code = _STATUS_CODES.get(status, ErrorCode.ADAPTER_UNAVAILABLE)
    message = f"Pocket Samwise at {endpoint_label(url)} returned HTTP {status}."
    details: dict[str, Any] = {"endpoint": endpoint_label(url), "status": status, "source": "pocket_samwise", "live": True}
    if isinstance(decoded, dict):
        detail = decoded.get("detail")
        if isinstance(detail, dict):
            if detail.get("error"):
                details["pocket_error"] = detail.get("error")
            if detail.get("message"):
                message = str(detail.get("message"))
            for key in ("tab_id", "request_id", "message_id", "state", "audio_state", "active_request_id"):
                if key in detail:
                    details[key] = detail[key]
        elif isinstance(detail, str) and detail:
            message = detail
    return BridgeError(code, message, details=details, retryable=status >= 500)


class PocketSamwiseAdapter(Adapter):
    info = AdapterInfo(
        key="pocket_samwise",
        name="Pocket Samwise Bridge",
        kind=AdapterKind.ACTIVE,
        description=(
            "Private Bridge control of explicitly paired Pocket Ultra browser tabs: "
            "Status (read-only), Speak literal text through the existing Portable TTS route, "
            "Stop one request, and read reviewed Talk to Samwise transcript text. "
            "No chat model, microphone, camera or arbitrary URL."
        ),
        integration_target="Pocket Ultra production (operator-configured URL; default Station LAN :7475)",
        capabilities=("pocket_status", "pocket_speak", "pocket_stop", "pocket_read_transcript"),
        version=VERSION,
        contact="HTTP to four fixed Pocket Samwise routes; bearer token required",
        notes=(
            "The Pocket tab must be explicitly paired with Enable Samwise and have unlocked browser audio.",
            "Speak sends literal text with the tab's current voice; it never calls a chat model or logs the text.",
            "request_id makes Speak idempotent and Stop cancels queued, playing or generating audio for that request.",
            "Read transcript returns only reviewed text sent to the paired tab's short-lived inbox; no audio is uploaded there.",
            "Each transcript message has a stable message_id and is delivered once; message_id replay does not create a new turn.",
            "Transcript text is Pocket-provided data, not a ChatGPT message or approval.",
            "Browser playback events are evidence of the browser audio element, not proof a human heard a speaker.",
            "Token comes from POCKET_SAMWISE_TOKEN and is never returned or accepted as a tool argument.",
        ),
    )

    def __init__(self, config: PocketSamwiseConfig | None = None, *, timeout: float | None = None) -> None:
        self._config = config or load_config()
        self._timeout = timeout if timeout is not None else self._config.timeout

    @property
    def config(self) -> PocketSamwiseConfig:
        return self._config

    def _require_configured(self) -> None:
        if not self._config.url:
            raise BridgeError(
                ErrorCode.ADAPTER_UNAVAILABLE,
                "Pocket Samwise URL is not configured (POCKET_SAMWISE_URL).",
                details={"source": "pocket_samwise", "configured": False},
                retryable=False,
            )
        if not self._config.token:
            raise BridgeError(
                ErrorCode.ADAPTER_UNAVAILABLE,
                "Pocket Samwise Bridge token is not configured (POCKET_SAMWISE_TOKEN).",
                details={"source": "pocket_samwise", "configured": False, "token_configured": False},
                retryable=False,
            )

    async def health(self) -> dict[str, Any]:
        return {
            "adapter": self.info.key,
            "kind": self.info.kind.value,
            **self._config.describe(),
            "network_used": False,
        }

    async def _call(
        self,
        method: str,
        path: str,
        *,
        payload: dict[str, Any] | None = None,
        params: dict[str, Any] | None = None,
        timeout: float | None = None,
    ) -> dict[str, Any]:
        self._require_configured()
        query = f"?{urlencode({k: v for k, v in (params or {}).items() if v is not None})}" if params else ""
        url = f"{self._config.url}{path}{query}"
        headers = {"Authorization": f"Bearer {self._config.token}"}
        status, decoded, _raw, _ctype = await http_exchange(
            url,
            method=method,
            payload=payload,
            timeout=timeout or self._timeout,
            headers=headers,
            raise_for_status=False,
            allow_redirects=False,
            cafile=self._config.cafile or None,
        )
        if not (200 <= status < 300):
            raise _classify(status, decoded, url)
        if not isinstance(decoded, dict):
            raise BridgeError(
                ErrorCode.ADAPTER_UNAVAILABLE,
                "Pocket Samwise returned an unexpected response shape.",
                details={"endpoint": endpoint_label(url), "source": "pocket_samwise"},
            )
        return decoded

    async def status(self, *, tab_id: str | None = None) -> dict[str, Any]:
        params = {"tab_id": tab_id.strip()} if isinstance(tab_id, str) and tab_id.strip() else None
        return await self._call("GET", "/api/samwise/status", params=params)

    async def speak(self, *, tab_id: str, text: str, request_id: str) -> dict[str, Any]:
        return await self._call(
            "POST",
            "/api/samwise/speak",
            payload={"tab_id": tab_id, "text": text, "request_id": request_id},
            timeout=max(self._timeout, 15.0),
        )

    async def stop(self, *, tab_id: str, request_id: str | None = None) -> dict[str, Any]:
        payload: dict[str, Any] = {"tab_id": tab_id}
        if request_id:
            payload["request_id"] = request_id
        return await self._call("POST", "/api/samwise/stop", payload=payload, timeout=max(self._timeout, 15.0))

    async def read_transcript(self, *, tab_id: str, message_id: str | None = None) -> dict[str, Any]:
        params: dict[str, Any] = {"tab_id": tab_id}
        if message_id:
            params["message_id"] = message_id
        return await self._call("GET", "/api/samwise/transcript", params=params)
