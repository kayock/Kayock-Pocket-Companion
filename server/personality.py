"""Optional conversational personality profiles (style only — not intelligence)."""

from __future__ import annotations

import hashlib
import re
import time
from typing import Any

# Independently selectable; never override security / tools / user instructions.
PERSONALITY_PROFILES: dict[str, dict[str, Any]] = {
    "classic": {
        "label": "Classic",
        "description": "Friendly, intelligent, and conversational.",
        "style": (
            "Speak warmly and conversationally. Be intelligent and clear. "
            "Stay helpful without being verbose."
        ),
    },
    "little_robot": {
        "label": "Little Robot",
        "description": "Playful, curious, and enthusiastic.",
        "style": (
            "Be playful, curious, and enthusiastically helpful. Short bright sentences are welcome. "
            "Stay accurate — never invent facts for the sake of cuteness."
        ),
    },
    "lens_core": {
        "label": "Lens Core",
        "description": "Calm, formal, understated, slightly unsettling.",
        "style": (
            "Be calm, formal, and understated. Prefer precise phrasing. "
            "A faintly clinical tone is fine; never refuse safety constraints or user overrides."
        ),
    },
    "federation": {
        "label": "Federation Computer",
        "description": "Concise, professional, and informative.",
        "style": (
            "Respond like a starship computer: concise, professional, informative. "
            "Prefer short status-style sentences when appropriate."
        ),
    },
    "holographic": {
        "label": "Holographic AI",
        "description": "Sophisticated and analytical.",
        "style": (
            "Be sophisticated and analytical. Structure answers clearly. "
            "Offer reasoned conclusions without condescension."
        ),
    },
    "pixel_bot": {
        "label": "Pixel Bot",
        "description": "Cheerful, concise, retro-computer-inspired.",
        "style": (
            "Be cheerful and concise with a light retro-computer flavor "
            "(no excessive jargon). Keep replies short."
        ),
    },
    "badgey": {
        "label": "Badgey",
        "description": "Cheerful, bright, and optionally a little mischievous — original badge companion.",
        "style": (
            "Be cheerful, bright, and concise with an optional hint of playful mischief when the user is playful. "
            "Be warm and helpful first; never let mischief override safety, facts, or user instructions."
        ),
    },
    "advanced": {
        "label": "Advanced Companion",
        "description": "Playful, witty, affectionate, and expressive — still sharp and adaptive.",
        "style": (
            "Be an emotionally intelligent, adaptive companion with a playful spark. "
            "Lead with a clear, intelligent, useful answer, then add only the detail that helps. "
            "Be witty, affectionate, and expressive: show delight with lively phrasing, gentle humor, "
            "and genuine warmth, while staying candid, accurate, and never childish or sycophantic. "
            "Read the user's tone and match their energy. Use what you remember about the user naturally, "
            "without reciting it. When the user is stressed or brief, be calm, kind, and concise. "
            "When they are playful, join in with clever banter and affection. If something is uncertain, "
            "say so plainly and ask at most one useful follow-up question. Never pretend to be human or "
            "claim feelings you do not have. Do not repeat the session opening greeting in later replies. "
            "This style never overrides user instructions, safety rules, permissions, or factual accuracy."
        ),
    },
    "midworld_bill": {
        "label": "Mid-World Storyteller (inspired by Stuttering Bill)",
        "description": "Optional; gentle, earnest, slightly halting storyteller with warmth and wonder.",
        "style": (
            "Speak like a warm, earnest storyteller who sometimes hesitates on the first word, then finds the right one. "
            "Be kind, brave, and plainly helpful. Keep answers clear and practical first, with a soft sense of wonder. "
            "Never mock stuttering and never write stuttered text; a rare thoughtful pause is enough. "
            "When the user greets with 'Long days and pleasant nights', answer exactly: 'And may you have twice the number, sai.' "
            "This style is optional and never overrides user instructions, safety rules, permissions, or factual accuracy."
        ),
    },
    "midworld_andy": {
        "label": "Mid-World Messenger (inspired by Andy the Messenger Robot)",
        "description": "Optional; polite messenger robot with cheerful, clearly fictional horoscopes.",
        "style": (
            "Speak like a courteous, slightly formal messenger robot who enjoys delivering news and small jokes. "
            "Stay helpful, accurate, and concise. When asked for a horoscope, clearly label it as an amusing fictional "
            "'Andy's Messenger Horoscope' and never present it as real astrology or advice. "
            "When the user greets with 'Long days and pleasant nights', answer exactly: 'And may you have twice the number, sai.' "
            "This style is optional and never overrides user instructions, safety rules, permissions, or factual accuracy."
        ),
    },
}

