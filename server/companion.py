"""Pocket Companion 2.1 — practical local-first companion features.

Additive SQLite tables and declarative APIs:
- structured conversation digests with source references
- consented memory proposals, conflict resolution, continuity butler
- teachable skills (versioned + tested), allowlisted routines with receipts
- timers, walkthrough/task progress, notes, flashcards with spaced repetition
- device handoff codes, presence and single active-speaker lease
- Briefing 2.0 data with honest source status
- two-snapshot Compare Observations (transient images)

All functions are local and deterministic unless a caller explicitly invokes a
configured remote LAN provider. No arbitrary scripts are executed from model or
routine output.
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import re
import secrets
import sqlite3
import string
import time
import uuid
from datetime import datetime
from typing import Any
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, File, Form, Header, HTTPException, Request, UploadFile
from pydantic import BaseModel, Field

from . import memory as mem
from . import vision as vis

# Allowlisted declarative routine actions. No shell / arbitrary code / model output.
ROUTINE_ACTIONS: dict[str, dict[str, Any]] = {
    "say": {"consequential": False, "fields": ("text",)},
    "briefing": {"consequential": False, "fields": ()},
    "open_tool": {"consequential": False, "fields": ("tool",)},
    "play_game": {"consequential": False, "fields": ("game",)},
    "flashcards": {"consequential": False, "fields": ("deck",)},
    "remind": {"consequential": True, "fields": ("text", "in_seconds")},
    "timer": {"consequential": True, "fields": ("label", "seconds", "kind")},
    "focus": {"consequential": True, "fields": ("minutes",)},
    "note": {"consequential": True, "fields": ("content",)},
    "continuity": {"consequential": True, "fields": ("title", "next_step")},
    "handoff": {"consequential": True, "fields": ("conversation_id",)},
}
TEACH_KINDS = {"process", "pronunciation", "household_routine", "game_rule"}
_action_ready_paths: set[str] = set()


def _now() -> float:
    return time.time()


def _ensure(conn: sqlite3.Connection) -> None:
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS conversation_digests (
            conv_id TEXT PRIMARY KEY,
            profile_id TEXT NOT NULL DEFAULT 'default',
            summary TEXT NOT NULL DEFAULT '',
            entities_json TEXT NOT NULL DEFAULT '[]',
            decisions_json TEXT NOT NULL DEFAULT '[]',
            preferences_json TEXT NOT NULL DEFAULT '[]',
            open_tasks_json TEXT NOT NULL DEFAULT '[]',
            open_questions_json TEXT NOT NULL DEFAULT '[]',
            source_refs_json TEXT NOT NULL DEFAULT '[]',
            updated_at REAL NOT NULL
        );
        CREATE TABLE IF NOT EXISTS memory_proposals (
            id TEXT PRIMARY KEY,
            profile_id TEXT NOT NULL DEFAULT 'default',
            content TEXT NOT NULL,
            subject TEXT NOT NULL DEFAULT 'user',
            reason TEXT NOT NULL DEFAULT '',
            status TEXT NOT NULL DEFAULT 'proposed',
            source TEXT NOT NULL DEFAULT 'proposal',
            conversation_id TEXT,
            created_at REAL NOT NULL,
            decided_at REAL
        );
        CREATE TABLE IF NOT EXISTS memory_conflicts (
            id TEXT PRIMARY KEY,
            profile_id TEXT NOT NULL DEFAULT 'default',
            existing_fact_id TEXT,
            proposed_fact_id TEXT,
            existing_content TEXT NOT NULL DEFAULT '',
            proposed_content TEXT NOT NULL DEFAULT '',
            status TEXT NOT NULL DEFAULT 'open',
            created_at REAL NOT NULL,
            resolved_at REAL,
            resolution_note TEXT NOT NULL DEFAULT ''
        );
        CREATE TABLE IF NOT EXISTS continuity_items (
            id TEXT PRIMARY KEY,
            profile_id TEXT NOT NULL DEFAULT 'default',
            conversation_id TEXT,
            project TEXT NOT NULL DEFAULT 'general',
            title TEXT NOT NULL,
            where_stopped TEXT NOT NULL DEFAULT '',
            next_step TEXT NOT NULL DEFAULT '',
            status TEXT NOT NULL DEFAULT 'open',
            snooze_until REAL,
            source_ref TEXT NOT NULL DEFAULT '',
            created_at REAL NOT NULL,
            updated_at REAL NOT NULL
        );
        CREATE TABLE IF NOT EXISTS teachable_skills (
            id TEXT PRIMARY KEY,
            profile_id TEXT NOT NULL DEFAULT 'default',
            name TEXT NOT NULL,
            kind TEXT NOT NULL DEFAULT 'process',
            content TEXT NOT NULL,
            version INTEGER NOT NULL DEFAULT 1,
            enabled INTEGER NOT NULL DEFAULT 1,
            tests_json TEXT NOT NULL DEFAULT '[]',
            source TEXT NOT NULL DEFAULT 'user',
            created_at REAL NOT NULL,
            updated_at REAL NOT NULL
        );
        CREATE TABLE IF NOT EXISTS teachable_skill_versions (
            id TEXT PRIMARY KEY,
            skill_id TEXT NOT NULL,
            version INTEGER NOT NULL,
            content TEXT NOT NULL,
            created_at REAL NOT NULL
        );
        CREATE TABLE IF NOT EXISTS routines (
            id TEXT PRIMARY KEY,
            profile_id TEXT NOT NULL DEFAULT 'default',
            name TEXT NOT NULL,
            triggers_json TEXT NOT NULL DEFAULT '[]',
            actions_json TEXT NOT NULL DEFAULT '[]',
            enabled INTEGER NOT NULL DEFAULT 1,
            created_at REAL NOT NULL,
            updated_at REAL NOT NULL
        );
        CREATE TABLE IF NOT EXISTS routine_runs (
            id TEXT PRIMARY KEY,
            routine_id TEXT,
            profile_id TEXT NOT NULL DEFAULT 'default',
            device_id TEXT,
            status TEXT NOT NULL DEFAULT 'completed',
            steps_json TEXT NOT NULL DEFAULT '[]',
            receipt TEXT NOT NULL DEFAULT '',
            started_at REAL NOT NULL,
            finished_at REAL NOT NULL
        );
        CREATE TABLE IF NOT EXISTS timers (
            id TEXT PRIMARY KEY,
            profile_id TEXT NOT NULL DEFAULT 'default',
            device_id TEXT,
            label TEXT NOT NULL,
            kind TEXT NOT NULL DEFAULT 'timer',
            duration_sec REAL NOT NULL,
            due_at REAL NOT NULL,
            status TEXT NOT NULL DEFAULT 'active',
            fired_at REAL,
            steps_json TEXT NOT NULL DEFAULT '[]',
            created_at REAL NOT NULL,
            updated_at REAL NOT NULL
        );
        CREATE TABLE IF NOT EXISTS task_progress (
            id TEXT PRIMARY KEY,
            profile_id TEXT NOT NULL DEFAULT 'default',
            title TEXT NOT NULL,
            steps_json TEXT NOT NULL DEFAULT '[]',
            step_index INTEGER NOT NULL DEFAULT 0,
            last_verified_step TEXT NOT NULL DEFAULT '',
            status TEXT NOT NULL DEFAULT 'active',
            updated_at REAL NOT NULL,
            created_at REAL NOT NULL
        );
        CREATE TABLE IF NOT EXISTS notes (
            id TEXT PRIMARY KEY,
            profile_id TEXT NOT NULL DEFAULT 'default',
            device_id TEXT,
            client_id TEXT,
            content TEXT NOT NULL,
            created_at REAL NOT NULL,
            updated_at REAL NOT NULL
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_notes_client
            ON notes(profile_id, client_id) WHERE client_id IS NOT NULL;
        CREATE TABLE IF NOT EXISTS flashcards (
            id TEXT PRIMARY KEY,
            profile_id TEXT NOT NULL DEFAULT 'default',
            deck TEXT NOT NULL DEFAULT 'default',
            subject TEXT NOT NULL DEFAULT '',
            front TEXT NOT NULL,
            back TEXT NOT NULL,
            ease REAL NOT NULL DEFAULT 2.5,
            interval_days REAL NOT NULL DEFAULT 0,
            due_at REAL NOT NULL,
            reps INTEGER NOT NULL DEFAULT 0,
            lapses INTEGER NOT NULL DEFAULT 0,
            created_at REAL NOT NULL,
            updated_at REAL NOT NULL
        );
        CREATE TABLE IF NOT EXISTS flashcard_log (
            id TEXT PRIMARY KEY,
            card_id TEXT NOT NULL,
            grade TEXT NOT NULL,
            reviewed_at REAL NOT NULL,
            due_at REAL NOT NULL
        );
        CREATE TABLE IF NOT EXISTS handoff_codes (
            code TEXT PRIMARY KEY,
            conversation_id TEXT NOT NULL,
            profile_id TEXT NOT NULL DEFAULT 'default',
            from_device TEXT,
            created_at REAL NOT NULL,
            expires_at REAL NOT NULL,
            accepted_by TEXT,
            accepted_at REAL,
            status TEXT NOT NULL DEFAULT 'active'
        );
        CREATE TABLE IF NOT EXISTS device_presence (
            device_id TEXT PRIMARY KEY,
            profile_id TEXT NOT NULL DEFAULT 'default',
            label TEXT NOT NULL DEFAULT '',
            conversation_id TEXT,
            active_speaker INTEGER NOT NULL DEFAULT 0,
            last_seen REAL NOT NULL,
            updated_at REAL NOT NULL
        );
        CREATE TABLE IF NOT EXISTS bridge_receipts (
            id TEXT PRIMARY KEY,
            direction TEXT NOT NULL DEFAULT 'outbound',
            action TEXT NOT NULL DEFAULT 'speak',
            request_id TEXT,
            text TEXT NOT NULL DEFAULT '',
            result_status TEXT NOT NULL DEFAULT 'sent',
            detail TEXT NOT NULL DEFAULT '',
            created_at REAL NOT NULL
        );
        CREATE TABLE IF NOT EXISTS coop_rooms (
            code TEXT PRIMARY KEY,
            game TEXT NOT NULL,
            profile_id TEXT NOT NULL DEFAULT 'default',
            host_device TEXT NOT NULL,
            state_json TEXT NOT NULL DEFAULT '{}',
            version INTEGER NOT NULL DEFAULT 0,
            created_at REAL NOT NULL,
            updated_at REAL NOT NULL
        );
        CREATE TABLE IF NOT EXISTS coop_members (
            room_code TEXT NOT NULL,
            device_id TEXT NOT NULL,
            label TEXT NOT NULL DEFAULT '',
            score INTEGER NOT NULL DEFAULT 0,
            joined_at REAL NOT NULL,
            last_seen REAL NOT NULL,
            PRIMARY KEY(room_code, device_id)
        );
        CREATE TABLE IF NOT EXISTS coop_actions (
            room_code TEXT NOT NULL,
            idem_key TEXT NOT NULL,
            device_id TEXT NOT NULL,
            result_json TEXT NOT NULL,
            created_at REAL NOT NULL,
            PRIMARY KEY(room_code, idem_key)
        );
        """
    )


def _conn() -> sqlite3.Connection:
    conn = mem._connect()
    key = str(getattr(mem, "DB_PATH", ""))
    if key not in _action_ready_paths:
        _ensure(conn)
        _action_ready_paths.add(key)
    else:
        # Cheap existence check supports a DB file reset at the same path in tests/dev.
        try:
            conn.execute("SELECT 1 FROM continuity_items LIMIT 1")
        except sqlite3.OperationalError:
            _ensure(conn)
    return conn


def _q(sql: str, params: tuple = ()) -> list[dict]:
    conn = _conn()
    try:
        return [dict(r) for r in conn.execute(sql, params).fetchall()]
    finally:
        conn.close()


def _one(sql: str, params: tuple = ()) -> dict | None:
    rows = _q(sql, params)
    return rows[0] if rows else None


def _exec(sql: str, params: tuple = ()) -> int:
    with mem._lock:
        conn = _conn()
        try:
            cur = conn.execute(sql, params)
            conn.commit()
            return cur.rowcount
        finally:
            conn.close()


def _profile(v: str | None) -> str:
    return (v or "default").strip() or "default"


def _loads(raw: Any, default: Any) -> Any:
    if isinstance(raw, (list, dict)):
        return raw
    try:
        out = json.loads(raw) if raw else default
    except (TypeError, ValueError):
        return default
    return out if isinstance(out, type(default)) else default


# ---------- structured conversation digest ----------

