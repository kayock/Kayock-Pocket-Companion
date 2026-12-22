"""Cable video-capability demo for Pocket Ultra's existing Look flow.

Appearance alone cannot prove that a cable carries video. This module keeps
three kinds of evidence separate for the screen and the short spoken answer:
- what Pocket can see (Portable vision + OCR label text),
- what the user has tested (explicit saved cable notes), and
- what is still unknown.

Camera frames are never stored. A saved note is the user's own test result for
the cable and setup they describe, not a claim about every identical-looking
cable.
"""
from __future__ import annotations

import re
import time
from typing import Any

from . import memory as mem

_CABLE_RE = re.compile(
    r"\b(cable|wire|lead|hdmi|displayport|thunderbolt|usb[-\s]?c)\b", re.I
)
_VIDEO_WORD_RE = re.compile(
    r"\b(video|picture|display|monitor|projector|screen|tv|television)\b", re.I
)
_TEST_STATEMENT_RE = re.compile(
    r"\b("
    r"gave me (?:a |an )?(?:picture|video|display|signal)"
    r"|video worked|picture worked|display worked"
    r"|worked (?:with|on)\b"
    r"|showed (?:a |an )?(?:picture|video|display)"
    r"|did not work|didn't work|no picture|no video|no signal|failed to work"
    r")\b",
    re.I,
)
_WATT_RE = re.compile(r"(?<![a-z0-9])([0-9OoIilL|SBZ]{1,3})\s*w\b", re.I)
_OCR_DIGIT_TRANS = str.maketrans({"O": "0", "o": "0", "I": "1", "i": "1", "l": "1", "L": "1", "|": "1", "S": "5", "s": "5", "B": "8", "Z": "2"})
_VIDEO_LABEL_RE = re.compile(
    r"\b(hdmi|displayport|thunderbolt|usb\s*4|usb4|8k|6k|4k|5k|uhd)\b", re.I
)
_SAVE_RE = re.compile(
    r"^(?:yes[,\s]+)?(?:please\s+)?(?:save|save it|save that|save the note|save this note|confirm|yes save)(?:\s+(?:it|that|the note|this note|please))?[.!]?$",
    re.I,
)
_CANCEL_RE = re.compile(
    r"^(?:no[,\s]+)?(?:cancel|don'?t save|do not save|discard|forget it|no)[.!]?$",
    re.I,
)
_OTHER_CABLE_RE = re.compile(
    r"\b(different|another|other|second|new)\s+(?:[a-z0-9-]+\s+){0,2}cable\b", re.I
)
_COLORS = (
    "black", "white", "red", "blue", "gray", "grey", "green", "yellow",
    "orange", "purple", "pink", "braided", "flat", "thin", "thick",
)


def is_cable_text(text: str) -> bool:
    return bool(_CABLE_RE.search(text or ""))


def is_cable_video_question(text: str) -> bool:
    """True when a camera question is asking about a cable and video/testing."""
    t = text or ""
    if not _CABLE_RE.search(t):
        return False
    if _TEST_STATEMENT_RE.search(t):
        return True
    if _VIDEO_WORD_RE.search(t):
        return True
    if re.search(r"\b(carry|carries|support|supports|capable|label|wattage|100w)\b", t, re.I):
        return True
    return False


def _tokens(text: str) -> set[str]:
    return set(re.findall(r"[a-z0-9']+", (text or "").lower()))


def extract_terms(text: str) -> set[str]:
    """Distinguishing cable descriptors used only for note matching."""
    raw = (text or "").lower()
    toks = _tokens(raw)
    terms: set[str] = set()
    if "short" in toks:
        terms.add("short")
    if "long" in toks:
        terms.add("long")
    for c in _COLORS:
        if c in toks:
            terms.add("grey" if c == "gray" else c)
    unmarked = "unmarked" in toks or "plain" in toks or bool(
        re.search(r"\bno\s+(?:visible\s+)?(?:label|labels|marking|markings|text)\b", raw)
    )
    marked = ("marked" in toks or "labelled" in toks or "labeled" in toks) and not unmarked
    if unmarked:
        terms.add("unmarked")
    elif marked:
        terms.add("marked")
    return terms


def _format_terms(terms: set[str], *, unmarked: bool | None = None) -> str:
    ordered: list[str] = []
    for key in ("short", "long"):
        if key in terms:
            ordered.append(key)
    for c in _COLORS:
        c2 = "grey" if c == "gray" else c
        if c2 in terms and c2 not in ordered:
            ordered.append(c2)
    if "unmarked" in terms:
        ordered.append("unmarked")
    elif "marked" in terms:
        ordered.append("marked")
    elif unmarked:
        ordered.append("unmarked")
    return " ".join(ordered)


