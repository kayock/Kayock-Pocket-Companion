"""In-memory STT correlation traces (ring buffer) for iPhone diagnostics."""

from __future__ import annotations

import threading
import time
from typing import Any

_lock = threading.RLock()
_traces: list[dict[str, Any]] = []
_MAX = 40


def remember(entry: dict[str, Any]) -> dict[str, Any]:
    with _lock:
        entry = dict(entry)
        entry.setdefault("ts", time.time())
        _traces.insert(0, entry)
        del _traces[_MAX:]
        return entry


def get(corr_id: str) -> dict[str, Any] | None:
    with _lock:
        for t in _traces:
            if t.get("corr_id") == corr_id:
                return t
    return None


def recent(limit: int = 12) -> list[dict[str, Any]]:
    with _lock:
        return list(_traces[: max(1, min(limit, _MAX))])