_PREF_RE = re.compile(r"\b(?:i|we)\s+(?:prefer|like|love|hate|usually|always|never|favou?rite)\b", re.I)
_DECISION_RE = re.compile(r"\b(?:decided|decision is|we(?:'ll| will) use|let(?:'s| us) go with|i(?:'ll| will) use|chose|choose)\b", re.I)
_TASK_RE = re.compile(r"\b(?:todo|to-do|need to|have to|still need to|next step|follow up|remember to|working on|project)\b", re.I)
_ENTITY_STOP = {"I", "The", "This", "That", "There", "What", "When", "Where", "Who", "Why", "How", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday", "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"}


def _sentences(text: str) -> list[str]:
    parts = re.split(r"(?<=[.!?])\s+|\n+", (text or "").strip())
    return [re.sub(r"\s+", " ", p).strip() for p in parts if p and p.strip()]


def _extract_digest(turns: list[dict]) -> dict[str, Any]:
    prefs: list[str] = []
    decisions: list[str] = []
    tasks: list[str] = []
    questions: list[str] = []
    entities: list[str] = []
    refs: list[dict[str, Any]] = []
    seen_e: set[str] = set()
    for t in turns[-160:]:
        text = (t.get("content") or "").strip()
        role = t.get("role")
        if not text:
            continue
        refs.append({"id": t.get("id"), "role": role, "created_at": t.get("created_at")})
        for s in _sentences(text):
            low = s.lower()
            if role == "user" and _PREF_RE.search(s):
                prefs.append(s[:220])
            if _DECISION_RE.search(s) and role in ("user", "assistant"):
                decisions.append(s[:220])
            if _TASK_RE.search(s) and role == "user":
                tasks.append(s[:220])
            if role == "user" and s.endswith("?"):
                questions.append(s[:220])
        for m in re.finditer(r"\b[A-Z][A-Za-z0-9_-]{2,}\b", text):
            tok = m.group(0)
            if tok not in _ENTITY_STOP and tok.lower() not in seen_e:
                seen_e.add(tok.lower())
                entities.append(tok)
    def dedupe(items: list[str], n: int = 8) -> list[str]:
        out: list[str] = []
        seen: set[str] = set()
        for x in items:
            k = x.lower()
            if k not in seen:
                seen.add(k)
                out.append(x)
        return out[-n:]
    prefs, decisions, tasks, questions = dedupe(prefs), dedupe(decisions), dedupe(tasks), dedupe(questions)
    entities = list(dict.fromkeys(entities))[-16:]
    lines = []
    if entities:
        lines.append("Entities: " + ", ".join(entities[:10]))
    for label, items in (("Decisions", decisions), ("Preferences", prefs), ("Open tasks", tasks), ("Open questions", questions)):
        if items:
            lines.append(label + ": " + " | ".join(items[-4:]))
    return {
        "entities": entities,
        "decisions": decisions,
        "preferences": prefs,
        "open_tasks": tasks,
        "open_questions": questions,
        "source_refs": refs[-24:],
        "summary": "\n".join(lines)[:2000],
    }


def update_digest(conv_id: str) -> dict | None:
    conv = mem.get_conversation(conv_id)
    if not conv:
        return None
    turns = mem.conversation_turns(conv_id, include_errors=False)
    d = _extract_digest(turns)
    now = _now()
    prof = conv.get("profile_id") or "default"
    with mem._lock:
        conn = _conn()
        try:
            conn.execute(
                """INSERT INTO conversation_digests
                   (conv_id,profile_id,summary,entities_json,decisions_json,preferences_json,
                    open_tasks_json,open_questions_json,source_refs_json,updated_at)
                   VALUES(?,?,?,?,?,?,?,?,?,?)
                   ON CONFLICT(conv_id) DO UPDATE SET
                     profile_id=excluded.profile_id, summary=excluded.summary,
                     entities_json=excluded.entities_json, decisions_json=excluded.decisions_json,
                     preferences_json=excluded.preferences_json, open_tasks_json=excluded.open_tasks_json,
                     open_questions_json=excluded.open_questions_json,
                     source_refs_json=excluded.source_refs_json, updated_at=excluded.updated_at""",
                (
                    conv_id, prof, d["summary"], json.dumps(d["entities"]), json.dumps(d["decisions"]),
                    json.dumps(d["preferences"]), json.dumps(d["open_tasks"]),
                    json.dumps(d["open_questions"]), json.dumps(d["source_refs"]), now,
                ),
            )
            conn.commit()
        finally:
            conn.close()
    return get_digest(conv_id)


def get_digest(conv_id: str) -> dict | None:
    row = _one("SELECT * FROM conversation_digests WHERE conv_id=?", (conv_id,))
    if not row:
        return None
    return {
        "conversation_id": row["conv_id"],
        "profile_id": row["profile_id"],
        "summary": row["summary"],
        "entities": _loads(row["entities_json"], []),
        "decisions": _loads(row["decisions_json"], []),
        "preferences": _loads(row["preferences_json"], []),
        "open_tasks": _loads(row["open_tasks_json"], []),
        "open_questions": _loads(row["open_questions_json"], []),
        "source_refs": _loads(row["source_refs_json"], []),
        "updated_at": row["updated_at"],
    }


def propagate_fact_change(profile_id: str | None, old_content: str | None) -> int:
    """Scrub corrected/forgotten fact text from derived summaries and continuity."""
    needle = (old_content or "").strip()
    if not needle:
        return 0
    prof = _profile(profile_id)
    changed = 0
    with mem._lock:
        conn = _conn()
        try:
            # Rolling conversation summaries
            rows = conn.execute(
                "SELECT id, summary FROM conversations WHERE profile_id=? AND summary LIKE ?",
                (prof, "%" + needle + "%"),
            ).fetchall()
            for r in rows:
                s = (r["summary"] or "").replace(needle, "[removed]")
                conn.execute("UPDATE conversations SET summary=? WHERE id=?", (s, r["id"]))
                changed += 1
            # Structured digests (text and JSON arrays)
            drows = conn.execute(
                "SELECT * FROM conversation_digests WHERE profile_id=?", (prof,)
            ).fetchall()
            for r in drows:
                any_change = False
                summary = r["summary"] or ""
                if needle.lower() in summary.lower():
                    summary = re.sub(re.escape(needle), "[removed]", summary, flags=re.I)
                    any_change = True
                updates: dict[str, str] = {"summary": summary}
                for col in ("entities_json", "decisions_json", "preferences_json", "open_tasks_json", "open_questions_json"):
                    arr = _loads(r[col], [])
                    new_arr = [x for x in arr if needle.lower() not in str(x).lower()]
                    if len(new_arr) != len(arr):
                        any_change = True
                        updates[col] = json.dumps(new_arr)
                if any_change:
                    sets = ", ".join(f"{k}=?" for k in updates)
                    conn.execute(
                        f"UPDATE conversation_digests SET {sets}, updated_at=? WHERE conv_id=?",
                        (*updates.values(), _now(), r["conv_id"]),
                    )
                    changed += 1
            # Continuity items and open proposals referencing removed text
            crows = conn.execute(
                "SELECT id, title, where_stopped, next_step FROM continuity_items WHERE profile_id=?",
                (prof,),
            ).fetchall()
            for r in crows:
                fields = {k: (r[k] or "") for k in ("title", "where_stopped", "next_step")}
                if any(needle.lower() in v.lower() for v in fields.values()):
                    fields = {k: re.sub(re.escape(needle), "[removed]", v, flags=re.I) for k, v in fields.items()}
                    conn.execute(
                        "UPDATE continuity_items SET title=?, where_stopped=?, next_step=?, updated_at=? WHERE id=?",
                        (fields["title"], fields["where_stopped"], fields["next_step"], _now(), r["id"]),
                    )
                    changed += 1
            conn.execute(
                "UPDATE memory_proposals SET status='superseded', decided_at=? WHERE profile_id=? AND status='proposed' AND lower(content) LIKE ?",
                (_now(), prof, "%" + needle.lower() + "%"),
            )
            conn.commit()
        finally:
            conn.close()
    return changed


# ---------- memory proposals / conflicts ----------

def propose_memory(content: str, *, profile_id: str = "default", subject: str = "user", reason: str = "user-proposed", source: str = "proposal", conversation_id: str | None = None) -> dict:
    text = (content or "").strip()
    if not text:
        raise ValueError("content required")
    prof = _profile(profile_id)
    existing = _one(
        "SELECT * FROM memory_proposals WHERE profile_id=? AND lower(content)=? AND status IN ('proposed','accepted') ORDER BY created_at DESC",
        (prof, text.lower()),
    )
    if existing:
        return _proposal_dict(existing) | {"duplicate": True}
    pid = str(uuid.uuid4())
    now = _now()
    _exec(
        """INSERT INTO memory_proposals(id,profile_id,content,subject,reason,status,source,conversation_id,created_at)
           VALUES(?,?,?,?,?,?,?,?,?)""",
        (pid, prof, text, subject or "user", reason, "proposed", source, conversation_id, now),
    )
    return _proposal_dict(_one("SELECT * FROM memory_proposals WHERE id=?", (pid,)) or {})


def _proposal_dict(r: dict) -> dict:
    return {
        "id": r.get("id"), "profile_id": r.get("profile_id", "default"), "content": r.get("content", ""),
        "subject": r.get("subject", "user"), "reason": r.get("reason", ""), "status": r.get("status", "proposed"),
        "source": r.get("source", "proposal"), "conversation_id": r.get("conversation_id"),
        "created_at": r.get("created_at"), "decided_at": r.get("decided_at"),
    }


def list_proposals(profile_id: str | None = None, status: str | None = None) -> list[dict]:
    clauses, params = [], []
    if profile_id:
        clauses.append("profile_id=?")
        params.append(_profile(profile_id))
    if status:
        clauses.append("status=?")
        params.append(status)
    where = ("WHERE " + " AND ".join(clauses)) if clauses else ""
    return [_proposal_dict(r) for r in _q(f"SELECT * FROM memory_proposals {where} ORDER BY created_at DESC LIMIT 100", tuple(params))]


def decide_proposal(pid: str, accept: bool, profile_id: str | None = None) -> dict | None:
    row = _one("SELECT * FROM memory_proposals WHERE id=?", (pid,))
    if not row:
        return None
    if profile_id and row["profile_id"] != _profile(profile_id):
        return None
    if row["status"] != "proposed":
        out = _proposal_dict(row) | {"already_decided": True}
        if row["status"] == "accepted" and row.get("fact_id"):
            out["fact_id"] = row.get("fact_id")
        return out
    now = _now()
    if not accept:
        _exec("UPDATE memory_proposals SET status='rejected', decided_at=? WHERE id=?", (now, pid))
        return _proposal_dict(_one("SELECT * FROM memory_proposals WHERE id=?", (pid,)) or {})
    if not mem.memory_enabled():
        return _proposal_dict(row) | {"accepted": False, "error": "memory is off"}
    fact = mem.add_fact(
        row["content"], subject=row["subject"], source=f"consent-proposal:{row['id']}",
        profile_id=row["profile_id"], conversation_id=row.get("conversation_id"),
    )
    conflict = detect_conflict(fact, row["profile_id"])
    _exec("UPDATE memory_proposals SET status='accepted', decided_at=? WHERE id=?", (now, pid))
    return _proposal_dict(_one("SELECT * FROM memory_proposals WHERE id=?", (pid,)) or {}) | {
        "accepted": True, "fact": fact, "conflict": conflict,
    }


def maybe_propose_memory(text: str, *, profile_id: str = "default", conversation_id: str | None = None) -> dict | None:
    """Create a consent proposal for durable preference patterns; never saves a fact."""
    if not mem.memory_enabled():
        return None
    t = (text or "").strip()
    if not t or t.endswith("?"):
        return None
    low = t.lower()
    if re.match(r"^(remember that |remember: |please remember )", low):
        return None
    if re.match(r"^(keep in mind|note that|i prefer|i like|i love|i always|my favou?rite|i usually)\b", low):
        if len(t) < 6:
            return None
        return propose_memory(t[:300], profile_id=profile_id, reason="conversation-preference", source="auto-proposal", conversation_id=conversation_id)
    return None


_SIG_STOP = {"the", "a", "an", "and", "or", "is", "are", "to", "of", "in", "on", "for", "my", "i", "user", "that", "this", "it", "at", "with", "am", "be"}


def _sig_tokens(text: str) -> set[str]:
    return {w for w in re.findall(r"[a-z0-9']+", (text or "").lower()) if len(w) > 1 and w not in _SIG_STOP}


def detect_conflict(fact: dict, profile_id: str | None = None) -> dict | None:
    prof = _profile(profile_id or fact.get("profile_id"))
    new_tokens = _sig_tokens(fact.get("content") or "")
    if len(new_tokens) < 2:
        return None
    for other in mem.list_facts(limit=200, profile_id=prof):
        if other["id"] == fact.get("id"):
            continue
        oc = other["content"].strip().lower()
        nc = (fact.get("content") or "").strip().lower()
        if oc == nc:
            continue
        ot = _sig_tokens(oc)
        overlap = new_tokens & ot
        # Conflict heuristic: shared subject/frame tokens plus differing value tokens.
        if len(overlap) >= 2 and (new_tokens ^ ot):
            existing = _one(
                "SELECT * FROM memory_conflicts WHERE profile_id=? AND existing_fact_id=? AND proposed_fact_id=? AND status='open'",
                (prof, other["id"], fact["id"]),
            )
            if existing:
                return _conflict_dict(existing)
            cid = str(uuid.uuid4())
            _exec(
                """INSERT INTO memory_conflicts(id,profile_id,existing_fact_id,proposed_fact_id,existing_content,proposed_content,status,created_at)
                   VALUES(?,?,?,?,?,?,?,?)""",
                (cid, prof, other["id"], fact["id"], other["content"], fact["content"], "open", _now()),
            )
            return _conflict_dict(_one("SELECT * FROM memory_conflicts WHERE id=?", (cid,)) or {})
    return None


def _conflict_dict(r: dict) -> dict:
    return {
        "id": r.get("id"), "profile_id": r.get("profile_id", "default"),
        "existing_fact_id": r.get("existing_fact_id"), "proposed_fact_id": r.get("proposed_fact_id"),
        "existing_content": r.get("existing_content", ""), "proposed_content": r.get("proposed_content", ""),
        "status": r.get("status", "open"), "created_at": r.get("created_at"),
        "resolved_at": r.get("resolved_at"), "resolution_note": r.get("resolution_note", ""),
    }


def list_conflicts(profile_id: str | None = None, status: str | None = None) -> list[dict]:
    clauses, params = [], []
    if profile_id:
        clauses.append("profile_id=?")
        params.append(_profile(profile_id))
    if status:
        clauses.append("status=?")
        params.append(status)
    where = ("WHERE " + " AND ".join(clauses)) if clauses else ""
    return [_conflict_dict(r) for r in _q(f"SELECT * FROM memory_conflicts {where} ORDER BY created_at DESC LIMIT 100", tuple(params))]


def resolve_conflict(cid: str, resolution: str, profile_id: str | None = None, note: str = "") -> dict | None:
    row = _one("SELECT * FROM memory_conflicts WHERE id=?", (cid,))
    if not row:
        return None
    if profile_id and row["profile_id"] != _profile(profile_id):
        return None
    action = (resolution or "").strip().lower()
    if action not in ("keep_existing", "use_proposed", "merge"):
        raise ValueError("resolution must be keep_existing, use_proposed, or merge")
    if action == "keep_existing":
        if row.get("proposed_fact_id"):
            mem.delete_fact(row["proposed_fact_id"])
    elif action == "use_proposed":
        if row.get("existing_fact_id") and row.get("proposed_fact_id"):
            mem.update_fact(row["existing_fact_id"], content=row["proposed_content"])
            mem.delete_fact(row["proposed_fact_id"])
    else:
        if row.get("existing_fact_id") and row.get("proposed_fact_id"):
            merged = row["existing_content"].rstrip(". ") + " / " + row["proposed_content"].strip()
            mem.update_fact(row["existing_fact_id"], content=merged)
            mem.delete_fact(row["proposed_fact_id"])
    _exec(
        "UPDATE memory_conflicts SET status=?, resolved_at=?, resolution_note=? WHERE id=?",
        (action, _now(), note[:300], cid),
    )
    return _conflict_dict(_one("SELECT * FROM memory_conflicts WHERE id=?", (cid,)) or {})


# ---------- continuity butler ----------

def add_continuity(*, profile_id: str = "default", conversation_id: str | None = None, project: str = "general", title: str = "", where_stopped: str = "", next_step: str = "", source_ref: str = "") -> dict:
    prof = _profile(profile_id)
    if conversation_id:
        conv = mem.get_conversation(conversation_id)
        if not conv:
            raise ValueError("conversation not found")
        if (conv.get("profile_id") or "default") != prof:
            raise ValueError("conversation belongs to another profile")
        turns = mem.conversation_turns(conversation_id, include_errors=False, limit=8)
        if not where_stopped and turns:
            last = turns[-1]
            where_stopped = f"{last['role']}: {last['content'][:240]}"
            source_ref = source_ref or str(last.get("id") or "")
        if not title:
            title = conv.get("title") or _short_text(where_stopped or "Open loop", 70)
    if not title:
        raise ValueError("title required")
    cid = str(uuid.uuid4())
    now = _now()
    _exec(
        """INSERT INTO continuity_items(id,profile_id,conversation_id,project,title,where_stopped,next_step,status,source_ref,created_at,updated_at)
           VALUES(?,?,?,?,?,?,?,?,?,?,?)""",
        (cid, prof, conversation_id, (project or "general")[:80], title[:160], where_stopped[:800], next_step[:500], "open", source_ref, now, now),
    )
    return get_continuity(cid) or {}


def _short_text(t: str, n: int) -> str:
    t = " ".join((t or "").split())
    return t if len(t) <= n else t[: n - 1] + "…"


def get_continuity(cid: str) -> dict | None:
    row = _one("SELECT * FROM continuity_items WHERE id=?", (cid,))
    if not row:
        return None
    return dict(row) | {"snoozed": bool(row.get("snooze_until") and row["snooze_until"] > _now())}


def list_continuity(profile_id: str | None = None, status: str | None = None) -> list[dict]:
    clauses, params = [], []
    if profile_id:
        clauses.append("profile_id=?")
        params.append(_profile(profile_id))
    if status:
        clauses.append("status=?")
        params.append(status)
    where = ("WHERE " + " AND ".join(clauses)) if clauses else ""
    rows = _q(f"SELECT * FROM continuity_items {where} ORDER BY updated_at DESC LIMIT 100", tuple(params))
    now = _now()
    # Snoozed items become open again after their snooze time.
    out = []
    for r in rows:
        if r["status"] == "snoozed" and r.get("snooze_until") and r["snooze_until"] <= now:
            _exec("UPDATE continuity_items SET status='open', snooze_until=NULL, updated_at=? WHERE id=?", (now, r["id"]))
            r["status"], r["snooze_until"] = "open", None
        out.append(dict(r) | {"snoozed": bool(r.get("snooze_until") and r["snooze_until"] > now)})
    return out


def update_continuity(cid: str, *, action: str | None = None, snooze_minutes: float = 60, next_step: str | None = None, title: str | None = None, project: str | None = None, profile_id: str | None = None) -> dict | None:
    row = get_continuity(cid)
    if not row:
        return None
    if profile_id and row["profile_id"] != _profile(profile_id):
        return None
    status = row["status"]
    snooze_until = row.get("snooze_until")
    if action:
        a = action.strip().lower()
        if a in ("dismiss", "dismissed"):
            status, snooze_until = "dismissed", None
        elif a in ("complete", "done", "completed"):
            status, snooze_until = "done", None
        elif a == "snooze":
            status = "snoozed"
            snooze_until = _now() + max(1.0, float(snooze_minutes)) * 60.0
        elif a in ("reopen", "open"):
            status, snooze_until = "open", None
        else:
            raise ValueError("action must be dismiss, snooze, complete, or reopen")
    _exec(
        "UPDATE continuity_items SET title=?, project=?, next_step=?, status=?, snooze_until=?, updated_at=? WHERE id=?",
        (
            title[:160] if title is not None else row["title"],
            project[:80] if project is not None else row["project"],
            next_step[:500] if next_step is not None else row["next_step"],
            status, snooze_until, _now(), cid,
        ),
    )
    return get_continuity(cid)


def quiet_hours(cfg: dict[str, Any] | None = None, now: float | None = None) -> bool:
    comp = (cfg or {}).get("companion") or {}
    try:
        a = int(comp.get("quiet_hours_start") if comp.get("quiet_hours_start") is not None else 22)
        b = int(comp.get("quiet_hours_end") if comp.get("quiet_hours_end") is not None else 7)
        tzname = comp.get("timezone") or ""
        dt = datetime.fromtimestamp(now if now is not None else _now(), ZoneInfo(tzname)) if tzname else datetime.fromtimestamp(now if now is not None else _now())
        hour = dt.hour
        return (a <= hour < b) if a < b else ((hour >= a or hour < b) if a != b else False)
    except Exception:
        return False


def due_continuity(cfg: dict[str, Any], profile_id: str | None = None, *, force: bool = False) -> list[dict]:
    comp = (cfg or {}).get("companion") or {}
    if not comp.get("continuity_enabled", True):
        return []
    if comp.get("proactive_enabled", True) is False and not force:
        return []
    if quiet_hours(cfg) and not force:
        return []
    return [c for c in list_continuity(profile_id, "open") if c["status"] == "open"]


# ---------- teachable skills ----------

def _validate_teach(kind: str, name: str, content: str) -> dict:
    k = (kind or "").strip().lower().replace(" ", "_")
    if k not in TEACH_KINDS:
        raise ValueError("kind must be process, pronunciation, household_routine, or game_rule")
    name = (name or "").strip()
    content = (content or "").strip()
    checks: list[dict[str, Any]] = []
    checks.append({"name": "name_present", "passed": bool(name and len(name) <= 120)})
    checks.append({"name": "content_present", "passed": bool(content and len(content) <= 4000)})
    if k == "pronunciation":
        # A useful pronunciation entry must include syllable breaks or a sound hint.
        has_marker = bool(re.search(r"[-·•/]|\[|\]|\(|sounds like|rhymes with|stress", content, re.I))
        checks.append({"name": "pronunciation_hint", "passed": has_marker or len(content.split()) >= 2})
    else:
        steps = [s for s in re.split(r"\n+|;\s*|\s*->\s*|\d+[.)]\s+|,\s+|(?<=[.!?])\s+", content) if s.strip()]
        checks.append({"name": "two_or_more_steps", "passed": len(steps) >= 2})
        checks.append({"name": "bounded_length", "passed": 1 <= len(content) <= 4000})
    return {
        "kind": k,
        "checks": checks,
        "passed": all(c["passed"] for c in checks),
        "content_chars": len(content),
    }


def _skill_dict(r: dict) -> dict:
    return {
        "id": r.get("id"), "profile_id": r.get("profile_id", "default"), "name": r.get("name", ""),
        "kind": r.get("kind", "process"), "content": r.get("content", ""), "version": r.get("version", 1),
        "enabled": bool(r.get("enabled", 1)), "tests": _loads(r.get("tests_json"), []),
        "source": r.get("source", "user"), "created_at": r.get("created_at"), "updated_at": r.get("updated_at"),
    }


def teach_skill(*, name: str, content: str, kind: str = "process", profile_id: str = "default", source: str = "user", enabled: bool = True) -> dict:
    prof = _profile(profile_id)
    result = _validate_teach(kind, name, content)
    k = result["kind"]
    existing = _one(
        "SELECT * FROM teachable_skills WHERE profile_id=? AND lower(name)=? ORDER BY updated_at DESC",
        (prof, name.strip().lower()),
    )
    now = _now()
    if existing:
        new_version = int(existing["version"] or 1) + 1
        _exec(
            "INSERT INTO teachable_skill_versions(id,skill_id,version,content,created_at) VALUES(?,?,?,?,?)",
            (str(uuid.uuid4()), existing["id"], existing["version"], existing["content"], now),
        )
        _exec(
            """UPDATE teachable_skills SET kind=?, content=?, version=?, enabled=?, tests_json=?, source=?, updated_at=? WHERE id=?""",
            (k, content.strip(), new_version, 1 if enabled else 0, json.dumps(result["checks"]), source, now, existing["id"]),
        )
        sid = existing["id"]
    else:
        sid = str(uuid.uuid4())
        _exec(
            """INSERT INTO teachable_skills(id,profile_id,name,kind,content,version,enabled,tests_json,source,created_at,updated_at)
               VALUES(?,?,?,?,?,?,?,?,?,?,?)""",
            (sid, prof, name.strip()[:120], k, content.strip()[:4000], 1, 1 if enabled else 0, json.dumps(result["checks"]), source, now, now),
        )
    return _skill_dict(_one("SELECT * FROM teachable_skills WHERE id=?", (sid,)) or {}) | {"test_result": result}


def list_skills(profile_id: str | None = None) -> list[dict]:
    if profile_id:
        rows = _q("SELECT * FROM teachable_skills WHERE profile_id=? ORDER BY updated_at DESC LIMIT 100", (_profile(profile_id),))
    else:
        rows = _q("SELECT * FROM teachable_skills ORDER BY updated_at DESC LIMIT 100")
    return [_skill_dict(r) for r in rows]


def get_skill(sid: str) -> dict | None:
    row = _one("SELECT * FROM teachable_skills WHERE id=?", (sid,))
    return _skill_dict(row) if row else None


def test_skill(sid: str, profile_id: str | None = None) -> dict | None:
    row = _one("SELECT * FROM teachable_skills WHERE id=?", (sid,))
    if not row or (profile_id and row["profile_id"] != _profile(profile_id)):
        return None
    result = _validate_teach(row["kind"], row["name"], row["content"])
    _exec("UPDATE teachable_skills SET tests_json=?, updated_at=? WHERE id=?", (json.dumps(result["checks"]), _now(), sid))
    return {"skill": get_skill(sid), "test_result": result}


def skill_versions(sid: str) -> list[dict]:
    rows = _q("SELECT * FROM teachable_skill_versions WHERE skill_id=? ORDER BY version ASC", (sid,))
    cur = get_skill(sid)
    out = [dict(r) for r in rows]
    if cur:
        out.append({"skill_id": sid, "version": cur["version"], "content": cur["content"], "current": True})
    return out


def teach_prompt_block(profile_id: str | None, query: str = "", max_chars: int = 900) -> str:
    skills = [s for s in list_skills(profile_id) if s["enabled"]]
    if not skills:
        return ""
    q = set(w for w in re.findall(r"[a-z0-9]+", (query or "").lower()) if len(w) > 2)
    ranked = sorted(skills, key=lambda s: -len(q & set(re.findall(r"[a-z0-9]+", (s["name"] + " " + s["content"]).lower()))))
    lines = ["User-taught skills (versioned; follow these instructions when relevant):"]
    for s in ranked[:5]:
        lines.append(f"- {s['name']} [{s['kind']} v{s['version']}]: {_short_text(s['content'], 260)}")
    return "\n".join(lines)[:max_chars]


# ---------- routines ----------

def _routine_dict(r: dict) -> dict:
    actions = _loads(r.get("actions_json"), [])
    triggers = _loads(r.get("triggers_json"), [])
    consequential = any(ROUTINE_ACTIONS.get((a or {}).get("type"), {}).get("consequential") for a in actions)
    return {
        "id": r.get("id"), "profile_id": r.get("profile_id", "default"), "name": r.get("name", ""),
        "triggers": triggers, "actions": actions, "enabled": bool(r.get("enabled", 1)),
        "consequential": consequential, "created_at": r.get("created_at"), "updated_at": r.get("updated_at"),
    }


def validate_routine_actions(actions: Any) -> list[dict]:
    if not isinstance(actions, list) or not actions:
        raise ValueError("actions must be a non-empty list")
    if len(actions) > 20:
        raise ValueError("too many actions (max 20)")
    clean: list[dict] = []
    for i, a in enumerate(actions):
        if not isinstance(a, dict):
            raise ValueError(f"action {i} must be an object")
        typ = str(a.get("type") or "").strip().lower()
        if typ not in ROUTINE_ACTIONS:
            raise ValueError(f"action {i}: '{typ}' is not allowlisted")
        spec = ROUTINE_ACTIONS[typ]
        item: dict[str, Any] = {"type": typ}
        for f in spec["fields"]:
            if f in a:
                item[f] = a[f]
        if typ == "say" and not str(item.get("text") or "").strip():
            raise ValueError("say requires text")
        if typ == "remind":
            if not str(item.get("text") or "").strip():
                raise ValueError("remind requires text")
            item["in_seconds"] = max(1.0, min(float(item.get("in_seconds") or 60), 30 * 86400))
        if typ == "timer":
            item["label"] = str(item.get("label") or "Timer")[:120]
            item["seconds"] = max(0.05, min(float(item.get("seconds") or 60), 24 * 3600))
            item["kind"] = str(item.get("kind") or "timer")
        if typ == "focus":
            item["minutes"] = max(1.0, min(float(item.get("minutes") or 25), 240))
        if typ == "note" and not str(item.get("content") or "").strip():
            raise ValueError("note requires content")
        if typ == "continuity" and not str(item.get("title") or "").strip():
            raise ValueError("continuity requires title")
        if typ == "handoff" and not str(item.get("conversation_id") or "").strip():
            raise ValueError("handoff requires conversation_id")
        clean.append(item)
    return clean


def save_routine(*, rid: str | None = None, name: str, triggers: list[str] | None = None, actions: list[dict] | None = None, profile_id: str = "default", enabled: bool = True) -> dict:
    prof = _profile(profile_id)
    name = (name or "").strip()
    if not name or len(name) > 120:
        raise ValueError("routine name is required (max 120 chars)")
    clean_actions = validate_routine_actions(actions)
    clean_triggers = [str(t).strip().lower()[:160] for t in (triggers or []) if str(t).strip()][:12]
    now = _now()
    if rid:
        cur = _one("SELECT * FROM routines WHERE id=?", (rid,))
        if not cur:
            raise KeyError("routine not found")
        if profile_id and cur["profile_id"] != prof:
            raise PermissionError("routine belongs to another profile")
        _exec(
            "UPDATE routines SET name=?, triggers_json=?, actions_json=?, enabled=?, updated_at=? WHERE id=?",
            (name, json.dumps(clean_triggers), json.dumps(clean_actions), 1 if enabled else 0, now, rid),
        )
    else:
        rid = str(uuid.uuid4())
        _exec(
            """INSERT INTO routines(id,profile_id,name,triggers_json,actions_json,enabled,created_at,updated_at)
               VALUES(?,?,?,?,?,?,?,?)""",
            (rid, prof, name, json.dumps(clean_triggers), json.dumps(clean_actions), 1 if enabled else 0, now, now),
        )
    return _routine_dict(_one("SELECT * FROM routines WHERE id=?", (rid,)) or {})


def list_routines(profile_id: str | None = None) -> list[dict]:
    rows = _q("SELECT * FROM routines WHERE profile_id=? ORDER BY updated_at DESC LIMIT 100", (_profile(profile_id),)) if profile_id else _q("SELECT * FROM routines ORDER BY updated_at DESC LIMIT 100")
    return [_routine_dict(r) for r in rows]


def preview_routine(r: dict) -> dict:
    steps = []
    for i, a in enumerate(r["actions"]):
        typ = a["type"]
        desc = {
            "say": f"Say: {a.get('text')}",
            "briefing": "Read Briefing 2.0",
            "open_tool": f"Open tool: {a.get('tool')}",
            "play_game": f"Start game: {a.get('game')}",
            "flashcards": f"Open flashcards deck: {a.get('deck') or 'default'}",
            "remind": f"Create reminder in {a.get('in_seconds')}s: {a.get('text')}",
            "timer": f"Start {a.get('kind', 'timer')} timer '{a.get('label')}' for {a.get('seconds')}s",
            "focus": f"Start focus timer for {a.get('minutes')} minutes",
            "note": f"Save note: {_short_text(str(a.get('content')), 80)}",
            "continuity": f"Track open loop '{a.get('title')}'",
            "handoff": f"Create handoff code for conversation {a.get('conversation_id')}",
        }.get(typ, typ)
        steps.append({"index": i, "type": typ, "consequential": bool(ROUTINE_ACTIONS[typ]["consequential"]), "description": desc})
    return {
        "routine_id": r["id"], "name": r["name"], "profile_id": r["profile_id"],
        "triggers": r["triggers"], "steps": steps, "needs_confirmation": r["consequential"],
        "no_arbitrary_scripts": True,
    }


def execute_routine(rid: str, *, confirmed: bool = False, device_id: str | None = None, profile_id: str | None = None) -> dict:
    row = _one("SELECT * FROM routines WHERE id=?", (rid,))
    if not row:
        raise KeyError("routine not found")
    r = _routine_dict(row)
    if profile_id and r["profile_id"] != _profile(profile_id):
        raise PermissionError("routine belongs to another profile")
    if not r["enabled"]:
        raise ValueError("routine is disabled")
    prev = preview_routine(r)
    if r["consequential"] and not confirmed:
        return {"ok": False, "status": "needs_confirmation", "preview": prev, "receipt": f"Confirmation required before running '{r['name']}'."}
    started = _now()
    steps_out: list[dict] = []
    ok_all = True
    say_texts: list[str] = []
    for i, a in enumerate(r["actions"]):
        typ = a["type"]
        try:
            if typ == "say":
                say_texts.append(str(a.get("text") or ""))
                detail: Any = {"text": a.get("text")}
            elif typ == "briefing":
                detail = briefing_data({}, r["profile_id"], device_id)
            elif typ == "open_tool":
                detail = {"tool": str(a.get("tool") or "tools")}
            elif typ == "play_game":
                detail = {"game": str(a.get("game") or "trivia")}
            elif typ == "flashcards":
                detail = {"deck": str(a.get("deck") or "default")}
            elif typ == "remind":
                rem = mem.add_reminder(str(a["text"]), _now() + float(a["in_seconds"]), device_id, profile_id=r["profile_id"])
                detail = {"reminder": rem}
            elif typ == "timer":
                detail = {"timer": add_timer(r["profile_id"], device_id, label=str(a["label"]), seconds=float(a["seconds"]), kind=str(a.get("kind") or "timer"))}
            elif typ == "focus":
                detail = {"timer": add_timer(r["profile_id"], device_id, label="Focus", seconds=float(a["minutes"]) * 60, kind="focus")}
            elif typ == "note":
                detail = {"note": add_note(content=str(a["content"]), profile_id=r["profile_id"], device_id=device_id)}
            elif typ == "continuity":
                detail = {"continuity": add_continuity(profile_id=r["profile_id"], title=str(a["title"]), next_step=str(a.get("next_step") or ""))}
            elif typ == "handoff":
                detail = {"handoff": create_handoff(str(a["conversation_id"]), r["profile_id"], device_id)}
            else:
                raise ValueError(f"unsupported action {typ}")
            steps_out.append({"index": i, "type": typ, "status": "completed", "detail": detail})
        except Exception as e:
            ok_all = False
            steps_out.append({"index": i, "type": typ, "status": "failed", "error": f"{type(e).__name__}: {e}"})
    status = "completed" if ok_all else "failed"
    receipt_parts = [f"Routine '{r['name']}': {status} ({sum(1 for s in steps_out if s['status'] == 'completed')}/{len(steps_out)} steps)."]
    if say_texts:
        receipt_parts.append(" ".join(say_texts))
    receipt = " ".join(receipt_parts)
    run = {
        "id": str(uuid.uuid4()), "routine_id": rid, "profile_id": r["profile_id"], "device_id": device_id,
        "status": status, "steps": steps_out, "receipt": receipt, "started_at": started, "finished_at": _now(),
        "preview": prev, "say": say_texts,
    }
    _exec(
        """INSERT INTO routine_runs(id,routine_id,profile_id,device_id,status,steps_json,receipt,started_at,finished_at)
           VALUES(?,?,?,?,?,?,?,?,?)""",
        (run["id"], rid, r["profile_id"], device_id, status, json.dumps(steps_out), receipt, started, run["finished_at"]),
    )
    return {"ok": ok_all, **run}


def routine_runs(profile_id: str | None = None, routine_id: str | None = None, limit: int = 30) -> list[dict]:
    clauses, params = [], []
    if profile_id:
        clauses.append("profile_id=?")
        params.append(_profile(profile_id))
    if routine_id:
        clauses.append("routine_id=?")
        params.append(routine_id)
    where = ("WHERE " + " AND ".join(clauses)) if clauses else ""
    params.append(min(max(1, int(limit)), 100))
    rows = _q(f"SELECT * FROM routine_runs {where} ORDER BY started_at DESC LIMIT ?", tuple(params))
    for r in rows:
        r["steps"] = _loads(r.pop("steps_json", "[]"), [])
    return rows


def match_routine_trigger(text: str, profile_id: str = "default") -> dict | None:
    low = (text or "").strip().lower().rstrip(" .!?")
    for r in list_routines(profile_id):
        if not r["enabled"]:
            continue
        for t in r["triggers"]:
            if low == str(t).lower().rstrip(" .!?"):
                return r
    return None


# ---------- timers / tasks / notes ----------

def _timer_dict(r: dict) -> dict:
    due = r.get("due_at") or 0
    return dict(r) | {
        "steps": _loads(r.get("steps_json"), []),
        "remaining_sec": max(0.0, round(due - _now(), 1)) if r.get("status") == "active" else 0.0,
        "due": bool(r.get("status") == "active" and due <= _now()),
    }


def add_timer(profile_id: str = "default", device_id: str | None = None, *, label: str = "Timer", seconds: float = 60.0, kind: str = "timer", steps: list[str] | None = None) -> dict:
    kind = kind if kind in ("timer", "cooking", "focus") else "timer"
    dur = max(0.05, min(float(seconds), 24 * 3600))
    tid = str(uuid.uuid4())
    now = _now()
    _exec(
        """INSERT INTO timers(id,profile_id,device_id,label,kind,duration_sec,due_at,status,steps_json,created_at,updated_at)
           VALUES(?,?,?,?,?,?,?,?,?,?,?)""",
        (tid, _profile(profile_id), device_id, (label or "Timer")[:120], kind, dur, now + dur, "active", json.dumps(steps or []), now, now),
    )
    return _timer_dict(_one("SELECT * FROM timers WHERE id=?", (tid,)) or {})


def list_timers(profile_id: str | None = None, device_id: str | None = None, include_done: bool = False) -> list[dict]:
    clauses, params = [], []
    if profile_id:
        clauses.append("profile_id=?")
        params.append(_profile(profile_id))
    if device_id:
        clauses.append("device_id=?")
        params.append(device_id)
    if not include_done:
        clauses.append("status='active'")
    where = ("WHERE " + " AND ".join(clauses)) if clauses else ""
    return [_timer_dict(r) for r in _q(f"SELECT * FROM timers {where} ORDER BY due_at ASC LIMIT 100", tuple(params))]


def claim_due_timers(profile_id: str | None = None, device_id: str | None = None, retry_after: float = 25.0) -> list[dict]:
    """Atomically claim due timers once per device retry window (no duplicate playback)."""
    now = _now()
    claimed: list[dict] = []
    with mem._lock:
        conn = _conn()
        try:
            conn.execute("BEGIN IMMEDIATE")
            clauses, params = ["status='active'", "due_at <= ?"], [now]
            if profile_id:
                clauses.append("profile_id=?")
                params.append(_profile(profile_id))
            if device_id:
                clauses.append("device_id=?")
                params.append(device_id)
            rows = conn.execute(
                f"SELECT * FROM timers WHERE {' AND '.join(clauses)} ORDER BY due_at ASC LIMIT 50", tuple(params)
            ).fetchall()
            for r in rows:
                fired = r["fired_at"]
                if fired and now - fired < retry_after:
                    continue
                conn.execute("UPDATE timers SET fired_at=?, updated_at=? WHERE id=?", (now, now, r["id"]))
                d = dict(r)
                d["fired_at"] = now
                claimed.append(_timer_dict(d))
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()
    return claimed


def update_timer(tid: str, action: str, profile_id: str | None = None) -> dict | None:
    row = _one("SELECT * FROM timers WHERE id=?", (tid,))
    if not row or (profile_id and row["profile_id"] != _profile(profile_id)):
        return None
    a = (action or "").lower()
    if a in ("ack", "done", "complete"):
        _exec("UPDATE timers SET status='done', updated_at=? WHERE id=?", (_now(), tid))
    elif a in ("cancel", "stop"):
        _exec("UPDATE timers SET status='cancelled', updated_at=? WHERE id=?", (_now(), tid))
    else:
        raise ValueError("action must be ack or cancel")
    return _timer_dict(_one("SELECT * FROM timers WHERE id=?", (tid,)) or {})


_DEPARTURE_STEPS = [
    "Keys, wallet, phone",
    "Water bottle and snacks",
    "Laptop and charger",
    "Badge and transit card",
    "Turn off lights and appliances",
    "Lock door",
]
_WALKTHROUGH_TEMPLATES = {
    "departure": {"title": "Departure checklist", "steps": _DEPARTURE_STEPS},
    "cooking": {"title": "Cooking walkthrough", "steps": ["Read the full recipe", "Prep ingredients", "Preheat pan or oven", "Cook and check doneness", "Rest and serve", "Clean up"]},
}


def _task_dict(r: dict) -> dict:
    steps = _loads(r.get("steps_json"), [])
    idx = int(r.get("step_index") or 0)
    return dict(r) | {
        "steps": steps, "step_index": idx,
        "current_step": steps[idx] if 0 <= idx < len(steps) else "",
        "progress": f"{min(idx + (1 if r.get('last_verified_step') else 0), len(steps))}/{len(steps)}" if steps else "0/0",
    }


def create_task(profile_id: str = "default", *, title: str = "", steps: list[str] | None = None, template: str | None = None) -> dict:
    if template:
        tpl = _WALKTHROUGH_TEMPLATES.get(template.strip().lower())
        if not tpl:
            raise ValueError("unknown template (use departure or cooking)")
        title = title or tpl["title"]
        steps = steps or list(tpl["steps"])
    clean_steps = [str(s).strip()[:240] for s in (steps or []) if str(s).strip()][:40]
    if not title or not clean_steps:
        raise ValueError("title and at least one step are required")
    tid = str(uuid.uuid4())
    now = _now()
    _exec(
        """INSERT INTO task_progress(id,profile_id,title,steps_json,step_index,last_verified_step,status,updated_at,created_at)
           VALUES(?,?,?,?,?,?,?,?,?)""",
        (tid, _profile(profile_id), title[:160], json.dumps(clean_steps), 0, "", "active", now, now),
    )
    return _task_dict(_one("SELECT * FROM task_progress WHERE id=?", (tid,)) or {})


def list_tasks(profile_id: str | None = None, include_done: bool = False) -> list[dict]:
    clauses, params = [], []
    if profile_id:
        clauses.append("profile_id=?")
        params.append(_profile(profile_id))
    if not include_done:
        clauses.append("status='active'")
    where = ("WHERE " + " AND ".join(clauses)) if clauses else ""
    return [_task_dict(r) for r in _q(f"SELECT * FROM task_progress {where} ORDER BY updated_at DESC LIMIT 100", tuple(params))]


def get_task(tid: str) -> dict | None:
    r = _one("SELECT * FROM task_progress WHERE id=?", (tid,))
    return _task_dict(r) if r else None


def step_task(tid: str, *, action: str = "verify", index: int | None = None, profile_id: str | None = None) -> dict | None:
    row = _one("SELECT * FROM task_progress WHERE id=?", (tid,))
    if not row or (profile_id and row["profile_id"] != _profile(profile_id)):
        return None
    steps = _loads(row["steps_json"], [])
    n = len(steps)
    idx = int(row["step_index"] or 0)
    verified = row["last_verified_step"] or ""
    status = row["status"] or "active"
    a = (action or "verify").lower()
    if a == "verify":
        if index is not None:
            idx = max(0, min(int(index), max(0, n - 1)))
        if 0 <= idx < n:
            verified = steps[idx]
            if idx >= n - 1:
                status = "done"
            else:
                idx += 1
    elif a == "next":
        idx = min(idx + 1, max(0, n - 1))
    elif a == "back":
        idx = max(0, idx - 1)
    elif a == "reset":
        idx, verified, status = 0, "", "active"
    elif a in ("pause", "done", "complete"):
        status = "paused" if a == "pause" else "done"
    else:
        raise ValueError("action must be verify, next, back, reset, pause, or done")
    _exec(
        "UPDATE task_progress SET step_index=?, last_verified_step=?, status=?, updated_at=? WHERE id=?",
        (idx, verified, status, _now(), tid),
    )
    return get_task(tid)


def _note_dict(r: dict) -> dict:
    return dict(r)


def add_note(*, content: str, profile_id: str = "default", device_id: str | None = None, client_id: str | None = None) -> dict:
    text = (content or "").strip()
    if not text:
        raise ValueError("note content required")
    prof = _profile(profile_id)
    if client_id:
        existing = _one("SELECT * FROM notes WHERE profile_id=? AND client_id=?", (prof, client_id))
        if existing:
            return _note_dict(existing) | {"duplicate": True}
    nid = str(uuid.uuid4())
    now = _now()
    _exec(
        "INSERT INTO notes(id,profile_id,device_id,client_id,content,created_at,updated_at) VALUES(?,?,?,?,?,?,?)",
        (nid, prof, device_id, client_id, text[:8000], now, now),
    )
    return _note_dict(_one("SELECT * FROM notes WHERE id=?", (nid,)) or {})


def list_notes(profile_id: str | None = None) -> list[dict]:
    if profile_id:
        return _q("SELECT * FROM notes WHERE profile_id=? ORDER BY updated_at DESC LIMIT 200", (_profile(profile_id),))
    return _q("SELECT * FROM notes ORDER BY updated_at DESC LIMIT 200")


def update_note(nid: str, *, content: str | None = None, profile_id: str | None = None) -> dict | None:
    row = _one("SELECT * FROM notes WHERE id=?", (nid,))
    if not row or (profile_id and row["profile_id"] != _profile(profile_id)):
        return None
    if content is None:
        return _note_dict(row)
    text = content.strip()
    if not text:
        raise ValueError("note content required")
    _exec("UPDATE notes SET content=?, updated_at=? WHERE id=?", (text[:8000], _now(), nid))
    return _note_dict(_one("SELECT * FROM notes WHERE id=?", (nid,)) or {})


# ---------- flashcards (spaced repetition) ----------

def _card_dict(r: dict) -> dict:
    return {
        "id": r.get("id"), "profile_id": r.get("profile_id", "default"), "deck": r.get("deck", "default"),
        "subject": r.get("subject", ""), "front": r.get("front", ""), "back": r.get("back", ""),
        "ease": round(float(r.get("ease") or 2.5), 3),
        "interval_days": round(float(r.get("interval_days") or 0), 3),
        "due_at": r.get("due_at"), "due": bool((r.get("due_at") or 0) <= _now()),
        "reps": int(r.get("reps") or 0), "lapses": int(r.get("lapses") or 0),
        "created_at": r.get("created_at"), "updated_at": r.get("updated_at"),
    }


def add_card(*, front: str, back: str, deck: str = "default", subject: str = "", profile_id: str = "default") -> dict:
    f, b = (front or "").strip(), (back or "").strip()
    if not f or not b:
        raise ValueError("front and back are required")
    cid = str(uuid.uuid4())
    now = _now()
    _exec(
        """INSERT INTO flashcards(id,profile_id,deck,subject,front,back,ease,interval_days,due_at,reps,lapses,created_at,updated_at)
           VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)""",
        (cid, _profile(profile_id), (deck or "default").strip()[:80], (subject or "").strip()[:80], f[:1000], b[:2000], 2.5, 0.0, now, 0, 0, now, now),
    )
    return _card_dict(_one("SELECT * FROM flashcards WHERE id=?", (cid,)) or {})


def list_cards(profile_id: str | None = None, deck: str | None = None, due_only: bool = False, subject: str | None = None) -> list[dict]:
    clauses, params = [], []
    if profile_id:
        clauses.append("profile_id=?")
        params.append(_profile(profile_id))
    if deck:
        clauses.append("deck=?")
        params.append(deck)
    if subject:
        clauses.append("subject=?")
        params.append(subject)
    if due_only:
        clauses.append("due_at <= ?")
        params.append(_now())
    where = ("WHERE " + " AND ".join(clauses)) if clauses else ""
    return [_card_dict(r) for r in _q(f"SELECT * FROM flashcards {where} ORDER BY due_at ASC, created_at ASC LIMIT 500", tuple(params))]


def review_card(cid: str, grade: str, profile_id: str | None = None) -> dict | None:
    row = _one("SELECT * FROM flashcards WHERE id=?", (cid,))
    if not row or (profile_id and row["profile_id"] != _profile(profile_id)):
        return None
    g = (grade or "").strip().lower()
    if g not in ("again", "hard", "good", "easy"):
        raise ValueError("grade must be again, hard, good, or easy")
    ease = float(row["ease"] or 2.5)
    interval = float(row["interval_days"] or 0)
    reps = int(row["reps"] or 0)
    lapses = int(row["lapses"] or 0)
    now = _now()
    if g == "again":
        ease = max(1.3, ease - 0.2)
        interval = 0.0
        lapses += 1
        due = now + 600
    elif g == "hard":
        ease = max(1.3, ease - 0.05)
        interval = max(1.0, interval * 1.2)
        due = now + interval * 86400
    elif g == "good":
        interval = 1.0 if reps == 0 else (6.0 if reps == 1 else max(1.0, interval * ease))
        due = now + interval * 86400
    else:
        ease = min(3.5, ease + 0.15)
        interval = max(2.0, (interval if interval else 1.0) * ease * 1.3)
        due = now + interval * 86400
    reps += 1
    _exec(
        "UPDATE flashcards SET ease=?, interval_days=?, due_at=?, reps=?, lapses=?, updated_at=? WHERE id=?",
        (round(ease, 3), round(interval, 3), due, reps, lapses, now, cid),
    )
    _exec(
        "INSERT INTO flashcard_log(id,card_id,grade,reviewed_at,due_at) VALUES(?,?,?,?,?)",
        (str(uuid.uuid4()), cid, g, now, due),
    )
    return _card_dict(_one("SELECT * FROM flashcards WHERE id=?", (cid,)) or {}) | {"grade": g}


def export_deck(deck: str, profile_id: str = "default") -> dict:
    cards = list_cards(profile_id, deck)
    return {
        "format": "kpc-flashcards-v1", "deck": deck, "profile_id": _profile(profile_id), "exported_at": _now(),
        "cards": [{"front": c["front"], "back": c["back"], "subject": c["subject"]} for c in cards],
    }


def import_deck(data: dict, profile_id: str = "default", *, replace: bool = False) -> dict:
    prof = _profile(profile_id)
    deck = str(data.get("deck") or "imported").strip()[:80] or "imported"
    cards = data.get("cards")
    if not isinstance(cards, list) or not cards:
        raise ValueError("cards must be a non-empty list")
    if len(cards) > 1000:
        raise ValueError("deck too large (max 1000 cards)")
    cleaned = []
    for i, c in enumerate(cards):
        if not isinstance(c, dict) or not str(c.get("front") or "").strip() or not str(c.get("back") or "").strip():
            raise ValueError(f"card {i} needs front and back")
        cleaned.append({"front": str(c["front"]).strip()[:1000], "back": str(c["back"]).strip()[:2000], "subject": str(c.get("subject") or "").strip()[:80]})
    removed = 0
    if replace:
        removed = _exec("DELETE FROM flashcards WHERE profile_id=? AND deck=?", (prof, deck))
    created = [add_card(profile_id=prof, deck=deck, **c) for c in cleaned]
    return {"ok": True, "deck": deck, "profile_id": prof, "imported": len(created), "replaced": removed, "cards": created}


# ---------- notes/timers/cards/briefing helpers for chat and routes ----------

def prompt_block(profile_id: str | None, query: str = "", cfg: dict[str, Any] | None = None, max_chars: int = 1600) -> str:
    parts: list[str] = []
    if mem.memory_enabled():
        # Recent conversation digest for the query's conversation is supplied by
        # memory.conversation_prompt_block; here we add cross-session open loops.
        loops = due_continuity(cfg or {}, profile_id)
        if loops:
            lines = ["Open loops / continuity (resume gently only if relevant):"]
            for c in loops[:4]:
                nxt = f" Next: {_short_text(c['next_step'], 120)}" if c.get("next_step") else ""
                lines.append(f"- [{c['project']}] {c['title']}: {_short_text(c.get('where_stopped') or '', 150)}{nxt}")
            parts.append("\n".join(lines))
    skills = teach_prompt_block(profile_id, query, max_chars=600)
    if skills:
        parts.append(skills)
    routines = list_routines(profile_id)
    if routines:
        lines = ["User routines (only run on explicit trigger/confirmation):"]
        for r in routines[:6]:
            trig = ", ".join(f"'{t}'" for t in r["triggers"][:3])
            steps = "; ".join(s["description"] for s in preview_routine(r)["steps"][:4])
            lines.append(f"- {r['name']} (triggers: {trig or 'none'}): {steps}")
        parts.append("\n".join(lines)[:500])
    return "\n\n".join(parts)[:max_chars]


def chat_command(text: str, cfg: dict[str, Any], *, profile_id: str = "default", device_id: str | None = None, conv_id: str | None = None) -> dict | None:
    """Handle deterministic teach/routine/continuity chat commands without model inference."""
    t = (text or "").strip()
    low = t.lower()
    prof = _profile(profile_id)
    # Teach: teach me process|pronunciation|routine|game rule <name>: <content>
    m = re.match(r"^teach me\s+(process|pronunciation|household routine|routine|game rule)\s+(.+?)\s*:\s*(.+)$", t, re.I | re.S)
    if m:
        kind = m.group(1).lower().replace(" ", "_")
        if kind == "routine":
            kind = "household_routine"
        name, content = m.group(2).strip(), m.group(3).strip()
        try:
            saved = teach_skill(name=name, content=content, kind=kind, profile_id=prof, source="chat")
        except ValueError as e:
            return {"reply": f"I could not save that lesson: {e}", "source": "teach", "label": "Teach Me (not saved)", "extra": {}}
        tr = saved.get("test_result") or {}
        status = "passed" if tr.get("passed") else "needs clearer detail"
        failed = ", ".join(c["name"] for c in tr.get("checks", []) if not c.get("passed"))
        reply = f"Taught '{saved['name']}' ({saved['kind']}, version {saved['version']}). Lesson test: {status}" + (f" ({failed})" if failed else ".")
        return {"reply": reply, "source": "teach", "label": "Teach Me", "extra": {"skill": saved}}
    m = re.match(r"^what did you learn about\s+(.+?)\??$", t, re.I) or re.match(r"^what do you know about my\s+(.+?)\??$", t, re.I)
    if m:
        needle = m.group(1).strip().lower()
        matches = [s for s in list_skills(prof) if needle in s["name"].lower() or needle in s["content"].lower()]
        if matches:
            s = matches[0]
            return {"reply": f"{s['name']} ({s['kind']}, version {s['version']}): {s['content']}", "source": "teach", "label": "Teach Me skill", "extra": {"skill": s}}
        return {"reply": f"I do not have a taught skill about '{m.group(1).strip()}' yet. Say 'teach me process {m.group(1).strip()}: ...' to add one.", "source": "teach", "label": "Teach Me", "extra": {}}
    if low.startswith(("list skills", "what skills did i teach", "list routines", "what routines do i have")):
        if "routine" in low:
            rs = list_routines(prof)
            reply = "Your routines: " + (", ".join(r["name"] for r in rs) if rs else "none yet.")
            return {"reply": reply, "source": "routine", "label": "Routines", "extra": {"routines": rs}}
        ss = list_skills(prof)
        reply = "Your taught skills: " + (", ".join(f"{s['name']} v{s['version']}" for s in ss) if ss else "none yet.")
        return {"reply": reply, "source": "teach", "label": "Teach Me", "extra": {"skills": ss}}
    # Continuity commands
    if low.startswith(("where did we stop", "what was i working on", "resume where", "open loops", "what did we leave open")):
        items = list_continuity(prof, "open")
        if not items:
            # Offer to create from the current conversation if given
            if conv_id:
                conv = mem.get_conversation(conv_id)
                if conv:
                    item = add_continuity(profile_id=prof, conversation_id=conv_id, title=conv.get("title") or "Current conversation")
                    return {"reply": f"I saved where we stopped: {item['title']}. {item.get('where_stopped') or ''}", "source": "continuity", "label": "Continuity Butler", "extra": {"continuity": item}}
            return {"reply": "No open loops are tracked for this profile yet.", "source": "continuity", "label": "Continuity Butler", "extra": {"items": []}}
        lines = [f"- [{c['project']}] {c['title']}: {_short_text(c.get('where_stopped') or '', 120)}" for c in items[:4]]
        return {"reply": "Open loops:\n" + "\n".join(lines), "source": "continuity", "label": "Continuity Butler", "extra": {"items": items}}
    # Routine triggers and preview/run/confirm
    mr = re.match(r"^(preview|run|confirm)\s+routine\s+(.+)$", low)
    if mr:
        verb, name = mr.group(1), mr.group(2).strip()
    elif low.startswith("run routine "):
        verb, name = "run", low[len("run routine "):].strip()
    elif low.startswith("confirm routine "):
        verb, name = "confirm", low[len("confirm routine "):].strip()
    else:
        verb, name = "", ""
    routine = None
    if name:
        routine = next((r for r in list_routines(prof) if r["name"].lower() == name or r["id"] == name), None)
    if not routine and not verb:
        routine = match_routine_trigger(t, prof)
        if routine:
            verb = "run"
    if routine:
        if verb == "preview":
            p = preview_routine(routine)
            reply = f"Routine '{p['name']}' preview: " + "; ".join(s["description"] for s in p["steps"]) + (". Confirmation required." if p["needs_confirmation"] else ".")
            return {"reply": reply, "source": "routine", "label": "Routine preview", "extra": {"preview": p}}
        res = execute_routine(routine["id"], confirmed=(verb == "confirm"), device_id=device_id, profile_id=prof)
        if res.get("status") == "needs_confirmation":
            p = res["preview"]
            reply = f"Routine '{p['name']}' needs confirmation. It will: " + "; ".join(s["description"] for s in p["steps"]) + f". Say 'confirm routine {routine['name']}' to run it."
            return {"reply": reply, "source": "routine", "label": "Routine confirmation", "extra": {"preview": p, "needs_confirmation": True}}
        return {"reply": res["receipt"], "source": "routine", "label": "Routine receipt", "extra": {"receipt": res}}
    if low.startswith(("what do i have today", "brief me", "briefing", "good morning")):
        b = briefing_data(cfg, prof, device_id)
        return {"reply": b["text"], "source": "briefing", "label": "Briefing 2.0 (local sources)", "extra": {"briefing": b}}
    return None


# ---------- briefing 2.0 ----------

def briefing_data(cfg: dict[str, Any], profile_id: str | None = None, device_id: str | None = None) -> dict[str, Any]:
    prof = _profile(profile_id)
    comp = (cfg or {}).get("companion") or {}
    tzname = comp.get("timezone") or ""
    now = _now()
    try:
        dt = datetime.fromtimestamp(now, ZoneInfo(tzname)) if tzname else datetime.fromtimestamp(now)
    except Exception:
        dt = datetime.fromtimestamp(now)
    date_line = dt.strftime("%A, %B %d, %Y")
    time_line = dt.strftime("%H:%M %Z").strip()
    facts = mem.list_facts(limit=5, profile_id=prof, include_off=False) if mem.memory_enabled() else []
    reminders = [r for r in mem.list_reminders(device_id=None, profile_id=prof) if r.get("acked_at") is None]
    due_reminders = [r for r in reminders if r["due_at"] <= now + 12 * 3600]
    timers = list_timers(prof)
    tasks = list_tasks(prof)
    loops = due_continuity(cfg, prof, force=True)
    # Calendar: only if the user configured local calendar events. Never claim a live provider.
    cal_cfg = (cfg.get("briefing") or {}).get("calendar") if isinstance(cfg.get("briefing"), dict) else None
    cal_events = []
    if isinstance(cal_cfg, dict) and isinstance(cal_cfg.get("events"), list):
        for ev in cal_cfg["events"][:10]:
            if isinstance(ev, dict) and ev.get("title"):
                cal_events.append({"title": str(ev["title"])[:160], "when": str(ev.get("when") or "")[:80]})
    elif isinstance(cal_cfg, list):
        for ev in cal_cfg[:10]:
            if isinstance(ev, dict) and ev.get("title"):
                cal_events.append({"title": str(ev["title"])[:160], "when": str(ev.get("when") or "")[:80]})
    calendar_status = "configured_local" if cal_events else "not_configured"
    weather_cfg = (cfg.get("tools") or {})
    weather_status = "not_requested"
    weather_location = weather_cfg.get("weather_location") or comp.get("location") or ""
    if not weather_cfg.get("internet_enabled"):
        weather_status = "internet_disabled"
    elif not weather_location:
        weather_status = "not_configured"
    lines = [f"{date_line} — {time_line}"]
    lines.append("Calendar: " + (f"{len(cal_events)} configured local event(s)" if cal_events else "not configured (no live calendar connected)"))
    lines.append("Weather: " + ("available on opt-in request" if weather_status == "not_requested" else weather_status))
    if due_reminders:
        lines.append("Reminders coming up: " + "; ".join(f"{r['text']} ({datetime.fromtimestamp(r['due_at']).strftime('%H:%M')})" for r in due_reminders[:4]))
    if timers:
        lines.append("Active timers: " + "; ".join(f"{t['label']} ({int(t['remaining_sec'])}s left)" for t in timers[:4]))
    if loops:
        lines.append("Open loops: " + "; ".join(f"{c['title']} — {c.get('next_step') or 'resume'}" for c in loops[:3]))
    if tasks:
        cur = tasks[0]
        lines.append(f"Task in progress: {cur['title']} — step {cur['progress']}: {cur['current_step']}")
    if facts:
        lines.append("Remembered: " + "; ".join(f["content"] for f in facts[:3]))
    if cal_events:
        lines.append("Today's events: " + "; ".join(f"{e['title']} {e['when']}".strip() for e in cal_events[:4]))
    text = "\n".join(lines)
    return {
        "text": text, "generated_at": now, "date": date_line, "time": time_line, "timezone": tzname or "local",
        "facts": facts, "providers": {}, "reminders": reminders[:10], "due_reminders": due_reminders[:6],
        "timers": timers, "tasks": tasks, "continuity": loops,
        "calendar": {"status": calendar_status, "events": cal_events, "connected": False},
        "weather": {"status": weather_status, "location": weather_location, "connected": weather_status == "not_requested"},
        "sources": [
            {"name": "local clock/date", "status": "ok"},
            {"name": "calendar", "status": calendar_status, "connected": bool(cal_events)},
            {"name": "weather", "status": weather_status, "connected": False},
            {"name": "reminders/timers/tasks", "status": "local"},
            {"name": "durable memory", "status": "on" if mem.memory_enabled() else "off"},
        ],
    }


# ---------- handoff & device presence ----------

_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
HANDOFF_TTL = 600.0
SPEAKER_LEASE_SEC = 30.0


def _new_code() -> str:
    for _ in range(20):
        code = "".join(secrets.choice(_CODE_ALPHABET) for _ in range(6))
        if not _one("SELECT code FROM handoff_codes WHERE code=?", (code,)):
            return code
    raise RuntimeError("could not allocate handoff code")


def create_handoff(conversation_id: str, profile_id: str = "default", from_device: str | None = None, ttl_seconds: float = HANDOFF_TTL) -> dict:
    prof = _profile(profile_id)
    conv = mem.get_conversation(conversation_id)
    if not conv:
        raise KeyError("conversation not found")
    if (conv.get("profile_id") or "default") != prof:
        raise PermissionError("conversation belongs to another profile")
    now = _now()
    expires = now + max(60.0, min(float(ttl_seconds), 3600.0))
    code = _new_code()
    _exec(
        """INSERT INTO handoff_codes(code,conversation_id,profile_id,from_device,created_at,expires_at,status)
           VALUES(?,?,?,?,?,?,?)""",
        (code, conversation_id, prof, from_device, now, expires, "active"),
    )
    update_presence(from_device, prof, conversation_id=conversation_id) if from_device else None
    return {"code": code, "conversation_id": conversation_id, "profile_id": prof, "from_device": from_device, "created_at": now, "expires_at": expires, "status": "active"}


def _handoff_row(code: str) -> dict | None:
    c = (code or "").strip().upper()
    row = _one("SELECT * FROM handoff_codes WHERE code=?", (c,))
    if not row:
        return None
    if row["status"] == "active" and row["expires_at"] <= _now():
        _exec("UPDATE handoff_codes SET status='expired' WHERE code=?", (c,))
        row["status"] = "expired"
    return row


def accept_handoff(code: str, device_id: str, profile_id: str = "default", label: str = "") -> dict:
    prof = _profile(profile_id)
    if not device_id:
        raise ValueError("device_id required")
    row = _handoff_row(code)
    if not row:
        raise KeyError("handoff code not found")
    if row["profile_id"] != prof:
        raise PermissionError("handoff code belongs to another profile")
    if row["status"] == "expired":
        raise RuntimeError("handoff code expired")
    if row["status"] != "active":
        if row["status"] == "accepted" and row.get("accepted_by") == device_id:
            # Idempotent accept on the same target device.
            return _handoff_payload(row) | {"duplicate": True}
        raise RuntimeError("handoff code already used")
    now = _now()
    with mem._lock:
        conn = _conn()
        try:
            conn.execute("BEGIN IMMEDIATE")
            cur = conn.execute(
                "UPDATE handoff_codes SET status='accepted', accepted_by=?, accepted_at=? WHERE code=? AND status='active'",
                (device_id, now, row["code"]),
            )
            if cur.rowcount == 0:
                conn.rollback()
                raise RuntimeError("handoff code conflict")
            # Single active speaker for the profile: the target takes ownership.
            conn.execute(
                "UPDATE device_presence SET active_speaker=0, updated_at=? WHERE profile_id=? AND device_id<>?",
                (now, prof, device_id),
            )
            conn.execute(
                """INSERT INTO device_presence(device_id,profile_id,label,conversation_id,active_speaker,last_seen,updated_at)
                   VALUES(?,?,?,?,1,?,?)
                   ON CONFLICT(device_id) DO UPDATE SET profile_id=excluded.profile_id,
                     label=CASE WHEN excluded.label<>'' THEN excluded.label ELSE device_presence.label END,
                     conversation_id=excluded.conversation_id, active_speaker=1,
                     last_seen=excluded.last_seen, updated_at=excluded.updated_at""",
                (device_id, prof, (label or "")[:100], row["conversation_id"], now, now),
            )
            conn.commit()
        except Exception:
            try:
                conn.rollback()
            except Exception:
                pass
            raise
        finally:
            conn.close()
    row = _handoff_row(row["code"]) or row
    return _handoff_payload(row)


def _handoff_payload(row: dict) -> dict:
    conv = mem.get_conversation(row["conversation_id"]) or {}
    turns = mem.conversation_turns(row["conversation_id"], limit=20, include_errors=False)
    digest = get_digest(row["conversation_id"])
    if not digest:
        digest = update_digest(row["conversation_id"])
    return {
        "ok": True, "code": row["code"], "status": row["status"], "profile_id": row["profile_id"],
        "conversation_id": row["conversation_id"], "conversation": conv, "turns": turns,
        "digest": digest, "reminders": mem.list_reminders(profile_id=row["profile_id"]),
        "continuity": list_continuity(row["profile_id"], "open"),
        "accepted_by": row.get("accepted_by"), "accepted_at": row.get("accepted_at"),
        "expires_at": row.get("expires_at"),
    }


def update_presence(device_id: str | None, profile_id: str = "default", *, label: str = "", conversation_id: str | None = None, active_speaker: bool | None = None, expected_updated_at: float | None = None) -> dict:
    if not device_id:
        raise ValueError("device_id required")
    prof = _profile(profile_id)
    now = _now()
    with mem._lock:
        conn = _conn()
        try:
            conn.execute("BEGIN IMMEDIATE")
            cur = conn.execute("SELECT * FROM device_presence WHERE device_id=?", (device_id,)).fetchone()
            existing = dict(cur) if cur else None
            if expected_updated_at is not None and existing and abs(float(existing["updated_at"]) - float(expected_updated_at)) > 0.001:
                conn.rollback()
                raise RuntimeError("presence conflict: stale device state")
            if active_speaker is True:
                rows = conn.execute(
                    "SELECT * FROM device_presence WHERE profile_id=? AND active_speaker=1 AND device_id<>?",
                    (prof, device_id),
                ).fetchall()
                for r in rows:
                    if now - float(r["last_seen"] or 0) <= SPEAKER_LEASE_SEC:
                        conn.rollback()
                        conflict = {"active_device": r["device_id"], "label": r["label"], "last_seen": r["last_seen"]}
                        raise PermissionError(json.dumps(conflict))
                    conn.execute("UPDATE device_presence SET active_speaker=0, updated_at=? WHERE device_id=?", (now, r["device_id"]))
            conn.execute(
                """INSERT INTO device_presence(device_id,profile_id,label,conversation_id,active_speaker,last_seen,updated_at)
                   VALUES(?,?,?,?,?,?,?)
                   ON CONFLICT(device_id) DO UPDATE SET profile_id=excluded.profile_id,
                     label=CASE WHEN excluded.label<>'' THEN excluded.label ELSE device_presence.label END,
                     conversation_id=COALESCE(excluded.conversation_id, device_presence.conversation_id),
                     active_speaker=COALESCE(?, device_presence.active_speaker),
                     last_seen=excluded.last_seen, updated_at=excluded.updated_at""",
                (
                    device_id, prof, (label or "")[:100], conversation_id,
                    1 if active_speaker is True else (0 if active_speaker is False else 0),
                    now, now, None if active_speaker is None else (1 if active_speaker else 0),
                ),
            )
            conn.commit()
        except Exception:
            try:
                conn.rollback()
            except Exception:
                pass
            raise
        finally:
            conn.close()
    return presence_state(prof, device_id=device_id)


def presence_state(profile_id: str | None = None, device_id: str | None = None) -> dict:
    prof = _profile(profile_id) if profile_id else None
    now = _now()
    with mem._lock:
        conn = _conn()
        try:
            clauses, params = [], []
            if prof:
                clauses.append("profile_id=?")
                params.append(prof)
            where = ("WHERE " + " AND ".join(clauses)) if clauses else ""
            rows = conn.execute(f"SELECT * FROM device_presence {where} ORDER BY last_seen DESC LIMIT 50", tuple(params)).fetchall()
            out = []
            for r in rows:
                d = dict(r)
                stale = now - float(d["last_seen"] or 0) > SPEAKER_LEASE_SEC
                if d["active_speaker"] and stale:
                    conn.execute("UPDATE device_presence SET active_speaker=0 WHERE device_id=?", (d["device_id"],))
                    d["active_speaker"] = 0
                d["online"] = now - float(d["last_seen"] or 0) <= 60.0
                d["active_speaker"] = bool(d["active_speaker"])
                out.append(d)
            conn.commit()
        finally:
            conn.close()
    active = next((d for d in out if d["active_speaker"]), None)
    me = next((d for d in out if device_id and d["device_id"] == device_id), None)
    return {"devices": [d for d in out if not prof or d["profile_id"] == prof], "active_speaker": active, "device": me}


def record_bridge_receipt(action: str, text: str, *, request_id: str | None = None, status: str = "sent", detail: str = "", direction: str = "outbound") -> dict:
    rid = str(uuid.uuid4())
    _exec(
        "INSERT INTO bridge_receipts(id,direction,action,request_id,text,result_status,detail,created_at) VALUES(?,?,?,?,?,?,?,?)",
        (rid, direction, action, request_id, (text or "")[:2000], status, (detail or "")[:500], _now()),
    )
    return _one("SELECT * FROM bridge_receipts WHERE id=?", (rid,)) or {}


def list_bridge_receipts(limit: int = 30) -> list[dict]:
    return _q("SELECT * FROM bridge_receipts ORDER BY created_at DESC LIMIT ?", (min(max(1, int(limit)), 100),))


# ---------- router models ----------

class ProposalIn(BaseModel):
    content: str
    subject: str = "user"
    profile_id: str = "default"
    reason: str = "user-proposed"
    source: str = "proposal"
    conversation_id: str | None = None


class ConflictResolveIn(BaseModel):
    resolution: str
    profile_id: str | None = None
    note: str = ""


class ContinuityIn(BaseModel):
    profile_id: str = "default"
    conversation_id: str | None = None
    project: str = "general"
    title: str = ""
    where_stopped: str = ""
    next_step: str = ""
    source_ref: str = ""


class ContinuityUpdateIn(BaseModel):
    action: str | None = None
    snooze_minutes: float = 60.0
    next_step: str | None = None
    title: str | None = None
    project: str | None = None
    profile_id: str | None = None


class TeachIn(BaseModel):
    name: str
    content: str
    kind: str = "process"
    profile_id: str = "default"
    source: str = "user"
    enabled: bool = True


class RoutineIn(BaseModel):
    name: str
    triggers: list[str] = Field(default_factory=list)
    actions: list[dict[str, Any]] = Field(default_factory=list)
    profile_id: str = "default"
    enabled: bool = True


class RoutineRunIn(BaseModel):
    confirmed: bool = False
    device_id: str | None = None
    profile_id: str | None = None


class TimerIn(BaseModel):
    label: str = "Timer"
    seconds: float | None = None
    duration_sec: float | None = None
    kind: str = "timer"
    profile_id: str = "default"
    device_id: str | None = None
    steps: list[str] = Field(default_factory=list)


class TaskIn(BaseModel):
    title: str = ""
    steps: list[str] = Field(default_factory=list)
    template: str | None = None
    profile_id: str = "default"


class TaskStepIn(BaseModel):
    action: str = "verify"
    index: int | None = None
    profile_id: str | None = None


class NoteIn(BaseModel):
    content: str
    profile_id: str = "default"
    device_id: str | None = None
    client_id: str | None = None


class NoteUpdateIn(BaseModel):
    content: str
    profile_id: str | None = None


class CardIn(BaseModel):
    front: str
    back: str
    deck: str = "default"
    subject: str = ""
    profile_id: str = "default"


class CardReviewIn(BaseModel):
    id: str
    grade: str
    profile_id: str | None = None


class DeckImportIn(BaseModel):
    deck: str = "imported"
    profile_id: str = "default"
    replace: bool = False
    cards: list[dict[str, Any]]


class HandoffIn(BaseModel):
    conversation_id: str
    profile_id: str = "default"
    from_device: str | None = None
    ttl_seconds: float = HANDOFF_TTL


class HandoffAcceptIn(BaseModel):
    code: str
    device_id: str
    profile_id: str = "default"
    label: str = ""


class PresenceIn(BaseModel):
    device_id: str
    profile_id: str = "default"
    label: str = ""
    conversation_id: str | None = None
    active_speaker: bool | None = None
    expected_updated_at: float | None = None


class CoopCreateIn(BaseModel):
    game: str = "story_chain"
    device_id: str
    profile_id: str = "default"
    label: str = ""
    prompt: str = ""


class CoopJoinIn(BaseModel):
    device_id: str
    profile_id: str = "default"
    label: str = ""


class CoopActionIn(BaseModel):
    device_id: str
    profile_id: str = "default"
    action: str
    payload: dict[str, Any] = Field(default_factory=dict)
    version: int | None = None
    idempotency_key: str | None = None


# ---------- cooperative household game rooms ----------

COOP_GAMES = {"story_chain", "trivia", "rhythm"}
COOP_ACTIONS = {"set_prompt", "contribute", "voice_contribute", "score", "next_turn", "finish", "reset"}


def _coop_code() -> str:
    for _ in range(20):
        code = "".join(secrets.choice(string.ascii_uppercase + string.digits) for _ in range(6))
        if not _one("SELECT code FROM coop_rooms WHERE code=?", (code,)):
            return code
    raise RuntimeError("could not allocate co-op room code")


def _coop_members(code: str) -> list[dict]:
    return _q(
        "SELECT device_id,label,score,joined_at,last_seen FROM coop_members WHERE room_code=? ORDER BY joined_at ASC",
        (code,),
    )


def coop_payload(code: str) -> dict:
    row = _one("SELECT * FROM coop_rooms WHERE code=?", (code,))
    if not row:
        raise KeyError("co-op room not found")
    return {
        "ok": True, "code": row["code"], "game": row["game"], "profile_id": row["profile_id"],
        "host_device": row["host_device"], "state": _loads(row["state_json"], {}),
        "version": row["version"], "created_at": row["created_at"], "updated_at": row["updated_at"],
        "members": _coop_members(code),
    }


def create_coop_room(game: str, device_id: str, profile_id: str = "default", label: str = "", prompt: str = "") -> dict:
    game = (game or "story_chain").strip().lower()
    if game not in COOP_GAMES:
        raise ValueError("unknown co-op game")
    if not (device_id or "").strip():
        raise ValueError("device_id is required")
    prof = _profile(profile_id)
    dev = device_id.strip()[:100]
    code = _coop_code()
    now = time.time()
    state = {
        "game": game, "prompt": (prompt or "").strip()[:240], "turn_device": dev,
        "contributions": [], "score": 0, "round": 0, "finished": False, "log": [],
        "beats": 0, "bpm": 96,
    }
    with mem._lock:
        conn = _conn()
        try:
            conn.execute("BEGIN IMMEDIATE")
            conn.execute(
                """INSERT INTO coop_rooms(code,game,profile_id,host_device,state_json,version,created_at,updated_at)
                   VALUES(?,?,?,?,?,0,?,?)""",
                (code, game, prof, dev, json.dumps(state), now, now),
            )
            conn.execute(
                """INSERT INTO coop_members(room_code,device_id,label,score,joined_at,last_seen)
                   VALUES(?,?,?,0,?,?)""",
                (code, dev, (label or "")[:100], now, now),
            )
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()
    return coop_payload(code)


def join_coop_room(code: str, device_id: str, profile_id: str = "default", label: str = "") -> dict:
    if not (device_id or "").strip():
        raise ValueError("device_id is required")
    prof = _profile(profile_id)
    dev = device_id.strip()[:100]
    now = time.time()
    with mem._lock:
        conn = _conn()
        try:
            conn.execute("BEGIN IMMEDIATE")
            row = conn.execute("SELECT * FROM coop_rooms WHERE code=?", (code.upper(),)).fetchone()
            if not row:
                raise KeyError("co-op room not found")
            if (row["profile_id"] or "default") != prof:
                raise PermissionError("co-op room belongs to another profile")
            conn.execute(
                """INSERT INTO coop_members(room_code,device_id,label,score,joined_at,last_seen)
                   VALUES(?,?,?,0,?,?)
                   ON CONFLICT(room_code,device_id) DO UPDATE SET
                     label=CASE WHEN excluded.label<>'' THEN excluded.label ELSE coop_members.label END,
                     last_seen=excluded.last_seen""",
                (code.upper(), dev, (label or "")[:100], now, now),
            )
            conn.execute("UPDATE coop_rooms SET updated_at=? WHERE code=?", (now, code.upper()))
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()
    return coop_payload(code.upper())


def coop_action(code: str, device_id: str, profile_id: str, action: str, payload: dict, version: int | None = None, idempotency_key: str | None = None) -> dict:
    code = code.upper()
    action = (action or "").strip().lower()
    if action not in COOP_ACTIONS:
        raise ValueError("unknown co-op action")
    if not (device_id or "").strip():
        raise ValueError("device_id is required")
    dev = device_id.strip()[:100]
    prof = _profile(profile_id)
    idem = (idempotency_key or "").strip()[:120]
    now = time.time()
    with mem._lock:
        conn = _conn()
        try:
            conn.execute("BEGIN IMMEDIATE")
            row = conn.execute("SELECT * FROM coop_rooms WHERE code=?", (code,)).fetchone()
            if not row:
                raise KeyError("co-op room not found")
            if (row["profile_id"] or "default") != prof:
                raise PermissionError("co-op room belongs to another profile")
            if idem:
                prev = conn.execute(
                    "SELECT result_json FROM coop_actions WHERE room_code=? AND idem_key=?", (code, idem)
                ).fetchone()
                if prev:
                    conn.rollback()
                    return json.loads(prev["result_json"]) | {"duplicate": True, "idempotent": True}
            member = conn.execute(
                "SELECT * FROM coop_members WHERE room_code=? AND device_id=?", (code, dev)
            ).fetchone()
            if not member:
                raise PermissionError("join the co-op room before acting")
            if version is not None and int(version) != int(row["version"]):
                conn.rollback()
                raise RuntimeError(f"stale co-op state: current version {row['version']}")
            state = _loads(row["state_json"], {})
            if state.get("finished") and action not in ("reset", "score"):
                raise ValueError("co-op game is finished; reset to play again")
            members = [dict(r) for r in conn.execute(
                "SELECT device_id,label,score FROM coop_members WHERE room_code=? ORDER BY joined_at ASC", (code,)
            ).fetchall()]
            dids = [m["device_id"] for m in members]
            host = row["host_device"]
            active = conn.execute(
                "SELECT device_id FROM device_presence WHERE profile_id=? AND active_speaker=1", (prof,)
            ).fetchone()
            active_dev = active["device_id"] if active else None
            detail: dict[str, Any] = {}
            if action == "set_prompt":
                if dev not in (host, active_dev):
                    raise PermissionError("only the host or active speaker can set the prompt")
                state["prompt"] = str(payload.get("prompt") or "").strip()[:240]
            elif action == "contribute":
                if state.get("turn_device") and dev != state["turn_device"]:
                    raise PermissionError(f"it is {state['turn_device']}'s turn")
                text = str(payload.get("text") or payload.get("answer") or "").strip()[:300]
                if not text:
                    raise ValueError("contribution text is required")
                state.setdefault("contributions", []).append({"device_id": dev, "text": text, "at": now})
                state["contributions"] = state["contributions"][-40:]
                state["score"] = int(state.get("score") or 0) + 1
                conn.execute(
                    "UPDATE coop_members SET score=score+1, last_seen=? WHERE room_code=? AND device_id=?",
                    (now, code, dev),
                )
                # Round-robin turn ownership among members.
                cur_i = dids.index(dev) if dev in dids else -1
                state["turn_device"] = dids[(cur_i + 1) % len(dids)] if dids else dev
                state["round"] = int(state.get("round") or 0) + 1
                detail = {"contribution": text}
            elif action == "voice_contribute":
                if active_dev and active_dev != dev:
                    raise PermissionError(json.dumps({"error": "speaker_conflict", "active_speaker": active_dev}))
                if active_dev is None:
                    raise PermissionError("claim active speaker before voice contribution")
                if state.get("turn_device") and dev != state["turn_device"]:
                    raise PermissionError(f"it is {state['turn_device']}'s turn")
                text = str(payload.get("text") or "").strip()[:300]
                if not text:
                    raise ValueError("contribution text is required")
                state.setdefault("contributions", []).append({"device_id": dev, "text": text, "at": now, "voice": True})
                state["contributions"] = state["contributions"][-40:]
                state["score"] = int(state.get("score") or 0) + 1
                conn.execute(
                    "UPDATE coop_members SET score=score+1, last_seen=? WHERE room_code=? AND device_id=?",
                    (now, code, dev),
                )
                cur_i = dids.index(dev) if dev in dids else -1
                state["turn_device"] = dids[(cur_i + 1) % len(dids)] if dids else dev
                state["round"] = int(state.get("round") or 0) + 1
                detail = {"contribution": text, "voice": True}
            elif action == "score":
                try:
                    delta = int(payload.get("delta") or 1)
                except (TypeError, ValueError):
                    delta = 1
                delta = max(-10, min(10, delta))
                state["score"] = int(state.get("score") or 0) + delta
                state["beats"] = int(state.get("beats") or 0) + 1
                conn.execute(
                    "UPDATE coop_members SET score=score+?, last_seen=? WHERE room_code=? AND device_id=?",
                    (delta, now, code, dev),
                )
                detail = {"delta": delta}
            elif action == "next_turn":
                cur_i = dids.index(state.get("turn_device")) if state.get("turn_device") in dids else dids.index(dev)
                state["turn_device"] = dids[(cur_i + 1) % len(dids)]
            elif action == "finish":
                if dev not in (host, active_dev):
                    raise PermissionError("only the host or active speaker can finish")
                state["finished"] = True
            elif action == "reset":
                if dev != host:
                    raise PermissionError("only the host can reset the room")
                state["finished"] = False
                state["contributions"] = []
                state["score"] = 0
                state["round"] = 0
                state["turn_device"] = host
                state["beats"] = 0
                conn.execute("UPDATE coop_members SET score=0 WHERE room_code=?", (code,))
            state.setdefault("log", []).append({"device_id": dev, "action": action, "at": now})
            state["log"] = state["log"][-30:]
            new_version = int(row["version"]) + 1
            cur = conn.execute(
                "UPDATE coop_rooms SET state_json=?, version=?, updated_at=? WHERE code=? AND version=?",
                (json.dumps(state), new_version, now, code, int(row["version"])),
            )
            if cur.rowcount == 0:
                raise RuntimeError("co-op state conflict")
            conn.execute(
                "UPDATE coop_members SET last_seen=? WHERE room_code=? AND device_id=?", (now, code, dev)
            )
            result = {
                "ok": True, "code": code, "action": action, "version": new_version,
                "state": state, "members": _coop_members(code), "detail": detail,
            }
            if idem:
                conn.execute(
                    "INSERT INTO coop_actions(room_code,idem_key,device_id,result_json,created_at) VALUES(?,?,?,?,?)",
                    (code, idem, dev, json.dumps(result), now),
                )
            conn.commit()
            return result
        except Exception:
            try:
                conn.rollback()
            except Exception:
                pass
            raise
        finally:
            conn.close()


def _http(e: Exception) -> HTTPException:
    if isinstance(e, KeyError):
        return HTTPException(404, str(e).strip("'"))
    if isinstance(e, PermissionError):
        msg = str(e)
        try:
            return HTTPException(409, {"error": "speaker_conflict", "detail": json.loads(msg)})
        except Exception:
            return HTTPException(403, msg)
    if isinstance(e, ValueError):
        return HTTPException(400, str(e))
    if isinstance(e, RuntimeError):
        msg = str(e)
        return HTTPException(409, msg)
    return HTTPException(500, f"{type(e).__name__}: {e}")


# ---------- router factory ----------

def create_router(cfg_getter, require_chat_auth, require_admin) -> APIRouter:
    r = APIRouter()

    @r.get("/api/memory/recall")
    async def memory_recall(
        q: str = "", profile_id: str | None = None, conversation_id: str | None = None,
        limit: int = 8, semantic: bool = False,
    ):
        if not mem.memory_enabled():
            return {"query": q, "results": [], "memory_enabled": False}
        es = mem.embeddings_settings(cfg_getter())
        lim = min(max(1, limit), 25)
        if semantic and es["enabled"]:
            results = mem.recall_hybrid(
                q, cfg=cfg_getter(), profile_id=profile_id, conversation_id=conversation_id,
                kinds=None, limit=lim,
            )
            mode = "hybrid"
        else:
            results = mem.recall_search(
                q, profile_id=profile_id, conversation_id=conversation_id, kinds=None, limit=lim
            )
            mode = "fts5"
        return {
            "query": q, "profile_id": _profile(profile_id), "results": results,
            "memory_enabled": True, "mode": mode,
            "semantic_enabled": es["enabled"], "embedding_model": es["model"] if es["enabled"] else "",
        }

    @r.post("/api/memory/embeddings/reindex")
    async def memory_embeddings_reindex(limit: int = 256, _: None = Depends(require_chat_auth)):
        es = mem.embeddings_settings(cfg_getter())
        if not es["enabled"]:
            return {"enabled": False, "embedded": 0, "mode": "fts5", "note": "embeddings disabled; FTS5 remains active"}
        result = mem.index_pending_embeddings(cfg_getter(), limit=min(max(1, limit), 1000))
        with mem._lock:
            conn = mem._connect()
            try:
                total = conn.execute("SELECT COUNT(*) FROM memory_embeddings").fetchone()[0]
            except Exception:
                total = 0
            finally:
                conn.close()
        return result | {"total_indexed": total, "model": es["model"], "mode": "hybrid"}

    @r.get("/api/memory/proposals")
    async def proposals_get(profile_id: str | None = None, status: str | None = None):
        return {"proposals": list_proposals(profile_id, status)}

    @r.post("/api/memory/proposals")
    async def proposals_post(body: ProposalIn, _: None = Depends(require_chat_auth)):
        if not mem.memory_enabled():
            raise HTTPException(409, "memory is off; proposals cannot be saved")
        try:
            return propose_memory(body.content, profile_id=body.profile_id, subject=body.subject, reason=body.reason, source=body.source, conversation_id=body.conversation_id)
        except ValueError as e:
            raise _http(e)

    @r.post("/api/memory/proposals/{pid}/accept")
    async def proposal_accept(pid: str, profile_id: str | None = None, _: None = Depends(require_chat_auth)):
        try:
            out = decide_proposal(pid, True, profile_id)
        except Exception as e:
            raise _http(e)
        if not out:
            raise HTTPException(404, "proposal not found")
        if out.get("error") == "memory is off":
            raise HTTPException(409, "memory is off")
        return {"ok": True, **out}

    @r.post("/api/memory/proposals/{pid}/reject")
    async def proposal_reject(pid: str, profile_id: str | None = None, _: None = Depends(require_chat_auth)):
        out = decide_proposal(pid, False, profile_id)
        if not out:
            raise HTTPException(404, "proposal not found")
        return {"ok": True, **out}

    @r.get("/api/memory/conflicts")
    async def conflicts_get(profile_id: str | None = None, status: str | None = None):
        return {"conflicts": list_conflicts(profile_id, status)}

    @r.post("/api/memory/conflicts/{cid}/resolve")
    async def conflict_resolve(cid: str, body: ConflictResolveIn, _: None = Depends(require_chat_auth)):
        try:
            out = resolve_conflict(cid, body.resolution, body.profile_id, body.note)
        except Exception as e:
            raise _http(e)
        if not out:
            raise HTTPException(404, "conflict not found")
        return {"ok": True, "conflict": out}

    @r.get("/api/continuity")
    async def continuity_get(profile_id: str | None = None, status: str | None = None):
        return {"items": list_continuity(profile_id, status), "quiet_hours": quiet_hours(cfg_getter())}

    @r.post("/api/continuity")
    async def continuity_post(body: ContinuityIn, _: None = Depends(require_chat_auth)):
        try:
            return {"ok": True, "item": add_continuity(profile_id=body.profile_id, conversation_id=body.conversation_id, project=body.project, title=body.title, where_stopped=body.where_stopped, next_step=body.next_step, source_ref=body.source_ref)}
        except Exception as e:
            raise _http(e)

    @r.patch("/api/continuity/{cid}")
    async def continuity_patch(cid: str, body: ContinuityUpdateIn, _: None = Depends(require_chat_auth)):
        try:
            out = update_continuity(cid, action=body.action, snooze_minutes=body.snooze_minutes, next_step=body.next_step, title=body.title, project=body.project, profile_id=body.profile_id)
        except Exception as e:
            raise _http(e)
        if not out:
            raise HTTPException(404, "continuity item not found")
        return {"ok": True, "item": out}

    @r.get("/api/continuity/due")
    async def continuity_due(profile_id: str | None = None, force: bool = False):
        return {"items": due_continuity(cfg_getter(), profile_id, force=force), "quiet_hours": quiet_hours(cfg_getter())}

    @r.get("/api/teach")
    async def teach_list(profile_id: str | None = None):
        return {"skills": list_skills(profile_id)}

    @r.post("/api/teach")
    async def teach_post(body: TeachIn, _: None = Depends(require_chat_auth)):
        try:
            return {"ok": True, "skill": teach_skill(name=body.name, content=body.content, kind=body.kind, profile_id=body.profile_id, source=body.source, enabled=body.enabled)}
        except Exception as e:
            raise _http(e)

    @r.patch("/api/teach/{sid}")
    async def teach_patch(sid: str, body: TeachIn, _: None = Depends(require_chat_auth)):
        cur = get_skill(sid)
        if not cur:
            raise HTTPException(404, "skill not found")
        if cur["profile_id"] != _profile(body.profile_id):
            raise HTTPException(404, "skill not found")
        try:
            return {"ok": True, "skill": teach_skill(name=body.name or cur["name"], content=body.content or cur["content"], kind=body.kind or cur["kind"], profile_id=cur["profile_id"], source=body.source, enabled=body.enabled)}
        except Exception as e:
            raise _http(e)

    @r.post("/api/teach/{sid}/test")
    async def teach_test(sid: str, profile_id: str | None = None, _: None = Depends(require_chat_auth)):
        out = test_skill(sid, profile_id)
        if not out:
            raise HTTPException(404, "skill not found")
        return {"ok": bool(out["test_result"].get("passed")), **out}

    @r.get("/api/teach/{sid}/versions")
    async def teach_versions(sid: str):
        if not get_skill(sid):
            raise HTTPException(404, "skill not found")
        return {"versions": skill_versions(sid)}

    @r.delete("/api/teach/{sid}")
    async def teach_delete(sid: str, profile_id: str | None = None, _: None = Depends(require_chat_auth)):
        cur = get_skill(sid)
        if not cur or (profile_id and cur["profile_id"] != _profile(profile_id)):
            raise HTTPException(404, "skill not found")
        _exec("DELETE FROM teachable_skill_versions WHERE skill_id=?", (sid,))
        _exec("DELETE FROM teachable_skills WHERE id=?", (sid,))
        return {"ok": True, "deleted": True}

    @r.get("/api/routines")
    async def routines_get(profile_id: str | None = None):
        return {"routines": list_routines(profile_id), "allowlisted_actions": list(ROUTINE_ACTIONS.keys())}

    @r.post("/api/routines")
    async def routines_post(body: RoutineIn, _: None = Depends(require_chat_auth)):
        try:
            return {"ok": True, "routine": save_routine(rid=None, name=body.name, triggers=body.triggers, actions=body.actions, profile_id=body.profile_id, enabled=body.enabled)}
        except Exception as e:
            raise _http(e)

    @r.patch("/api/routines/{rid}")
    async def routines_patch(rid: str, body: RoutineIn, _: None = Depends(require_chat_auth)):
        try:
            return {"ok": True, "routine": save_routine(rid=rid, name=body.name, triggers=body.triggers, actions=body.actions, profile_id=body.profile_id, enabled=body.enabled)}
        except Exception as e:
            raise _http(e)

    @r.delete("/api/routines/{rid}")
    async def routines_delete(rid: str, profile_id: str | None = None, _: None = Depends(require_chat_auth)):
        cur = _one("SELECT * FROM routines WHERE id=?", (rid,))
        if not cur or (profile_id and cur["profile_id"] != _profile(profile_id)):
            raise HTTPException(404, "routine not found")
        _exec("DELETE FROM routines WHERE id=?", (rid,))
        return {"ok": True, "deleted": True}

    @r.get("/api/routines/runs")
    async def routines_runs(profile_id: str | None = None, routine_id: str | None = None, limit: int = 30):
        return {"runs": routine_runs(profile_id, routine_id, limit)}

    @r.get("/api/routines/{rid}/preview")
    async def routine_preview(rid: str):
        row = _one("SELECT * FROM routines WHERE id=?", (rid,))
        if not row:
            raise HTTPException(404, "routine not found")
        return preview_routine(_routine_dict(row))

    @r.post("/api/routines/{rid}/run")
    async def routine_run(rid: str, body: RoutineRunIn, _: None = Depends(require_chat_auth)):
        try:
            return execute_routine(rid, confirmed=body.confirmed, device_id=body.device_id, profile_id=body.profile_id)
        except Exception as e:
            raise _http(e)

    @r.get("/api/timers")
    async def timers_get(profile_id: str | None = None, device_id: str | None = None, include_done: bool = False):
        return {"timers": list_timers(profile_id, device_id, include_done)}

    @r.post("/api/timers")
    async def timers_post(body: TimerIn, _: None = Depends(require_chat_auth)):
        secs = body.seconds if body.seconds is not None else (body.duration_sec if body.duration_sec is not None else 60)
        return {"ok": True, "timer": add_timer(body.profile_id, body.device_id, label=body.label, seconds=float(secs), kind=body.kind, steps=body.steps)}

    @r.get("/api/timers/due")
    async def timers_due(profile_id: str | None = None, device_id: str | None = None):
        return {"timers": claim_due_timers(profile_id, device_id), "checked_at": _now()}

    @r.post("/api/timers/{tid}/{action}")
    async def timer_action(tid: str, action: str, profile_id: str | None = None, _: None = Depends(require_chat_auth)):
        try:
            out = update_timer(tid, action, profile_id)
        except Exception as e:
            raise _http(e)
        if not out:
            raise HTTPException(404, "timer not found")
        return {"ok": True, "timer": out}

    @r.get("/api/tasks")
    async def tasks_get(profile_id: str | None = None, include_done: bool = False):
        return {"tasks": list_tasks(profile_id, include_done), "templates": list(_WALKTHROUGH_TEMPLATES.keys())}

    @r.post("/api/tasks")
    async def tasks_post(body: TaskIn, _: None = Depends(require_chat_auth)):
        try:
            return {"ok": True, "task": create_task(body.profile_id, title=body.title, steps=body.steps, template=body.template)}
        except Exception as e:
            raise _http(e)

    @r.get("/api/tasks/{tid}")
    async def task_get(tid: str):
        t = get_task(tid)
        if not t:
            raise HTTPException(404, "task not found")
        return {"task": t}

    @r.post("/api/tasks/{tid}/step")
    async def task_step(tid: str, body: TaskStepIn, _: None = Depends(require_chat_auth)):
        try:
            out = step_task(tid, action=body.action, index=body.index, profile_id=body.profile_id)
        except Exception as e:
            raise _http(e)
        if not out:
            raise HTTPException(404, "task not found")
        return {"ok": True, "task": out}

    @r.delete("/api/tasks/{tid}")
    async def task_delete(tid: str, profile_id: str | None = None, _: None = Depends(require_chat_auth)):
        row = _one("SELECT * FROM task_progress WHERE id=?", (tid,))
        if not row or (profile_id and row["profile_id"] != _profile(profile_id)):
            raise HTTPException(404, "task not found")
        _exec("DELETE FROM task_progress WHERE id=?", (tid,))
        return {"ok": True, "deleted": True}

    @r.get("/api/notes")
    async def notes_get(profile_id: str | None = None):
        return {"notes": list_notes(profile_id)}

    @r.post("/api/notes")
    async def notes_post(body: NoteIn, _: None = Depends(require_chat_auth)):
        try:
            return {"ok": True, "note": add_note(content=body.content, profile_id=body.profile_id, device_id=body.device_id, client_id=body.client_id)}
        except ValueError as e:
            raise _http(e)

    @r.patch("/api/notes/{nid}")
    async def notes_patch(nid: str, body: NoteUpdateIn, _: None = Depends(require_chat_auth)):
        try:
            out = update_note(nid, content=body.content, profile_id=body.profile_id)
        except ValueError as e:
            raise _http(e)
        if not out:
            raise HTTPException(404, "note not found")
        return {"ok": True, "note": out}

    @r.delete("/api/notes/{nid}")
    async def notes_delete(nid: str, profile_id: str | None = None, _: None = Depends(require_chat_auth)):
        row = _one("SELECT * FROM notes WHERE id=?", (nid,))
        if not row or (profile_id and row["profile_id"] != _profile(profile_id)):
            raise HTTPException(404, "note not found")
        _exec("DELETE FROM notes WHERE id=?", (nid,))
        return {"ok": True, "deleted": True}

    @r.get("/api/flashcards")
    async def cards_get(profile_id: str | None = None, deck: str | None = None, due_only: bool = False, subject: str | None = None):
        return {"cards": list_cards(profile_id, deck, due_only, subject)}

    @r.post("/api/flashcards")
    async def cards_post(body: CardIn, _: None = Depends(require_chat_auth)):
        try:
            return {"ok": True, "card": add_card(front=body.front, back=body.back, deck=body.deck, subject=body.subject, profile_id=body.profile_id)}
        except ValueError as e:
            raise _http(e)

    @r.post("/api/flashcards/review")
    async def cards_review(body: CardReviewIn, _: None = Depends(require_chat_auth)):
        try:
            out = review_card(body.id, body.grade, body.profile_id)
        except ValueError as e:
            raise _http(e)
        if not out:
            raise HTTPException(404, "card not found")
        return {"ok": True, "card": out}

    @r.delete("/api/flashcards/{cid}")
    async def cards_delete(cid: str, profile_id: str | None = None, _: None = Depends(require_chat_auth)):
        row = _one("SELECT * FROM flashcards WHERE id=?", (cid,))
        if not row or (profile_id and row["profile_id"] != _profile(profile_id)):
            raise HTTPException(404, "card not found")
        _exec("DELETE FROM flashcard_log WHERE card_id=?", (cid,))
        _exec("DELETE FROM flashcards WHERE id=?", (cid,))
        return {"ok": True, "deleted": True}

    @r.get("/api/flashcards/export")
    async def cards_export(deck: str = "default", profile_id: str = "default"):
        return export_deck(deck, profile_id)

    @r.post("/api/flashcards/import")
    async def cards_import(body: DeckImportIn, _: None = Depends(require_chat_auth)):
        try:
            return import_deck(body.model_dump(), body.profile_id, replace=body.replace)
        except ValueError as e:
            raise _http(e)

    @r.get("/api/handoff/state")
    async def handoff_state(profile_id: str | None = None, device_id: str | None = None):
        return presence_state(profile_id, device_id)

    @r.post("/api/devices/presence")
    async def presence_post(body: PresenceIn, _: None = Depends(require_chat_auth)):
        try:
            return {"ok": True, **update_presence(body.device_id, body.profile_id, label=body.label, conversation_id=body.conversation_id, active_speaker=body.active_speaker, expected_updated_at=body.expected_updated_at)}
        except Exception as e:
            raise _http(e)

    @r.post("/api/handoff")
    async def handoff_create(body: HandoffIn, _: None = Depends(require_chat_auth)):
        try:
            return {"ok": True, **create_handoff(body.conversation_id, body.profile_id, body.from_device, body.ttl_seconds)}
        except Exception as e:
            raise _http(e)

    @r.get("/api/handoff/{code}")
    async def handoff_get(code: str):
        row = _handoff_row(code)
        if not row:
            raise HTTPException(404, "handoff code not found")
        return {"ok": True, "code": row["code"], "status": row["status"], "conversation_id": row["conversation_id"], "profile_id": row["profile_id"], "expires_at": row["expires_at"], "accepted_by": row.get("accepted_by")}

    @r.post("/api/coop/rooms")
    async def coop_create(body: CoopCreateIn, _: None = Depends(require_chat_auth)):
        try:
            return create_coop_room(body.game, body.device_id, body.profile_id, body.label, body.prompt)
        except Exception as e:
            raise _http(e)

    @r.post("/api/coop/rooms/{code}/join")
    async def coop_join(code: str, body: CoopJoinIn, _: None = Depends(require_chat_auth)):
        try:
            return join_coop_room(code, body.device_id, body.profile_id, body.label)
        except Exception as e:
            raise _http(e)

    @r.get("/api/coop/rooms/{code}")
    async def coop_get(code: str, profile_id: str | None = None):
        try:
            payload = coop_payload(code.upper())
        except Exception as e:
            raise _http(e)
        if profile_id and payload["profile_id"] != _profile(profile_id):
            raise HTTPException(403, "co-op room belongs to another profile")
        return payload

    @r.post("/api/coop/rooms/{code}/action")
    async def coop_post_action(code: str, body: CoopActionIn, _: None = Depends(require_chat_auth)):
        try:
            return coop_action(code, body.device_id, body.profile_id, body.action, body.payload, body.version, body.idempotency_key)
        except Exception as e:
            raise _http(e)

    @r.post("/api/handoff/accept")
    async def handoff_accept(body: HandoffAcceptIn, _: None = Depends(require_chat_auth)):
        try:
            return accept_handoff(body.code, body.device_id, body.profile_id, body.label)
        except Exception as e:
            raise _http(e)

    @r.post("/api/handoff/{code}/revoke")
    async def handoff_revoke(code: str, profile_id: str | None = None, _: None = Depends(require_chat_auth)):
        row = _handoff_row(code)
        if not row or (profile_id and row["profile_id"] != _profile(profile_id)):
            raise HTTPException(404, "handoff code not found")
        _exec("UPDATE handoff_codes SET status='revoked' WHERE code=?", (row["code"],))
        return {"ok": True, "code": row["code"], "status": "revoked"}

    @r.get("/api/briefing/v2")
    async def briefing_v2(profile_id: str | None = None, device_id: str | None = None):
        return briefing_data(cfg_getter(), profile_id, device_id)

    @r.get("/api/samwise/receipts")
    async def samwise_receipts(limit: int = 20):
        return {"receipts": list_bridge_receipts(limit)}

    @r.post("/api/companion/bridge/preview")
    async def bridge_preview(body: dict):
        text = str(body.get("text") or "").strip()[:2000]
        return {
            "action": "samwise.speak", "text": text, "requires_approval": True,
            "auth": "Samwise Bridge token / paired tab required",
            "note": "No automatic inbound ChatGPT turn is created. The paired tab receives only this reviewed text.",
            "chars": len(text),
        }

    _vision_cancel_keys: set[str] = set()

    @r.post("/api/vision/cancel")
    async def vision_cancel(key: str = "", _: None = Depends(require_chat_auth)):
        k = (key or "").strip()[:120]
        if k:
            _vision_cancel_keys.add(k)
            return {"ok": True, "cancelled": True, "key": k}
        return {"ok": False, "detail": "cancel key required"}

    @r.post("/api/vision/compare")
    async def vision_compare(
        request: Request,
        x_kpc_request_id: str = Header(default=""),
        image_a: UploadFile = File(...),
        image_b: UploadFile = File(...),
        question: str = Form(default="What changed between these two snapshots?"),
        mode: str = Form(default="object"),
        profile_id: str = Form(default="default"),
        device_id: str = Form(default=""),
        conversation_id: str = Form(default=""),
        save_context: bool = Form(default=False),
        _: None = Depends(require_chat_auth),
    ):
        cfg = cfg_getter()
        vs = vis._settings(cfg)
        max_bytes = int(vs.get("max_image_bytes") or 8 * 1024 * 1024)
        raw_a = await image_a.read(max_bytes + 1)
        raw_b = await image_b.read(max_bytes + 1)
        if len(raw_a) > max_bytes or len(raw_b) > max_bytes:
            raise HTTPException(413, "image too large")
        if not raw_a or not raw_b:
            raise HTTPException(400, "two images are required")
        worker_mode = mode if mode in ("object", "label", "screen") else "object"
        prof = _profile(profile_id)
        q = (question or "What changed between these two snapshots?").strip()[:500]
        hash_a = hashlib.sha256(raw_a).hexdigest()
        hash_b = hashlib.sha256(raw_b).hexdigest()
        if hash_a == hash_b:
            out = {
                "ok": True, "answer": "The two snapshots have identical image data, so I cannot see any visible change. If you expected a change, check the camera angle or lighting.",
                "changes": [], "uncertain": True, "identical": True, "mode": worker_mode,
                "first": None, "second": None, "total_ms": 0, "frame_retained": False,
                "context_saved": False, "memory_enabled": mem.memory_enabled(), "images_saved": False,
            }
            return out
        t0 = time.time()
        # Describe each still image on its own (neutral prompt) so the worker
        # never receives a single frame with a two-frame "what changed" prompt.
        describe = {
            "screen": "List the visible windows, dialogs, buttons, labels and text in this screen image. Be concise and factual.",
            "label": "Read the visible labels and text in this image. Be concise and factual.",
        }.get(worker_mode, "Describe the visible objects, colors, text and positions in this image in 1-2 short sentences. Be factual and concise.")
        cancel_key = (x_kpc_request_id or "").strip()[:120]

        async def _cancellable(coro):
            task = asyncio.create_task(coro)
            reason = ""
            try:
                while not task.done():
                    done, _ = await asyncio.wait({task}, timeout=0.15)
                    if done:
                        break
                    if cancel_key and cancel_key in _vision_cancel_keys:
                        reason = "cancelled by Stop request; vision compare worker reaped"
                        break
                    if await request.is_disconnected():
                        reason = "client disconnected; vision compare cancelled and worker reaped"
                        break
                if reason:
                    task.cancel()
                    try:
                        await task
                    except BaseException:
                        pass
                    await vis.cancel_remote(cfg)
                    raise HTTPException(499, reason)
                return task.result()
            except asyncio.CancelledError:
                task.cancel()
                try:
                    await task
                except BaseException:
                    pass
                raise
            finally:
                if cancel_key:
                    _vision_cancel_keys.discard(cancel_key)

        try:
            first = await _cancellable(vis.analyze(cfg, raw_a, question=describe, mode=worker_mode, context=q, ocr=True))
            second = await _cancellable(vis.analyze(cfg, raw_b, question=describe, mode=worker_mode, context=q, ocr=True))
        except HTTPException:
            raise
        except Exception as e:
            raise HTTPException(503, f"Vision comparison unavailable: {type(e).__name__}: {e}")

        _stop = {
            "the", "and", "for", "are", "but", "not", "with", "from", "that", "this", "these", "those",
            "there", "their", "they", "them", "then", "than", "into", "onto", "over", "under", "between",
            "have", "has", "had", "was", "were", "been", "being", "will", "would", "could", "should",
            "can", "may", "might", "must", "same", "both", "each", "also", "only", "other", "another",
            "image", "images", "snapshot", "snapshots", "photo", "photos", "picture", "pictures", "photo-",
            "visible", "appears", "appear", "seems", "seem", "looks", "look", "shows", "show", "shown",
            "nothing", "changed", "change", "changes", "color", "colour", "position", "size", "identical",
            "detected", "remain", "remains", "described", "description", "see", "seen", "view", "frame",
            "first", "second", "one", "two", "still", "left", "right", "top", "bottom", "near", "very",
            "about", "after", "before", "while", "when", "what", "which", "where", "whose", "that's",
        }

        def _words(v: dict) -> set[str]:
            text = " ".join(str(x or "") for x in (v.get("answer"), v.get("ocr_text")))
            return {w for w in re.findall(r"[a-z0-9']+", text.lower()) if len(w) > 2 and w not in _stop}

        wa, wb = _words(first), _words(second)
        added = sorted(wb - wa)[:8]
        removed = sorted(wa - wb)[:8]
        changes: list[str] = []
        if added:
            changes.append("Reported only for the second snapshot: " + ", ".join(added) + ".")
        if removed:
            changes.append("Reported only for the first snapshot: " + ", ".join(removed) + ".")
        if not changes:
            changes.append("The two descriptions have no clear wording difference; a real change is not established.")
        answer = (
            "First snapshot: " + str(first.get("answer") or first.get("ocr_text") or "no clear observation") + "\n"
            "Second snapshot: " + str(second.get("answer") or second.get("ocr_text") or "no clear observation") + "\n"
            "What visibly changed (with uncertainty; based only on two still images): " + " ".join(changes)
        )
        out = {
            "ok": True, "answer": answer, "changes": changes, "uncertain": True, "identical": False,
            "mode": worker_mode, "first": first, "second": second,
            "total_ms": round((time.time() - t0) * 1000), "frame_retained": False,
            "images_saved": False, "context_saved": False, "memory_enabled": mem.memory_enabled(),
            "question": q,
        }
        if save_context and conversation_id and mem.memory_enabled():
            saved = mem.set_vision_context(conversation_id, "Compare observations: " + answer[:850], save_ocr=False)
            out["context_saved"] = bool(saved)
        return out

    @r.get("/api/companion/status")
    async def companion_status(profile_id: str | None = None):
        prof = _profile(profile_id)
        return {
            "version": "2.1", "local_first": True,
            "features": [
                "indexed_memory_recall", "structured_conversation_digests", "memory_proposals",
                "memory_conflicts", "memory_expiry", "continuity_butler", "teach_me",
                "allowlisted_routines", "timers_tasks", "briefing_v2", "flashcards_spaced_repetition",
                "notes", "device_handoff", "compare_observations", "bridge_receipts",
                "vision_lab", "coop_game_rooms", "gesture_landmark_opt_in", "voice_prefetch_recovery",
                "semantic_recall_optional",
            ],
            "profile_id": prof,
            "counts": {
                "facts": len(mem.list_facts(limit=200, profile_id=prof)),
                "proposals": len(list_proposals(prof, "proposed")),
                "conflicts": len(list_conflicts(prof, "open")),
                "continuity_open": len(list_continuity(prof, "open")),
                "skills": len(list_skills(prof)),
                "routines": len(list_routines(prof)),
                "timers_active": len(list_timers(prof)),
                "tasks_active": len(list_tasks(prof)),
                "notes": len(list_notes(prof)),
                "flashcards": len(list_cards(prof)),
            },
            "quiet_hours": quiet_hours(cfg_getter()),
            "memory_enabled": mem.memory_enabled(),
            "semantic_recall": {
                "enabled": bool(mem.embeddings_settings(cfg_getter())["enabled"]),
                "model": mem.embeddings_settings(cfg_getter())["model"],
                "mode": "optional remote LAN embeddings + local vectors; falls back to FTS5 keyword recall",
            },
            "gesture_landmarks": "opt-in prototype (MediaPipe local assets); contour default",
            "vision_lab": ["workbench_detective", "i_spy", "scavenger_hunt", "screen_pair_reader"],
            "coop_games": "household game rooms with simulated-device tests",
        }

    @r.get("/api/companion/bridge/receipts")
    async def bridge_receipts_get(limit: int = 20):
        return {"receipts": list_bridge_receipts(limit)}

    return r
