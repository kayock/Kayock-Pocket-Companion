"""Pocket Samwise Bridge state: explicit tab pairing, Speak/Stop, idempotency.

This module is deliberately independent of the HTTP layer so the preview and the
isolated Bridge tests exercise the same rules. A tab is listed only after the
owner clicks Enable Samwise (``pair``). Speak commands target one paired tab;
``request_id`` makes retries idempotent; Stop cancels one request and its TTS
generation without touching other tabs or any microphone/camera state.
"""

from __future__ import annotations

import hmac
import re
import secrets
import threading
import time
from typing import Any

REQUEST_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$")
DEFAULT_TAB_TTL = 12.0
MAX_TEXT_CHARS = 2000
TERMINAL = frozenset({"completed", "stopped", "failed"})
ACTIVE = frozenset({"queued", "playing"})


class SamwiseError(Exception):
    def __init__(self, status_code: int, error: str, message: str, **details: Any) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.error = error
        self.message = message
        self.details = details

    def detail(self) -> dict[str, Any]:
        return {"error": self.error, "message": self.message, **self.details}


class SamwiseBridgeState:
    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._tabs: dict[str, dict[str, Any]] = {}
        self._requests: dict[str, dict[str, Any]] = {}
        self._request_order: list[str] = []
        self._generation_cancel: dict[str, threading.Event] = {}
        self._cancelled: dict[str, float] = {}

    # ------------------------------------------------------------------ helpers
    def _expire_locked(self, ttl: float) -> None:
        now = time.time()
        ttl = max(1.0, float(ttl or DEFAULT_TAB_TTL))
        for tab_id in list(self._tabs):
            tab = self._tabs[tab_id]
            if now - float(tab.get("last_seen") or 0.0) > ttl:
                self._drop_tab_locked(tab_id, "tab_closed")

    def _drop_tab_locked(self, tab_id: str, reason: str) -> None:
        tab = self._tabs.pop(tab_id, None)
        if not tab:
            return
        for req in self._requests.values():
            if req.get("tab_id") == tab_id and req.get("status") not in TERMINAL:
                req["status"] = "failed"
                req["reason"] = reason
                req["updated_at"] = time.time()
                self._cancel_generation_locked(req["request_id"])
        tab["pending_commands"] = []
        tab["dispatched"] = set()

    def _cancel_generation_locked(self, request_id: str) -> None:
        self._cancelled[request_id] = time.time()
        ev = self._generation_cancel.get(request_id)
        if ev is not None:
            ev.set()
        # Keep the cancellation ring bounded.
        if len(self._cancelled) > 1024:
            for key, _ts in sorted(self._cancelled.items(), key=lambda kv: kv[1])[:256]:
                self._cancelled.pop(key, None)

    def _find_tab(self, tab_id: str, tab_token: str | None = None) -> dict[str, Any]:
        tab = self._tabs.get(tab_id)
        if not tab or (tab_token is not None and not hmac.compare_digest(str(tab["tab_token"]), str(tab_token))):
            raise SamwiseError(404, "tab_unavailable", "That paired Pocket tab is not available.", tab_id=tab_id)
        return tab

    def _tab_state(self, tab: dict[str, Any]) -> str:
        if not tab.get("audio_ready"):
            return "blocked"
        req = None
        last_id = tab.get("last_request_id")
        if last_id:
            req = self._requests.get(last_id)
        if req and req.get("tab_id") == tab["tab_id"]:
            if req.get("status") in ACTIVE:
                return "playing"
            if req.get("status") == "stopped":
                return "stopped"
        return "ready"

    def _tab_view(self, tab: dict[str, Any]) -> dict[str, Any]:
        state = self._tab_state(tab)
        last_req = self._requests.get(tab.get("last_request_id") or "")
        return {
            "tab_id": tab["tab_id"],
            "label": tab["label"],
            "available": True,
            "state": state,
            "ready": state == "ready",
            "playing": state == "playing",
            "stopped": state == "stopped",
            "blocked": state == "blocked",
            "audio_ready": bool(tab.get("audio_ready")),
            "audio_state": tab.get("audio_state") or "unknown",
            "audio_permission": "allowed" if tab.get("audio_ready") else "blocked",
            "current_request_id": tab.get("current_request_id"),
            "last_request_id": tab.get("last_request_id"),
            "last_request_status": (last_req or {}).get("status"),
            "last_event": (last_req or {}).get("last_event"),
            "last_seen": tab.get("last_seen"),
            "paired_at": tab.get("paired_at"),
        }

    def _request_view(self, req: dict[str, Any], *, duplicate: bool = False) -> dict[str, Any]:
        return {
            "request_id": req["request_id"],
            "tab_id": req["tab_id"],
            "status": req["status"],
            "duplicate": duplicate,
            "cancelled": req["status"] == "stopped" and bool(req.get("cancelled")),
            "text_chars": len(req.get("text") or ""),
            "reason": req.get("reason") or "",
            "created_at": req.get("created_at"),
            "updated_at": req.get("updated_at"),
        }

    def _remember_request_locked(self, req: dict[str, Any]) -> None:
        self._requests[req["request_id"]] = req
        self._request_order.append(req["request_id"])
        while len(self._request_order) > 1024:
            old = self._request_order.pop(0)
            old_req = self._requests.get(old)
            if old_req and old_req.get("status") in TERMINAL:
                self._requests.pop(old, None)

    # ------------------------------------------------------------------ browser side
    def pair(
        self,
        *,
        label: str = "",
        audio_ready: bool = False,
        audio_state: str = "unknown",
        ttl: float = DEFAULT_TAB_TTL,
    ) -> dict[str, Any]:
        now = time.time()
        with self._lock:
            self._expire_locked(ttl)
            tab_id = "pt_" + secrets.token_hex(6)
            token = "pts_" + secrets.token_urlsafe(24)
            clean_label = re.sub(r"[\x00-\x1f\x7f]+", " ", str(label or "")).strip()[:80] or "Pocket Ultra tab"
            tab = {
                "tab_id": tab_id,
                "tab_token": token,
                "label": clean_label,
                "paired_at": now,
                "last_seen": now,
                "audio_ready": bool(audio_ready),
                "audio_state": str(audio_state or "unknown")[:32],
                "playing": False,
                "current_request_id": None,
                "last_request_id": None,
                "pending_commands": [],
                "dispatched": set(),
            }
            self._tabs[tab_id] = tab
            view = self._tab_view(tab)
        return {
            "ok": True,
            "tab_id": tab_id,
            "tab_token": token,
            "state": view["state"],
            "tab": view,
            "audio_required": True,
        }

    def poll(
        self,
        *,
        tab_id: str,
        tab_token: str,
        audio_ready: bool | None = None,
        audio_state: str | None = None,
        playing: bool | None = None,
        current_request_id: str | None = None,
        ttl: float = DEFAULT_TAB_TTL,
    ) -> dict[str, Any]:
        with self._lock:
            self._expire_locked(ttl)
            tab = self._find_tab(tab_id, tab_token)
            tab["last_seen"] = time.time()
            if audio_ready is not None:
                tab["audio_ready"] = bool(audio_ready)
            if audio_state is not None:
                tab["audio_state"] = str(audio_state or "unknown")[:32]
            if current_request_id is not None:
                req = self._requests.get(current_request_id)
                if req and req.get("tab_id") == tab_id:
                    if req.get("status") in ACTIVE:
                        tab["current_request_id"] = current_request_id
                        if playing:
                            req["status"] = "playing"
                            req["last_event"] = "playing"
                            req["updated_at"] = time.time()
                            tab["playing"] = True
                    elif req.get("status") == "stopped":
                        tab["playing"] = False
            commands: list[dict[str, Any]] = []
            pending = tab["pending_commands"]
            while pending and len(commands) < 8:
                cmd = pending.pop(0)
                if cmd.get("type") == "speak":
                    req = self._requests.get(cmd.get("request_id") or "")
                    if not req or req.get("status") != "queued":
                        # Stop may have cancelled this before the tab polled.
                        continue
                    tab["dispatched"].add(cmd["request_id"])
                commands.append(cmd)
            view = self._tab_view(tab)
        return {"ok": True, "tab_id": tab_id, "state": view["state"], "tab": view, "commands": commands}

    def report_event(
        self,
        *,
        tab_id: str,
        tab_token: str,
        request_id: str,
        event: str,
        reason: str = "",
        ttl: float = DEFAULT_TAB_TTL,
    ) -> dict[str, Any]:
        with self._lock:
            self._expire_locked(ttl)
            tab = self._find_tab(tab_id, tab_token)
            tab["last_seen"] = time.time()
            req = self._requests.get(request_id)
            if not req or req.get("tab_id") != tab_id:
                raise SamwiseError(404, "request_not_found", "That request is not active on this tab.", request_id=request_id)
            ev = str(event or "").strip().lower()
            if ev not in {"playing", "completed", "stopped", "failed"}:
                raise SamwiseError(400, "invalid_event", "Unknown playback event.", event=ev)
            if req.get("status") == "stopped" and ev in {"playing", "completed", "failed"}:
                # Stop wins any race with a late browser playback event.
                req["last_event"] = ev
                view = self._request_view(req)
                return {"ok": True, "request": view, "state": self._tab_state(tab)}
            if ev == "playing":
                if req.get("status") not in TERMINAL:
                    req["status"] = "playing"
                    req["last_event"] = "playing"
                    req["updated_at"] = time.time()
                    tab["current_request_id"] = request_id
                    tab["playing"] = True
            elif ev == "completed":
                req["status"] = "completed"
                req["last_event"] = "completed"
                req["updated_at"] = time.time()
                tab["current_request_id"] = None
                tab["playing"] = False
            elif ev == "stopped":
                req["status"] = "stopped"
                req["cancelled"] = True
                req["reason"] = str(reason or req.get("reason") or "stopped")[:120]
                req["last_event"] = "stopped"
                req["updated_at"] = time.time()
                tab["current_request_id"] = None
                tab["playing"] = False
                tab["last_request_id"] = request_id
                self._cancel_generation_locked(request_id)
            else:  # failed
                req["status"] = "failed"
                req["reason"] = str(reason or "browser_playback_failed")[:120]
                req["last_event"] = "failed"
                req["updated_at"] = time.time()
                tab["current_request_id"] = None
                tab["playing"] = False
            view = self._request_view(req)
            state = self._tab_state(tab)
        return {"ok": True, "request": view, "state": state}

    def disconnect(self, *, tab_id: str, tab_token: str) -> dict[str, Any]:
        with self._lock:
            tab = self._find_tab(tab_id, tab_token)
            self._drop_tab_locked(tab_id, "tab_disconnected")
            removed = tab["tab_id"]
        return {"ok": True, "tab_id": removed, "disconnected": True}

    # ------------------------------------------------------------------ Bridge side
    def status(self, *, tab_id: str | None = None, ttl: float = DEFAULT_TAB_TTL) -> dict[str, Any]:
        with self._lock:
            self._expire_locked(ttl)
            tabs = [self._tab_view(self._tabs[key]) for key in sorted(self._tabs, key=lambda k: self._tabs[k]["paired_at"])]
            selected = None
            wanted = (tab_id or "").strip()
            if wanted:
                found = next((t for t in tabs if t["tab_id"] == wanted), None)
                selected = found
                selected_state = found["state"] if found else "unavailable"
                message = (
                    f"Selected tab is {selected_state}." if found else
                    "That tab is not explicitly paired or is unavailable."
                )
            elif not tabs:
                selected = None
                selected_state = "unavailable"
                message = "No explicitly paired Pocket tabs."
            elif len(tabs) == 1:
                selected = tabs[0]
                selected_state = selected["state"]
                message = f"One paired Pocket tab; selected is {selected_state}."
            else:
                # Never guess between multiple paired tabs; ask for an explicit tab_id.
                selected = None
                selected_state = "unavailable"
                message = "Multiple paired Pocket tabs; pass tab_id to select one."
            return {
                "ok": True,
                "tab_count": len(tabs),
                "tabs": tabs,
                "selected": selected,
                "selected_tab_id": selected["tab_id"] if selected else (wanted or None),
                "state": selected_state,
                "available_tabs": len(tabs),
                "message": message,
            }

    def speak(
        self,
        *,
        tab_id: str,
        text: str,
        request_id: str,
        max_chars: int = MAX_TEXT_CHARS,
        ttl: float = DEFAULT_TAB_TTL,
    ) -> dict[str, Any]:
        tab_id = str(tab_id or "").strip()
        request_id = str(request_id or "").strip()
        literal = str(text if text is not None else "")
        if not REQUEST_ID_RE.fullmatch(request_id):
            raise SamwiseError(400, "invalid_request_id", "request_id must be a short identifier using letters, digits, '.', '_', ':' or '-'.")
        if not literal.strip():
            raise SamwiseError(400, "empty_text", "Text must not be empty.")
        if len(literal) > max_chars:
            raise SamwiseError(400, "text_too_long", f"Text must be at most {max_chars} characters.")
        with self._lock:
            self._expire_locked(ttl)
            existing = self._requests.get(request_id)
            if existing is not None:
                if existing.get("tab_id") != tab_id:
                    raise SamwiseError(409, "request_id_conflict", "That request_id was already used for another tab.", request_id=request_id)
                return {
                    "ok": True,
                    "tab_id": tab_id,
                    "request_id": request_id,
                    "status": existing["status"],
                    "duplicate": True,
                    "accepted": True,
                    "state": self._tab_state(self._tabs[tab_id]) if tab_id in self._tabs else "unavailable",
                    "message": "Duplicate request_id; the line was not queued or played again.",
                    "request": self._request_view(existing, duplicate=True),
                }
            tab = self._find_tab(tab_id)
            state = self._tab_state(tab)
            if not tab.get("audio_ready") or state == "blocked":
                raise SamwiseError(
                    409,
                    "tab_blocked",
                    "The selected tab is blocked by browser audio permissions. Click Enable Samwise in that tab first.",
                    tab_id=tab_id,
                    state="blocked",
                    audio_state=tab.get("audio_state") or "unknown",
                )
            active = None
            for req in self._requests.values():
                if req.get("tab_id") == tab_id and req.get("status") in ACTIVE:
                    active = req
                    break
            if active is not None:
                raise SamwiseError(
                    409,
                    "tab_busy",
                    "The selected tab already has an active request. Stop it before speaking again.",
                    tab_id=tab_id,
                    active_request_id=active["request_id"],
                )
            now = time.time()
            req = {
                "request_id": request_id,
                "tab_id": tab_id,
                "text": literal,
                "status": "queued",
                "cancelled": False,
                "reason": "",
                "created_at": now,
                "updated_at": now,
                "last_event": "queued",
            }
            self._remember_request_locked(req)
            tab["current_request_id"] = request_id
            tab["last_request_id"] = request_id
            tab["pending_commands"].append({"type": "speak", "request_id": request_id, "text": literal})
            view = self._tab_view(tab)
        return {
            "ok": True,
            "tab_id": tab_id,
            "request_id": request_id,
            "status": "queued",
            "duplicate": False,
            "accepted": True,
            "state": view["state"],
            "message": "Queued for the selected paired tab. No chat model was called.",
            "request": self._request_view(req),
        }

    def stop(self, *, tab_id: str, request_id: str | None = None, ttl: float = DEFAULT_TAB_TTL) -> dict[str, Any]:
        tab_id = str(tab_id or "").strip()
        rid = str(request_id or "").strip()
        if rid and not REQUEST_ID_RE.fullmatch(rid):
            raise SamwiseError(400, "invalid_request_id", "request_id must be a short identifier using letters, digits, '.', '_', ':' or '-'.")
        with self._lock:
            self._expire_locked(ttl)
            tab = self._find_tab(tab_id)
            if rid:
                req = self._requests.get(rid)
                if not req or req.get("tab_id") != tab_id:
                    raise SamwiseError(404, "request_not_found", "That request is not associated with this tab.", tab_id=tab_id, request_id=rid)
                if req["status"] == "stopped":
                    return {
                        "ok": True,
                        "tab_id": tab_id,
                        "request_id": rid,
                        "status": "stopped",
                        "cancelled": bool(req.get("cancelled")),
                        "already_stopped": True,
                        "state": self._tab_state(tab),
                        "message": "That request is already stopped.",
                        "request": self._request_view(req),
                    }
                if req["status"] == "completed":
                    return {
                        "ok": True,
                        "tab_id": tab_id,
                        "request_id": rid,
                        "status": "completed",
                        "cancelled": False,
                        "already_stopped": False,
                        "state": self._tab_state(tab),
                        "message": "That request already finished; nothing was cancelled.",
                        "request": self._request_view(req),
                    }
            else:
                req = None
                for item in self._requests.values():
                    if item.get("tab_id") == tab_id and item.get("status") in ACTIVE:
                        req = item
                        break
                if req is None:
                    return {
                        "ok": True,
                        "tab_id": tab_id,
                        "request_id": None,
                        "status": self._tab_state(tab),
                        "cancelled": False,
                        "already_stopped": True,
                        "state": self._tab_state(tab),
                        "message": "No active request on that tab.",
                    }
                rid = req["request_id"]
            req["status"] = "stopped"
            req["cancelled"] = True
            req["reason"] = "stopped_by_bridge"
            req["last_event"] = "stopped"
            req["updated_at"] = time.time()
            tab["current_request_id"] = None
            tab["playing"] = False
            tab["last_request_id"] = rid
            # Remove any undelivered Speak command for this request.
            tab["pending_commands"] = [
                c for c in tab["pending_commands"]
                if not (c.get("type") == "speak" and c.get("request_id") == rid)
            ]
            # If the tab already received the Speak command, tell it to stop now.
            if rid in tab.get("dispatched", set()):
                tab["pending_commands"].append({"type": "stop", "request_id": rid})
                tab["dispatched"].discard(rid)
            self._cancel_generation_locked(rid)
            view = self._tab_view(tab)
            req_view = self._request_view(req)
        return {
            "ok": True,
            "tab_id": tab_id,
            "request_id": rid,
            "status": "stopped",
            "cancelled": True,
            "already_stopped": False,
            "state": view["state"],
            "message": "Cancelled that request, including queued or generating audio on the selected tab.",
            "request": req_view,
        }

    # ------------------------------------------------------------------ TTS cancellation hooks
    def register_generation(self, request_id: str | None) -> threading.Event | None:
        if not request_id:
            return None
        rid = str(request_id).strip()
        if not rid:
            return None
        with self._lock:
            ev = threading.Event()
            if rid in self._cancelled:
                ev.set()
            self._generation_cancel[rid] = ev
            return ev

    def finish_generation(self, request_id: str | None, ev: threading.Event | None) -> None:
        if not request_id or ev is None:
            return
        with self._lock:
            if self._generation_cancel.get(str(request_id)) is ev:
                self._generation_cancel.pop(str(request_id), None)

    def is_cancelled(self, request_id: str | None) -> bool:
        if not request_id:
            return False
        with self._lock:
            return str(request_id) in self._cancelled


state = SamwiseBridgeState()