def descriptor_from_content(content: str) -> str:
    head = (content or "").split(":", 1)[0]
    head = re.sub(r"\bcable\b", "", head, flags=re.I).strip()
    terms = extract_terms(head)
    return _format_terms(terms) or head.lower()[:60]


def extract_setup(text: str) -> str:
    raw = (text or "").strip()
    m = re.search(
        r"\b(?:with|on)\s+((?:my|the|a|an)\s+[a-z0-9][a-z0-9\s-]{1,40}?)(?=[.,!?;]|$|\s+and\b)",
        raw,
        re.I,
    )
    if not m:
        return ""
    setup = " ".join(m.group(1).split()).strip()
    return setup


def _result_phrase(test_text: str) -> str:
    low = (test_text or "").lower()
    if re.search(r"\b(did not work|didn't work|no picture|no video|no signal|failed)\b", low):
        return "video did not work"
    return "video worked"


def build_content(descriptor: str, setup: str, result: str = "video worked") -> str:
    desc = " ".join((descriptor or "").split())
    desc = re.sub(r"\bcable\b", "", desc, flags=re.I).strip() or "unmarked"
    title = desc[:1].upper() + desc[1:] + " cable"
    phrase = " ".join((result or "video worked").split())
    if setup:
        phrase += " with " + " ".join(setup.split())
    return f"{title}: {phrase}."


def make_draft(
    test_text: str = "",
    *,
    descriptor_hint: str = "",
    descriptor_terms: set[str] | None = None,
) -> dict[str, Any]:
    terms = set(descriptor_terms or set())
    terms |= extract_terms(test_text)
    terms |= extract_terms(descriptor_hint)
    if not terms:
        terms.add("unmarked")
    descriptor = _format_terms(terms, unmarked=("unmarked" in terms)) or "unmarked"
    setup = extract_setup(test_text)
    result = _result_phrase(test_text)
    content = build_content(descriptor, setup, result)
    return {
        "descriptor": descriptor,
        "setup": setup,
        "result": result,
        "content": content,
        "scope_note": "This is your test result for that cable and setup, not every identical-looking cable.",
        "confirmed": False,
    }


def _has_conflict(a: set[str], b: set[str]) -> bool:
    if ("short" in a and "long" in b) or ("long" in a and "short" in b):
        return True
    if ("unmarked" in a and "marked" in b) or ("marked" in a and "unmarked" in b):
        return True
    for c in _COLORS:
        c2 = "grey" if c == "gray" else c
        for d in _COLORS:
            d2 = "grey" if d == "gray" else d
            if c2 in a and d2 in b and c2 != d2:
                return True
    return False


def _match_note(
    notes: list[dict[str, Any]],
    question: str,
    *,
    unmarked: bool | None,
) -> tuple[dict[str, Any] | None, str]:
    """Apply a saved note only when the cable description is compatible."""
    q = question or ""
    if _OTHER_CABLE_RE.search(q):
        return None, "different_cable"
    q_terms = extract_terms(q)
    effective = set(q_terms)
    if unmarked is True:
        effective.add("unmarked")
    elif unmarked is False:
        effective.discard("unmarked")
        effective.add("marked")
    if not q_terms:
        return None, "no_reference"
    matches: list[dict[str, Any]] = []
    for note in notes:
        nterms = extract_terms(
            " ".join(
                str(note.get(k) or "")
                for k in ("descriptor", "content", "setup")
            )
        )
        if not nterms:
            nterms = {"unmarked"}
        if _has_conflict(effective, nterms):
            continue
        if nterms.issubset(effective):
            matches.append(note)
    if matches:
        matches.sort(key=lambda n: float(n.get("updated_at") or n.get("created_at") or 0), reverse=True)
        return matches[0], "matched"
    if any(_has_conflict(effective, extract_terms(str(n.get("descriptor") or n.get("content") or ""))) for n in notes):
        return None, "other_cable"
    return None, "no_match"


def _meaningful_ocr(ocr_text: str) -> str:
    """Drop punctuation/OCR noise from an unmarked cable photo.

    Tesseract can turn a connector shape into 1-2 stray letters. Keep only
    tokens that look like real text (3+ characters, or a short digit/letter mark
    such as 2m or 4K).
    """
    raw = " ".join((ocr_text or "").split())
    if not raw:
        return ""
    kept: list[str] = []
    for line in raw.split(" / "):
        tokens = re.findall(r"[A-Za-z0-9][A-Za-z0-9.+-]*[A-Za-z0-9]|[A-Za-z0-9]", line)
        good = [
            t for t in tokens
            if len(t) >= 3 or (len(t) == 2 and any(c.isdigit() for c in t) and any(c.isalpha() for c in t))
        ]
        if good:
            kept.append(" ".join(good))
    return " | ".join(kept)


