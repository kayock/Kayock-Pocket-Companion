"""Pocket Companion 2.3 — Smart Awareness room learning + scene normalization.

Privacy model
-------------
- Room records store only a short numeric feature signature (coarse luminance /
  color layout computed transiently in the browser), user-confirmed room name,
  tags and scene labels. No camera frames, images, audio or face templates are
  stored here.
- Scene recognition calls the existing LAN vision worker through
  ``vis.analyze`` only. No inference model is loaded on Station, nothing is sent
  to a cloud provider, and no frame is written to disk or memory.
- These helpers never identify a person by appearance. The prompt explicitly
  forbids identity/face/age/gender inference. Unfamiliar rooms stay unnamed
  until the user confirms visual examples; matching is conservative and
  requires supported evidence.
"""

from __future__ import annotations

import json
import math
import re
import sqlite3
import threading
import time
import uuid
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .config import DATA_DIR

DB_PATH = DATA_DIR / "companion.db"
_lock = threading.RLock()
_initialized: set[str] = set()

AWARENESS_SCENES = (
    "food",
    "drink",
    "toast",
    "popcorn",
    "workspace",
    "book",
    "instrument",
    "pet",
    "celebration",
    "unknown",
)

SCENE_ALIASES = {
    "food": "food", "eating": "food", "meal": "food", "hamburger": "food", "burger": "food", "snack": "food", "cooking": "food", "fruit": "food",
    "drink": "drink", "drinking": "drink", "beverage": "drink", "coffee": "drink", "tea": "drink", "water": "drink", "cup": "drink",
    "toast": "toast", "raised_glass": "toast", "raised glass": "toast", "glass": "toast", "cheers": "toast", "wine": "toast",
    "popcorn": "popcorn",
    "workspace": "workspace", "desk": "workspace", "computer": "workspace", "laptop": "workspace", "office": "workspace", "working": "workspace", "study": "workspace",
    "book": "book", "reading": "book", "notebook": "book",
    "instrument": "instrument", "music": "instrument", "guitar": "instrument", "piano": "instrument", "violin": "instrument",
    "pet": "pet", "cat": "pet", "dog": "pet", "animal": "pet", "puppy": "pet", "kitten": "pet",
    "celebration": "celebration", "party": "celebration", "birthday": "celebration", "cake": "celebration", "birthday cake": "celebration",
    "unknown": "unknown", "unsure": "unknown", "none": "unknown", "": "unknown", "null": "unknown",
}

AWARENESS_SCENE_PROMPT = (
    "You are the scene reader for a privacy-first desktop companion. Look at this single camera frame "
    "and classify only the visible scene or activity into exactly one of: food, drink, toast, popcorn, "
    "workspace, book, instrument, pet, celebration, unknown. "
    "Rules: identify only objects and activities. NEVER identify a person, face, name, age, gender, "
    "ethnicity, emotion of a person, or any identity. Ignore people; classify the surrounding scene/objects. "
    "'toast' means a raised glass for a toast or clinking glasses. 'food' means visible food, a plate, or eating. "
    "'celebration' means cake, party decorations, balloons, or obvious celebration. "
    "If the frame is unclear, dim, or you are not confident, return unknown. "
    "Return ONLY compact JSON with keys: scene, confidence (0 to 1), evidence (short visual clue, max 12 words). "
    "Example: {\"scene\":\"food\",\"confidence\":0.82,\"evidence\":\"plate with burger and fries\"}. "
    "Do not return any other keys. Do not identify anyone."
)

MAX_FEATURES = 32
MIN_FEATURES = 4
MAX_EXAMPLES = 24
ROOM_MIN_SAMPLES = 2
ROOM_MIN_SIMILARITY = 0.84
ROOM_LOW_LIGHT_SIMILARITY = 0.9


# ---------------------------------------------------------------------------
# DB helpers
# ---------------------------------------------------------------------------

def _connect() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(DB_PATH), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA busy_timeout=4000")
    return conn