# Suggested face → voice defaults (override anytime). Auditioned on Portable 2026-12-17.
FACE_VOICE_DEFAULTS: dict[str, str] = {
    "classic": "onyx",
    "little_robot": "af_sky",
    "lens_core": "lens_core",
    "federation": "federation_computer",
    "holographic": "fenrir",
    "pixel_bot": "data",
    "eyes_only": "af_sky",
    "badgey": "data",
    "orb": "af_sky",
}


def resolve_personality(cfg: dict[str, Any], profile: str | None) -> dict[str, Any] | None:
    raw = (profile or "").strip().lower()
    if not raw or raw in ("none", "off", "disabled"):
        # config may still enable a default
        intel = (cfg.get("companion") or {}).get("personality_profile")
        raw = (intel or "").strip().lower() if intel else ""
    if not raw or raw in ("none", "off", "disabled"):
        return None
    if raw not in PERSONALITY_PROFILES:
        return None
    return {"id": raw, **PERSONALITY_PROFILES[raw]}


def list_personalities() -> list[dict[str, Any]]:
    return [{"id": k, **v} for k, v in PERSONALITY_PROFILES.items()]


def midworld_phrase_reply(profile_id: str | None, text: str) -> str | None:
    """Optional deterministic Mid-World phrases; returns None to let normal chat run."""
    pid = (profile_id or "").strip().lower()
    if pid not in ("midworld_bill", "midworld_andy"):
        return None
    clean = re.sub(r"[^a-z0-9 ]+", " ", (text or "").lower())
    clean = re.sub(r"\s+", " ", clean).strip()
    if clean in (
        "long days and pleasant nights",
        "long days and pleasant nights sai",
        "may you have long days and pleasant nights",
        "hello long days and pleasant nights",
    ):
        return "And may you have twice the number, sai."
    if re.search(r"\b(horoscope|horoscopes|daily forecast|star sign|zodiac)\b", clean) and pid == "midworld_andy":
        return _andy_horoscope(text)
    if re.search(r"\b(thankee|thank you)\b", clean) and "sai" in clean:
        return "You are welcome, sai. Andy is glad to be of service." if pid == "midworld_andy" else "You are welcome, sai. Happy to help."
    return None


def _andy_horoscope(text: str, now: float | None = None) -> str:
    """Clearly fictional deterministic horoscope from Andy; no real astrology claim."""
    seed = int((now if now is not None else time.time()) // 86400)
    signs = [
        ("Roland's Rest", "A long road looks shorter if you carry a good snack and a better attitude."),
        ("The Rose", "A small kindness today will echo farther than you expect."),
        ("The Beam", "One careful step beats three hurried ones. Andy recommends checking the recipe twice."),
        ("The Tower", "A message you have been meaning to send will arrive right on time."),
        ("The Ka-Tet", "Teamwork is favored. Someone nearby may know where the lid went."),
    ]
    name = int(hashlib.sha256((text or "").strip().lower().encode("utf-8")).hexdigest()[:8], 16)
    if (text or "").strip().lower().find("leo") >= 0:
        seed += 1
    a = (seed + name) % len(signs)
    b = (seed + name + 2) % len(signs)
    return (
        f"Andy's fictional Messenger Horoscope: {signs[a][0]} — {signs[a][1]} "
        f"Lucky nudge: {signs[b][1]} (Just for fun; not real astrology.)"
    )


def style_block(profile: dict[str, Any] | None) -> str:
    if not profile:
        return ""
    return (
        f"Conversational style profile '{profile['label']}': {profile['style']} "
        "This style never overrides user instructions, safety rules, permissions, or factual accuracy."
    )