def _label_evidence(ocr_text: str) -> dict[str, Any]:
    ocr = _meaningful_ocr(ocr_text)
    watt_labels: list[str] = []
    for m in _WATT_RE.finditer(ocr):
        digits = m.group(1).translate(_OCR_DIGIT_TRANS)
        if digits.isdigit():
            watts = int(digits)
            if 1 <= watts <= 400:
                watt_labels.append(f"{watts}W")
    video_labels = [m.group(0).upper() for m in _VIDEO_LABEL_RE.finditer(ocr)]
    # Keep order, remove duplicates.
    watt_labels = list(dict.fromkeys(watt_labels))
    video_labels = list(dict.fromkeys(video_labels))
    return {
        "ocr": ocr,
        "wattage_only": bool(watt_labels) and not video_labels,
        "wattage_labels": watt_labels,
        "video_labels": video_labels,
    }


def analyze_frame(
    question: str,
    vision_result: dict[str, Any],
    *,
    profile_id: str = "default",
) -> dict[str, Any]:
    """Deterministic cable interpretation from OCR + saved user test notes."""
    q = (question or "").strip()
    raw_ocr = str(vision_result.get("ocr_text") or "").strip()
    blurry = bool(vision_result.get("blurry"))
    labels = _label_evidence(raw_ocr)
    ocr = labels["ocr"]
    unmarked = not bool(ocr)

    q_terms = extract_terms(q)
    image_terms = set(q_terms)
    if unmarked:
        image_terms.add("unmarked")
    else:
        image_terms.discard("unmarked")
    descriptor = _format_terms(q_terms, unmarked=unmarked)
    if not descriptor:
        descriptor = "unmarked" if unmarked else "labeled"

    notes = mem.list_cable_notes(profile_id=profile_id)
    matched, match_reason = _match_note(notes, q, unmarked=unmarked)

    seen: list[str] = ["Cable in view (Portable vision)."]
    if labels["ocr"]:
        ocr_shown = labels["ocr"]
        if labels["wattage_labels"] and labels["wattage_labels"][0] not in ocr_shown.upper().replace(" ", ""):
            ocr_shown += f" (reads as {labels['wattage_labels'][0]})"
        seen.append("Label text read by OCR: " + ocr_shown)
    else:
        seen.append("No legible label or marking was found.")
    if blurry:
        seen.append("The image looks blurry or dim; a closer, steadier shot can help.")

    tested: list[str] = []
    unknown: list[str] = []

    is_test_statement = bool(_TEST_STATEMENT_RE.search(q))
    draft = None
    if is_test_statement:
        draft = make_draft(q, descriptor_terms=image_terms)
        tested.append("You said: " + q)
        tested.append("No note is saved until you confirm.")
        unknown.append("Other identical-looking cables: not covered by your test result.")

    if matched and not is_test_statement:
        tested.append("Your saved test result: " + matched["content"])
        tested.append("This applies only to that cable and setup, not every identical-looking cable.")
        unknown.append("Other identical-looking cables: not tested by you.")
    elif not is_test_statement:
        if match_reason == "different_cable":
            tested.append("No saved test note was applied: you referred to a different cable.")
        elif match_reason == "other_cable":
            tested.append("No saved test note matches this cable description.")
        elif match_reason == "no_reference":
            if notes:
                tested.append("A saved cable note exists, but you did not identify this cable as that one.")
            else:
                tested.append("No saved test result for this cable yet.")
        else:
            tested.append("No saved test result for this cable yet.")

    if is_test_statement:
        answer = (
            f"Should I save this note: “{draft['content']}” "
            "That is your test result for that cable and setup, not every identical-looking cable."
        )
    elif matched:
        answer = (
            f"Your saved test says: {matched['content']} "
            "That is your test result for that cable and setup, not every identical-looking cable."
        )
        if labels["wattage_only"]:
            seen.append(
                "Label also shows " + ", ".join(labels["wattage_labels"]) + " (charging rating, not video)."
            )
        unknown.append("Whether another identical-looking cable carries video.")
    elif labels["video_labels"]:
        answer = (
            "The label shows " + ", ".join(labels["video_labels"]) +
            ". That is a video label, but you have not tested this cable yet."
        )
        tested.append("No saved user test result for this cable.")
        unknown.append("Whether this specific cable actually carries video with your setup.")
    elif labels["wattage_only"]:
        watts = labels["wattage_labels"][0] if labels["wattage_labels"] else "wattage"
        answer = (
            f"I see a {watts} label. That is a charging rating, not video. "
            "Whether this cable carries video is still unknown."
        )
        unknown.append("Whether this cable carries video; the label only states charging power.")
    elif unmarked:
        answer = (
            "This cable has no visible label, so whether it carries video is unknown "
            "from appearance alone."
        )
        unknown.append("Whether this cable carries video from appearance alone.")
    else:
        answer = "I cannot tell whether this cable carries video from appearance alone."
        unknown.append("Whether this cable carries video from appearance alone.")

    if is_test_statement:
        if unmarked:
            unknown.append("Whether this cable carries video until you confirm the note.")
        elif labels["wattage_only"]:
            unknown.append("Whether this cable carries video; the label only states charging power.")

    return {
        "answer": answer,
        "seen": seen,
        "tested": tested,
        "unknown": unknown,
        "ocr_text": ocr,
        "wattage_labels": labels["wattage_labels"],
        "video_labels": labels["video_labels"],
        "unmarked": unmarked,
        "blurry": blurry,
        "descriptor": descriptor,
        "matched_note": matched if (matched and not is_test_statement) else None,
        "draft": draft,
        "scope_note": "Appearance cannot prove video support. Saved notes apply only to the cable and setup you tested.",
        "frame_retained": False,
    }


