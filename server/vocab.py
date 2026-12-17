"""Pocket wrapper around shared Kayock vocabulary (synced from Voice SDK)."""

from __future__ import annotations

import json
import re
import sys
from functools import lru_cache
from pathlib import Path
from typing import Any

_LOCAL = Path(__file__).with_name("vocab_data") / "vocabulary.json"
_SDK = (
    Path.home()
    / "Kayock-Voice-SDK-3"
    / "sdk"
    / "python"
    / "kayock_voice_sdk"
    / "vocabulary.json"
)


@lru_cache(maxsize=1)
def load_vocabulary() -> dict[str, Any]:
    for path in (_SDK, _LOCAL):
        if path.is_file():
            with path.open(encoding="utf-8") as f:
                return json.load(f)
    return {"version": 0, "terms": [], "corrections": [], "initial_prompt": ""}


def initial_prompt() -> str:
    return (load_vocabulary().get("initial_prompt") or "").strip()


@lru_cache(maxsize=1)
def _rules() -> tuple[tuple[re.Pattern[str], str, str], ...]:
    rules: list[tuple[re.Pattern[str], str, str]] = []
    for item in load_vocabulary().get("corrections") or []:
        pat = item.get("pattern") or ""
        repl = item.get("replace") or ""
        if not pat or not repl:
            continue
        flags = re.IGNORECASE if "i" in str(item.get("flags") or "").lower() else 0
        try:
            rules.append((re.compile(pat, flags), repl, str(item.get("note") or "")))
        except re.error:
            continue
    return tuple(rules)


def correct_transcript(text: str) -> dict[str, Any]:
    original = text or ""
    out = original
    applied: list[dict[str, str]] = []
    for pattern, repl, note in _rules():
        new, n = pattern.subn(repl, out)
        if n:
            applied.append(
                {"pattern": pattern.pattern, "replace": repl, "count": str(n), "note": note}
            )
            out = new
    corrected = re.sub(r"\s+", " ", out).strip() if out else out
    original_norm = re.sub(r"\s+", " ", original).strip() if original else original
    return {
        "original_text": original,
        "text": corrected,
        "corrected": corrected != original_norm,
        "corrections": applied,
        "vocab_version": load_vocabulary().get("version"),
    }


def enrich_stt_result(body: dict[str, Any]) -> dict[str, Any]:
    raw = body.get("text") or ""
    # Prefer upstream enrichment if already present
    if body.get("original_text") is not None and body.get("corrections") is not None:
        return body
    corr = correct_transcript(raw)
    out = dict(body)
    out["original_text"] = corr["original_text"]
    out["text"] = corr["text"]
    out["corrected"] = corr["corrected"]
    out["corrections"] = corr["corrections"]
    out["vocab_version"] = corr["vocab_version"]
    return out