def _ensure() -> None:
    key = str(DB_PATH)
    if key in _initialized:
        return
    with _lock:
        if key in _initialized:
            return
        conn = _connect()
        try:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS awareness_rooms (
                    id TEXT PRIMARY KEY,
                    profile_id TEXT NOT NULL,
                    name TEXT NOT NULL,
                    tags_json TEXT NOT NULL DEFAULT '[]',
                    scene_tags_json TEXT NOT NULL DEFAULT '[]',
                    examples_json TEXT NOT NULL DEFAULT '[]',
                    features_json TEXT NOT NULL DEFAULT '[]',
                    examples_count INTEGER NOT NULL DEFAULT 0,
                    created_at REAL NOT NULL,
                    updated_at REAL NOT NULL,
                    last_matched_at REAL NOT NULL DEFAULT 0
                );
                CREATE INDEX IF NOT EXISTS idx_awareness_rooms_profile
                    ON awareness_rooms(profile_id);
                """
            )
            conn.commit()
        finally:
            conn.close()
        _initialized.add(key)


def init_db() -> None:
    _ensure()


# ---------------------------------------------------------------------------
# Validation
# ---------------------------------------------------------------------------

def _clean_profile(profile_id: Any) -> str:
    p = re.sub(r"[^a-zA-Z0-9_.-]", "", str(profile_id or "default"))[:48]
    return p or "default"


def _clean_name(name: Any) -> str:
    n = re.sub(r"\s+", " ", str(name or "")).strip()[:48]
    return n


def _clean_tags(raw: Any) -> list[str]:
    if raw is None:
        return []
    if isinstance(raw, str):
        parts = re.split(r"[,;]", raw)
    elif isinstance(raw, (list, tuple)):
        parts = list(raw)
    else:
        raise ValueError("tags must be a list or comma-separated text")
    out: list[str] = []
    for item in parts:
        t = re.sub(r"[^a-z0-9 _-]", "", str(item or "").lower()).strip()[:24]
        if t and t not in out:
            out.append(t)
    return out[:10]


def _clean_features(raw: Any) -> list[float]:
    if not isinstance(raw, (list, tuple)):
        raise ValueError("features must be a numeric list (no images or text)")
    if len(raw) < MIN_FEATURES or len(raw) > MAX_FEATURES:
        raise ValueError(f"features must contain {MIN_FEATURES}-{MAX_FEATURES} numbers")
    out: list[float] = []
    for v in raw:
        if isinstance(v, bool) or not isinstance(v, (int, float)):
            raise ValueError("features must contain only finite numbers (no raw image data)")
        f = float(v)
        if not math.isfinite(f) or abs(f) > 1e4:
            raise ValueError("features contain a non-finite or out-of-range number")
        out.append(round(f, 5))
    return out


def _clean_scene(raw: Any) -> str:
    key = str(raw or "").strip().lower().replace("-", "_")
    if key in SCENE_ALIASES:
        return SCENE_ALIASES[key]
    key2 = key.replace("_", " ")
    if key2 in SCENE_ALIASES:
        return SCENE_ALIASES[key2]
    for alias, scene in SCENE_ALIASES.items():
        if alias and alias not in ("none", "unknown", "null") and alias in key:
            return scene
    return "unknown"


def _mean_features(vectors: list[list[float]]) -> list[float]:
    if not vectors:
        return []
    n = len(vectors)
    return [round(sum(v[i] for v in vectors) / n, 5) for i in range(len(vectors[0]))]


# ---------------------------------------------------------------------------
# Room store
# ---------------------------------------------------------------------------

def _row_to_room(row: sqlite3.Row) -> dict[str, Any]:
    tags = []
    scene_tags = []
    examples = []
    features = []
    try:
        tags = json.loads(row["tags_json"] or "[]")
    except Exception:
        tags = []
    try:
        scene_tags = json.loads(row["scene_tags_json"] or "[]")
    except Exception:
        scene_tags = []
    try:
        examples = json.loads(row["examples_json"] or "[]")
    except Exception:
        examples = []
    try:
        features = json.loads(row["features_json"] or "[]")
    except Exception:
        features = []
    # Privacy: never expose anything but numeric signatures and labels.
    safe_examples = []
    for ex in examples if isinstance(examples, list) else []:
        if not isinstance(ex, dict):
            continue
        safe_examples.append({
            "features": ex.get("features") if isinstance(ex.get("features"), list) else [],
            "scene": _clean_scene(ex.get("scene")),
            "confidence": ex.get("confidence", 0),
            "low_light": bool(ex.get("low_light")),
            "at": ex.get("at", 0),
        })
    return {
        "id": row["id"],
        "profile_id": row["profile_id"],
        "name": row["name"],
        "tags": tags if isinstance(tags, list) else [],
        "scene_tags": scene_tags if isinstance(scene_tags, list) else [],
        "features": features,
        "examples": safe_examples,
        "examples_count": int(row["examples_count"] or 0),
        "sample_count": int(row["examples_count"] or 0),
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
        "last_matched_at": row["last_matched_at"],
        "stores_images": False,
        "raw_frames_stored": 0,
    }


def list_rooms(profile_id: str = "default") -> dict[str, Any]:
    _ensure()
    prof = _clean_profile(profile_id)
    with _lock:
        conn = _connect()
        try:
            rows = conn.execute(
                "SELECT * FROM awareness_rooms WHERE profile_id=? ORDER BY updated_at DESC",
                (prof,),
            ).fetchall()
            return {
                "ok": True,
                "profile_id": prof,
                "rooms": [_row_to_room(r) for r in rows],
                "count": len(rows),
                "stores_images": False,
            }
        finally:
            conn.close()


def get_room(room_id: str, profile_id: str = "default") -> dict[str, Any] | None:
    _ensure()
    prof = _clean_profile(profile_id)
    with _lock:
        conn = _connect()
        try:
            row = conn.execute(
                "SELECT * FROM awareness_rooms WHERE id=? AND profile_id=?",
                (room_id, prof),
            ).fetchone()
            return _row_to_room(row) if row else None
        finally:
            conn.close()


def save_room(
    profile_id: str,
    name: str,
    features: Any,
    scene: str = "unknown",
    confidence: float = 0.0,
    tags: Any = None,
    low_light: bool = False,
    now: float | None = None,
) -> dict[str, Any]:
    """Create a room or add a confirmed visual example to an existing room.

    Only a compact numeric signature is stored. Caller must have captured the
    example from the live camera transiently; no image bytes are accepted here.
    """
    _ensure()
    prof = _clean_profile(profile_id)
    nm = _clean_name(name)
    if not nm:
        raise ValueError("room name is required")
    feat = _clean_features(features)
    clean_scene = _clean_scene(scene)
    clean_tags = _clean_tags(tags)
    try:
        conf = max(0.0, min(1.0, float(confidence)))
    except Exception:
        conf = 0.0
    ts = float(now if now is not None else time.time())
    with _lock:
        conn = _connect()
        try:
            existing = conn.execute(
                "SELECT * FROM awareness_rooms WHERE profile_id=? AND lower(name)=lower(?)",
                (prof, nm),
            ).fetchone()
            if existing:
                row = _row_to_room(existing)
                old_features = row["features"]
                if old_features and len(old_features) != len(feat):
                    # Different signature layout: restart examples rather than mix.
                    examples = []
                else:
                    examples = list(row["examples"])
                examples.append({
                    "features": feat,
                    "scene": clean_scene,
                    "confidence": round(conf, 3),
                    "low_light": bool(low_light),
                    "at": ts,
                })
                examples = examples[-MAX_EXAMPLES:]
                mean = _mean_features([e["features"] for e in examples])
                scene_tags = sorted(set(row["scene_tags"]) | ({clean_scene} if clean_scene != "unknown" else set()))
                merged_tags = row["tags"] if clean_tags == [] else clean_tags
                conn.execute(
                    """UPDATE awareness_rooms SET tags_json=?, scene_tags_json=?, examples_json=?,
                       features_json=?, examples_count=?, updated_at=? WHERE id=?""",
                    (
                        json.dumps(merged_tags),
                        json.dumps(scene_tags),
                        json.dumps(examples),
                        json.dumps(mean),
                        len(examples),
                        ts,
                        row["id"],
                    ),
                )
                conn.commit()
                rid = row["id"]
            else:
                rid = "room-" + uuid.uuid4().hex[:12]
                examples = [{
                    "features": feat,
                    "scene": clean_scene,
                    "confidence": round(conf, 3),
                    "low_light": bool(low_light),
                    "at": ts,
                }]
                scene_tags = [clean_scene] if clean_scene != "unknown" else []
                conn.execute(
                    """INSERT INTO awareness_rooms
                       (id, profile_id, name, tags_json, scene_tags_json, examples_json,
                        features_json, examples_count, created_at, updated_at, last_matched_at)
                       VALUES (?,?,?,?,?,?,?,?,?,?,0)""",
                    (
                        rid,
                        prof,
                        nm,
                        json.dumps(clean_tags),
                        json.dumps(scene_tags),
                        json.dumps(examples),
                        json.dumps(feat),
                        len(examples),
                        ts,
                        ts,
                    ),
                )
                conn.commit()
            saved = get_room(rid, prof)
            return {
                "ok": True,
                "room": saved,
                "stores_images": False,
                "raw_frames_stored": 0,
                "note": "Saved only a lightweight numeric signature and your labels. No camera frame was stored.",
            }
        except sqlite3.Error:
            conn.rollback()
            raise
        finally:
            conn.close()


def update_room(
    room_id: str,
    profile_id: str = "default",
    name: str | None = None,
    tags: Any = None,
    now: float | None = None,
) -> dict[str, Any]:
    _ensure()
    prof = _clean_profile(profile_id)
    ts = float(now if now is not None else time.time())
    with _lock:
        conn = _connect()
        try:
            row = conn.execute(
                "SELECT * FROM awareness_rooms WHERE id=? AND profile_id=?",
                (room_id, prof),
            ).fetchone()
            if not row:
                raise KeyError("room not found")
            cur = _row_to_room(row)
            new_name = _clean_name(name) if name is not None else cur["name"]
            if not new_name:
                raise ValueError("room name is required")
            new_tags = _clean_tags(tags) if tags is not None else cur["tags"]
            dup = conn.execute(
                "SELECT id FROM awareness_rooms WHERE profile_id=? AND lower(name)=lower(?) AND id<>?",
                (prof, new_name, room_id),
            ).fetchone()
            if dup:
                raise ValueError("another room already has that name")
            conn.execute(
                "UPDATE awareness_rooms SET name=?, tags_json=?, updated_at=? WHERE id=?",
                (new_name, json.dumps(new_tags), ts, room_id),
            )
            conn.commit()
        finally:
            conn.close()
    saved = get_room(room_id, prof)
    return {"ok": True, "room": saved}


def delete_room(room_id: str, profile_id: str = "default") -> dict[str, Any]:
    _ensure()
    prof = _clean_profile(profile_id)
    with _lock:
        conn = _connect()
        try:
            cur = conn.execute(
                "DELETE FROM awareness_rooms WHERE id=? AND profile_id=?",
                (room_id, prof),
            )
            conn.commit()
            if cur.rowcount == 0:
                raise KeyError("room not found")
            return {"ok": True, "deleted": room_id, "forgotten": True}
        finally:
            conn.close()


def clear_room_examples(room_id: str, profile_id: str = "default") -> dict[str, Any]:
    _ensure()
    prof = _clean_profile(profile_id)
    with _lock:
        conn = _connect()
        try:
            row = conn.execute(
                "SELECT id FROM awareness_rooms WHERE id=? AND profile_id=?",
                (room_id, prof),
            ).fetchone()
            if not row:
                raise KeyError("room not found")
            conn.execute(
                "UPDATE awareness_rooms SET examples_json='[]', features_json='[]', examples_count=0, updated_at=? WHERE id=?",
                (time.time(), room_id),
            )
            conn.commit()
        finally:
            conn.close()
    return {"ok": True, "room": get_room(room_id, prof), "examples_cleared": True}


# ---------------------------------------------------------------------------
# Room matching (conservative; requires evidence from confirmed examples)
# ---------------------------------------------------------------------------

def _similarity(a: list[float], b: list[float]) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    sq = 0.0
    for x, y in zip(a, b):
        d = float(x) - float(y)
        sq += d * d
    rms = math.sqrt(sq / len(a))
    rms_sim = max(0.0, min(1.0, 1.0 - rms * 1.6))
    dot = sum(float(x) * float(y) for x, y in zip(a, b))
    na = math.sqrt(sum(float(x) * float(x) for x in a))
    nb = math.sqrt(sum(float(y) * float(y) for y in b))
    cos = max(0.0, min(1.0, dot / (na * nb))) if na > 0 and nb > 0 else 0.0
    return (rms_sim + cos) / 2.0


def match_room(
    profile_id: str,
    features: Any,
    scene: str = "unknown",
    low_light: bool = False,
    now: float | None = None,
) -> dict[str, Any]:
    """Match features to a learned room only with enough confirmed evidence."""
    _ensure()
    prof = _clean_profile(profile_id)
    try:
        feat = _clean_features(features)
    except ValueError as e:
        return {"ok": True, "room": None, "score": 0.0, "reason": "invalid_features", "detail": str(e), "threshold": ROOM_MIN_SIMILARITY}
    clean_scene = _clean_scene(scene)
    threshold = ROOM_LOW_LIGHT_SIMILARITY if low_light else ROOM_MIN_SIMILARITY
    rooms = list_rooms(prof)["rooms"]
    if not rooms:
        return {"ok": True, "room": None, "score": 0.0, "reason": "no_rooms", "threshold": threshold}
    best: dict[str, Any] | None = None
    best_score = 0.0
    saw_few = False
    saw_scene_mismatch = False
    for room in rooms:
        if room["examples_count"] < ROOM_MIN_SAMPLES or not room["features"]:
            saw_few = True
            continue
        if len(room["features"]) != len(feat):
            continue
        sim = _similarity(room["features"], feat)
        tags = room.get("scene_tags") or []
        scene_ok = (not tags) or clean_scene == "unknown" or clean_scene in tags
        if not scene_ok:
            saw_scene_mismatch = True
            continue
        if sim > best_score:
            best_score = sim
            best = room
    if best and best_score >= threshold:
        # Track last matched time (not sensitive; metadata only).
        with _lock:
            conn = _connect()
            try:
                conn.execute(
                    "UPDATE awareness_rooms SET last_matched_at=? WHERE id=?",
                    (float(now if now is not None else time.time()), best["id"]),
                )
                conn.commit()
            finally:
                conn.close()
        return {
            "ok": True,
            "room": best,
            "score": round(best_score, 3),
            "reason": "matched",
            "threshold": threshold,
            "supported_by_examples": best["examples_count"],
            "stores_images": False,
        }
    reason = "too_few_examples" if saw_few else ("scene_mismatch" if saw_scene_mismatch else "low_similarity")
    return {
        "ok": True,
        "room": None,
        "score": round(best_score, 3),
        "reason": reason,
        "threshold": threshold,
        "candidate_score": round(best_score, 3),
        "note": "No familiar room recognized. Pocket does not guess unfamiliar rooms.",
    }


# ---------------------------------------------------------------------------
# Scene answer normalization
# ---------------------------------------------------------------------------

def _extract_json_object(answer: str) -> dict[str, Any] | None:
    text = str(answer or "").strip()
    if not text:
        return None
    text = re.sub(r"^```(?:json)?\s*", "", text)
    text = re.sub(r"\s*```$", "", text)
    # Find the first balanced-looking JSON object.
    start = text.find("{")
    end = text.rfind("}")
    if start >= 0 and end > start:
        candidate = text[start : end + 1]
        try:
            obj = json.loads(candidate)
            if isinstance(obj, dict):
                return obj
        except Exception:
            pass
    # Direct JSON without braces? Try parsing the whole string.
    try:
        obj = json.loads(text)
        if isinstance(obj, dict):
            return obj
    except Exception:
        pass
    return None


def _coerce_confidence(value: Any, raw_text: str) -> float:
    if isinstance(value, str) and "%" in value:
        m = re.search(r"(\d+(?:\.\d+)?)", value)
        if m:
            return max(0.0, min(1.0, float(m.group(1)) / 100.0))
    try:
        f = float(value)
    except Exception:
        f = 0.0
    if f > 1.0 and f <= 100.0:
        f = f / 100.0
    return max(0.0, min(1.0, f))


def normalize_scene_result(res: dict[str, Any] | None, local: dict[str, Any] | None = None) -> dict[str, Any]:
    """Turn raw LAN vision answer into a structured, privacy-safe observation.

    Identity-like keys from the model are ignored. No frame is retained.
    """
    r = res if isinstance(res, dict) else {}
    lo = local if isinstance(local, dict) else {}
    answer = str(r.get("answer") or "")
    obj = _extract_json_object(answer)
    if obj is None:
        # Only an explicit single-word-ish scene phrase is accepted, with low
        # confidence; everything else stays unknown.
        m = re.search(r"\b(food|drink|toast|popcorn|workspace|book|instrument|pet|celebration|unknown|unsure)\b", answer.lower())
        if m:
            scene = _clean_scene(m.group(1))
            confidence = 0.42 if scene != "unknown" else 0.1
            evidence_text = answer.strip()[:120]
        else:
            scene = "unknown"
            confidence = 0.0
            evidence_text = ""
    else:
        scene = _clean_scene(obj.get("scene") if obj.get("scene") is not None else obj.get("activity"))
        confidence = _coerce_confidence(obj.get("confidence"), answer)
        evidence_raw = obj.get("evidence") or obj.get("detail") or ""
        evidence_text = re.sub(r"[^\w\s.,'/-]", "", str(evidence_raw))[:120].strip()
        # Identity-shaped keys are discarded (never stored or returned). Only a
        # whitelisted scene/confidence/evidence shape leaves this function.
        # If the evidence text itself tries to assert an identity, drop it.
        if re.search(r"\b(identity|person_id|face_id|ethnicity|gender|is a man|is a woman)\b", evidence_text, re.I):
            evidence_text = ""
        # Remove any attempted person reference from the free-text clue.
        evidence_text = re.sub(r"\b(person|people|man|woman|boy|girl|child|face)\b", "", evidence_text, flags=re.I)
        evidence_text = re.sub(r"\s+", " ", evidence_text).strip()
    blurry = bool(r.get("blurry"))
    uncertain = bool(r.get("uncertain"))
    low_light = bool(lo.get("low_light"))
    if scene == "unknown":
        confidence = min(confidence, 0.25)
    if low_light:
        confidence *= 0.65
    if lo.get("noisy"):
        confidence *= 0.9
    if blurry:
        confidence *= 0.72
        evidence_text = (evidence_text + " (blurry)").strip()
    if uncertain:
        confidence *= 0.8
    confidence = round(max(0.0, min(1.0, confidence)), 3)
    return {
        "ok": True,
        "scene": scene,
        "confidence": confidence,
        "raw_confidence": _coerce_confidence(obj.get("confidence"), answer) if obj else 0.0,
        "evidence": evidence_text,
        "low_light": low_light,
        "blurry": blurry,
        "uncertain": uncertain or scene == "unknown",
        "parsed": obj is not None,
        "model": str(r.get("model") or "")[:80],
        "worker": str(r.get("worker") or "")[:80],
        "source": "lan_vision_worker",
        "lan_only": True,
        "station_inference": False,
        "cloud_upload": False,
        "frame_retained": False,
        "saved": False,
        "identifies_people": False,
    }


# ---------------------------------------------------------------------------
# API models + router
# ---------------------------------------------------------------------------

class RoomIn(BaseModel):
    profile_id: str = Field(default="default", max_length=64)
    name: str = Field(min_length=1, max_length=48)
    features: list[float]
    scene: str = Field(default="unknown", max_length=32)
    confidence: float = 0.0
    tags: list[str] | str | None = None
    low_light: bool = False


class RoomPatch(BaseModel):
    profile_id: str = "default"
    name: str | None = None
    tags: list[str] | str | None = None


class MatchIn(BaseModel):
    profile_id: str = "default"
    features: list[float]
    scene: str = "unknown"
    low_light: bool = False


def create_router(require_chat_auth, require_admin) -> APIRouter:
    r = APIRouter()

    @r.get("/api/awareness/status")
    async def awareness_meta() -> dict[str, Any]:
        return {
            "ok": True,
            "engine_version": "2.3.0-rc2",
            "scenes": list(AWARENESS_SCENES),
            "room_matching": {
                "min_confirmed_examples": ROOM_MIN_SAMPLES,
                "min_similarity": ROOM_MIN_SIMILARITY,
                "low_light_min_similarity": ROOM_LOW_LIGHT_SIMILARITY,
                "recognizes_unfamiliar_rooms": False,
            },
            "privacy": {
                "opt_in": True,
                "stores_images": False,
                "raw_frames_stored": False,
                "cloud_upload": False,
                "station_inference": False,
                "vision_path": "existing LAN vision worker via vis.analyze only",
                "identifies_people": False,
                "face_recognition": False,
                "room_records": "numeric feature signature + user labels only",
                "frame_retained": False,
            },
        }

    @r.get("/api/awareness/rooms")
    async def awareness_rooms(profile_id: str = "default") -> dict[str, Any]:
        return list_rooms(profile_id)

    @r.post("/api/awareness/rooms")
    async def awareness_room_save(body: RoomIn, _: None = Depends(require_chat_auth)) -> dict[str, Any]:
        try:
            return save_room(
                body.profile_id,
                body.name,
                body.features,
                scene=body.scene,
                confidence=body.confidence,
                tags=body.tags,
                low_light=body.low_light,
            )
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e))

    @r.patch("/api/awareness/rooms/{room_id}")
    async def awareness_room_patch(room_id: str, body: RoomPatch, _: None = Depends(require_chat_auth)) -> dict[str, Any]:
        if body.name is not None and len(body.name) > 48:
            raise HTTPException(status_code=400, detail="room name is too long")
        try:
            return update_room(room_id, body.profile_id, name=body.name, tags=body.tags)
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e))
        except KeyError as e:
            raise HTTPException(status_code=404, detail=str(e).strip("'")) from e

    @r.delete("/api/awareness/rooms/{room_id}")
    async def awareness_room_delete(room_id: str, profile_id: str = "default", _: None = Depends(require_chat_auth)) -> dict[str, Any]:
        try:
            return delete_room(room_id, profile_id)
        except KeyError as e:
            raise HTTPException(status_code=404, detail=str(e).strip("'")) from e

    @r.delete("/api/awareness/rooms/{room_id}/examples")
    async def awareness_room_examples_clear(room_id: str, profile_id: str = "default", _: None = Depends(require_chat_auth)) -> dict[str, Any]:
        try:
            return clear_room_examples(room_id, profile_id)
        except KeyError as e:
            raise HTTPException(status_code=404, detail=str(e).strip("'")) from e

    @r.post("/api/awareness/rooms/match")
    async def awareness_room_match(body: MatchIn) -> dict[str, Any]:
        return match_room(body.profile_id, body.features, scene=body.scene, low_light=body.low_light)

    return r