def handle_chat(
    text: str,
    *,
    profile_id: str = "default",
    conversation_id: str | None = None,
) -> dict[str, Any] | None:
    """Handle cable test statements/questions in text chat (no camera frame)."""
    t = (text or "").strip()
    low = t.lower()
    if not t:
        return None
    pending_key = f"cable_pending:{profile_id or 'default'}:{conversation_id or 'none'}"
    pending = mem.get_kv(pending_key)

    if pending and _CANCEL_RE.match(low):
        mem.delete_kv(pending_key)
        return {
            "reply": "Okay. I did not save the cable note.",
            "source": "cable",
            "source_label": "Cable note (not saved)",
            "extra": {"cable": {"answer": "Okay. I did not save the cable note.", "draft": None}},
        }
    if pending and _SAVE_RE.match(low):
        saved = mem.add_cable_note(
            content=pending["content"],
            descriptor=pending.get("descriptor") or descriptor_from_content(pending["content"]),
            setup=pending.get("setup") or "",
            result=pending.get("result") or "video worked",
            profile_id=profile_id or "default",
            source="user-test",
        )
        mem.delete_kv(pending_key)
        reply = (
            f"Saved: {saved['content']} "
            "That is your test result for that cable and setup, not every identical-looking cable."
        )
        return {
            "reply": reply,
            "source": "cable",
            "source_label": "Cable test note (saved)",
            "extra": {"cable": {"answer": reply, "matched_note": saved, "saved": True}},
        }

    if is_cable_text(t) and _TEST_STATEMENT_RE.search(t):
        draft = make_draft(t)
        mem.set_kv(pending_key, draft)
        reply = (
            f"Should I save this note: “{draft['content']}” "
            "Say “save it” to save, or “cancel” to discard. "
            "It will be your test result for that cable and setup."
        )
        return {
            "reply": reply,
            "source": "cable",
            "source_label": "Cable note (awaiting confirmation)",
            "extra": {"cable": {"answer": reply, "draft": draft}},
        }

    if is_cable_text(t) and _VIDEO_WORD_RE.search(t) and not _TEST_STATEMENT_RE.search(t):
        notes = mem.list_cable_notes(profile_id=profile_id or "default")
        matched, reason = _match_note(notes, t, unmarked=None)
        if matched:
            reply = (
                f"Your saved test note says: {matched['content']} "
                "That is your test result for that cable and setup, not a claim about every identical-looking cable."
            )
            return {
                "reply": reply,
                "source": "cable",
                "source_label": "Cable note (your test result)",
                "extra": {
                    "cable": {
                        "answer": reply,
                        "seen": ["No camera frame was sent; this answer uses your saved note."],
                        "tested": ["Your saved test result: " + matched["content"]],
                        "unknown": ["Other identical-looking cables were not tested by you."],
                        "matched_note": matched,
                        "unmarked": None,
                        "frame_retained": False,
                    }
                },
            }
        if reason == "different_cable":
            reply = (
                "I will not apply the short unmarked cable note to a different cable. "
                "I do not have a test result for that one, and appearance alone cannot tell."
            )
        else:
            reply = (
                "I do not have a saved test result for that cable. "
                "Appearance alone cannot tell whether a cable carries video."
            )
        return {
            "reply": reply,
            "source": "cable",
            "source_label": "Cable check (no camera frame)",
            "extra": {
                "cable": {
                    "answer": reply,
                    "seen": ["No camera frame was sent; this answer uses saved notes only."],
                    "tested": ["No matching saved test result applied."],
                    "unknown": ["Whether that cable carries video."],
                    "matched_note": None,
                    "unmarked": None,
                    "frame_retained": False,
                }
            },
        }
    return None
