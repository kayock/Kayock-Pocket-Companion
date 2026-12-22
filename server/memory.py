"""SQLite conversation history, durable memory, reminders, games and device sync.

LOOI Ultra keeps live conversation context separate from durable memories:
- messages with conversation_id belong to an explicit conversation thread.
- facts are durable, carry provenance (`source`), and can be edited or forgotten.
- memory can be turned off globally; raw mic/camera/screen input is never stored.
- profiles keep unrelated users' facts separate.
"""

from __future__ import annotations

import json
import re
import sqlite3
import threading
import time
import uuid
from typing import Any

from .config import DATA_DIR

DB_PATH = DATA_DIR / "companion.db"
_lock = threading.RLock()


def _connect() -> sqlite3.Connection:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(DB_PATH), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    return conn


def _columns(conn: sqlite3.Connection, table: str) -> set[str]:
    try:
        return {r["name"] for r in conn.execute(f"PRAGMA table_info({table})").fetchall()}
    except Exception:
        return set()


def init_db() -> None:
    with _lock:
        conn = _connect()
        try:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS devices (
                    id TEXT PRIMARY KEY,
                    label TEXT NOT NULL,
                    created_at REAL NOT NULL,
                    last_seen REAL NOT NULL,
                    meta_json TEXT NOT NULL DEFAULT '{}'
                );
                CREATE TABLE IF NOT EXISTS messages (
                    id TEXT PRIMARY KEY,
                    device_id TEXT,
                    role TEXT NOT NULL,
                    content TEXT NOT NULL,
                    created_at REAL NOT NULL,
                    meta_json TEXT NOT NULL DEFAULT '{}'
                );
                CREATE INDEX IF NOT EXISTS idx_messages_created
                    ON messages(created_at);
                CREATE TABLE IF NOT EXISTS facts (
                    id TEXT PRIMARY KEY,
                    subject TEXT NOT NULL DEFAULT 'user',
                    content TEXT NOT NULL,
                    weight REAL NOT NULL DEFAULT 1.0,
                    created_at REAL NOT NULL,
                    updated_at REAL NOT NULL,
                    device_id TEXT,
                    pinned INTEGER NOT NULL DEFAULT 0
                );
                CREATE TABLE IF NOT EXISTS enrollments (
                    id TEXT PRIMARY KEY,
                    label TEXT NOT NULL,
                    consent INTEGER NOT NULL DEFAULT 0,
                    embedding_json TEXT NOT NULL,
                    created_at REAL NOT NULL
                );
                CREATE TABLE IF NOT EXISTS settings_kv (
                    key TEXT PRIMARY KEY,
                    value_json TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS conversations (
                    id TEXT PRIMARY KEY,
                    device_id TEXT,
                    profile_id TEXT NOT NULL DEFAULT 'default',
                    title TEXT NOT NULL DEFAULT '',
                    summary TEXT NOT NULL DEFAULT '',
                    created_at REAL NOT NULL,
                    updated_at REAL NOT NULL
                );
                CREATE TABLE IF NOT EXISTS reminders (
                    id TEXT PRIMARY KEY,
                    device_id TEXT,
                    profile_id TEXT NOT NULL DEFAULT 'default',
                    text TEXT NOT NULL,
                    due_at REAL NOT NULL,
                    created_at REAL NOT NULL,
                    fired_at REAL,
                    acked_at REAL,
                    repeat_seconds REAL
                );
                CREATE TABLE IF NOT EXISTS game_sessions (
                    id TEXT PRIMARY KEY,
                    game TEXT NOT NULL,
                    device_id TEXT,
                    state_json TEXT NOT NULL DEFAULT '{}',
                    created_at REAL NOT NULL,
                    updated_at REAL NOT NULL
                );
                CREATE TABLE IF NOT EXISTS cable_notes (
                    id TEXT PRIMARY KEY,
                    profile_id TEXT NOT NULL DEFAULT 'default',
                    descriptor TEXT NOT NULL,
                    setup TEXT NOT NULL DEFAULT '',
                    result TEXT NOT NULL DEFAULT 'video worked',
                    content TEXT NOT NULL,
                    source TEXT NOT NULL DEFAULT 'user-test',
                    created_at REAL NOT NULL,
                    updated_at REAL NOT NULL
                );
                """
            )
            # Lightweight migrations for databases created by <= v1.4.1.
            mcols = _columns(conn, "messages")
            if "conversation_id" not in mcols:
                conn.execute("ALTER TABLE messages ADD COLUMN conversation_id TEXT")
            if "profile_id" not in mcols:
                conn.execute("ALTER TABLE messages ADD COLUMN profile_id TEXT NOT NULL DEFAULT 'default'")
            if "source_kind" not in mcols:
                conn.execute("ALTER TABLE messages ADD COLUMN source_kind TEXT NOT NULL DEFAULT ''")
            fcols = _columns(conn, "facts")
            if "source" not in fcols:
                conn.execute("ALTER TABLE facts ADD COLUMN source TEXT NOT NULL DEFAULT 'user'")
            if "profile_id" not in fcols:
                conn.execute("ALTER TABLE facts ADD COLUMN profile_id TEXT NOT NULL DEFAULT 'default'")
            if "conversation_id" not in fcols:
                conn.execute("ALTER TABLE facts ADD COLUMN conversation_id TEXT")
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id, created_at)"
            )
            # Backfill legacy v1.4.1 messages (no conversation_id) into explicit
            # conversations so old history stays visible after the upgrade.
            legacy = conn.execute(
                """SELECT COALESCE(device_id,'') AS did,
                          COALESCE(NULLIF(profile_id,''),'default') AS pid,
                          COUNT(*) AS n, MIN(created_at) AS first_at, MAX(created_at) AS last_at
                   FROM messages
                   WHERE conversation_id IS NULL OR conversation_id=''
                   GROUP BY did, pid"""
            ).fetchall()
            for r in legacy:
                did = r["did"] or ""
                pid = r["pid"] or "default"
                suffix = did[:16] if did else "unknown"
                if pid != "default":
                    suffix += "-" + re.sub(r"[^a-zA-Z0-9_-]", "", pid)[:12]
                conv_id = "legacy-" + suffix
                conn.execute(
                    """INSERT OR IGNORE INTO conversations
                       (id, device_id, profile_id, title, summary, created_at, updated_at)
                       VALUES (?,?,?,?,?,?,?)""",
                    (
                        conv_id,
                        did or None,
                        pid,
                        "Earlier conversation (v1.4.1)",
                        "",
                        r["first_at"] or time.time(),
                        r["last_at"] or time.time(),
                    ),
                )
                conn.execute(
                    """UPDATE messages SET conversation_id=?
                       WHERE (conversation_id IS NULL OR conversation_id='')
                         AND COALESCE(device_id,'')=? AND COALESCE(NULLIF(profile_id,''),'default')=?""",
                    (conv_id, did, pid),
                )
            conn.commit()
        finally:
            conn.close()


def upsert_device(device_id: str, label: str = "", meta: dict | None = None) -> dict:
    now = time.time()
    label = label or f"device-{device_id[:8]}"
    meta_json = json.dumps(meta or {})
    with _lock:
        conn = _connect()
        try:
            row = conn.execute("SELECT id, label FROM devices WHERE id=?", (device_id,)).fetchone()
            if row:
                next_label = label if label != f"device-{device_id[:8]}" else row["label"]
                conn.execute(
                    "UPDATE devices SET label=?, last_seen=?, meta_json=? WHERE id=?",
                    (next_label, now, meta_json, device_id),
                )
                label = next_label
            else:
                conn.execute(
                    "INSERT INTO devices(id,label,created_at,last_seen,meta_json) VALUES(?,?,?,?,?)",
                    (device_id, label, now, now, meta_json),
                )
            conn.commit()
            return {"id": device_id, "label": label, "last_seen": now}
        finally:
            conn.close()


def list_devices() -> list[dict]:
    with _lock:
        conn = _connect()
        try:
            rows = conn.execute(
                "SELECT id,label,created_at,last_seen,meta_json FROM devices ORDER BY last_seen DESC"
            ).fetchall()
            return [
                {
                    "id": r["id"],
                    "label": r["label"],
                    "created_at": r["created_at"],
                    "last_seen": r["last_seen"],
                    "meta": json.loads(r["meta_json"] or "{}"),
                }
                for r in rows
            ]
        finally:
            conn.close()


def add_message(
    role: str,
    content: str,
    device_id: str | None = None,
    meta: dict | None = None,
    *,
    conversation_id: str | None = None,
    profile_id: str = "default",
    source_kind: str = "",
) -> dict:
    mid = str(uuid.uuid4())
    now = time.time()
    with _lock:
        conn = _connect()
        try:
            conn.execute(
                """INSERT INTO messages(id,device_id,role,content,created_at,meta_json,conversation_id,profile_id,source_kind)
                   VALUES(?,?,?,?,?,?,?,?,?)""",
                (
                    mid,
                    device_id,
                    role,
                    content,
                    now,
                    json.dumps(meta or {}),
                    conversation_id,
                    profile_id or "default",
                    source_kind or "",
                ),
            )
            conn.commit()
            return {
                "id": mid,
                "role": role,
                "content": content,
                "created_at": now,
                "device_id": device_id,
                "conversation_id": conversation_id,
                "source": source_kind,
            }
        finally:
            conn.close()


def recent_messages(
    limit: int = 40, device_id: str | None = None, *, profile_id: str | None = None
) -> list[dict]:
    """Recent messages for a device. Unrelated devices/profiles are not mixed."""
    with _lock:
        conn = _connect()
        try:
            clauses: list[str] = []
            params: list[Any] = []
            if device_id:
                clauses.append("device_id=?")
                params.append(device_id)
            if profile_id:
                clauses.append("profile_id=?")
                params.append(profile_id)
            where = ("WHERE " + " AND ".join(clauses)) if clauses else ""
            rows = conn.execute(
                f"""SELECT id,device_id,role,content,created_at,meta_json,conversation_id,profile_id,source_kind
                    FROM messages {where} ORDER BY created_at DESC LIMIT ?""",
                (*params, limit),
            ).fetchall()
            out = []
            for r in reversed(rows):
                out.append(
                    {
                        "id": r["id"],
                        "device_id": r["device_id"],
                        "role": r["role"],
                        "content": r["content"],
                        "created_at": r["created_at"],
                        "meta": json.loads(r["meta_json"] or "{}"),
                        "conversation_id": r["conversation_id"],
                        "profile_id": r["profile_id"],
                        "source": r["source_kind"],
                    }
                )
            return out
        finally:
            conn.close()


# ---------- facts / durable memory ----------


def add_fact(
    content: str,
    subject: str = "user",
    weight: float = 1.0,
    device_id: str | None = None,
    pinned: bool = False,
    *,
    source: str = "user",
    profile_id: str = "default",
    conversation_id: str | None = None,
) -> dict:
    fid = str(uuid.uuid4())
    now = time.time()
    with _lock:
        conn = _connect()
        try:
            conn.execute(
                """
                INSERT INTO facts(id,subject,content,weight,created_at,updated_at,device_id,pinned,source,profile_id,conversation_id)
                VALUES(?,?,?,?,?,?,?,?,?,?,?)
                """,
                (
                    fid,
                    subject,
                    content,
                    weight,
                    now,
                    now,
                    device_id,
                    1 if pinned else 0,
                    source or "user",
                    profile_id or "default",
                    conversation_id,
                ),
            )
            conn.commit()
            return {
                "id": fid,
                "subject": subject,
                "content": content,
                "weight": weight,
                "pinned": bool(pinned),
                "source": source or "user",
                "profile_id": profile_id or "default",
                "conversation_id": conversation_id,
                "created_at": now,
                "updated_at": now,
            }
        finally:
            conn.close()


def list_facts(
    limit: int = 50, *, profile_id: str | None = None, include_off: bool = True
) -> list[dict]:
    if not include_off and not memory_enabled():
        return []
    with _lock:
        conn = _connect()
        try:
            if profile_id:
                rows = conn.execute(
                    """SELECT id,subject,content,weight,created_at,updated_at,device_id,pinned,source,profile_id,conversation_id
                       FROM facts WHERE profile_id=? ORDER BY pinned DESC, weight DESC, updated_at DESC LIMIT ?""",
                    (profile_id, limit),
                ).fetchall()
            else:
                rows = conn.execute(
                    """SELECT id,subject,content,weight,created_at,updated_at,device_id,pinned,source,profile_id,conversation_id
                       FROM facts ORDER BY pinned DESC, weight DESC, updated_at DESC LIMIT ?""",
                    (limit,),
                ).fetchall()
            out = []
            for r in rows:
                d = dict(r)
                d["pinned"] = bool(d.get("pinned"))
                out.append(d)
            return out
        finally:
            conn.close()


def get_fact(fact_id: str) -> dict | None:
    with _lock:
        conn = _connect()
        try:
            row = conn.execute(
                """SELECT id,subject,content,weight,created_at,updated_at,device_id,pinned,source,profile_id,conversation_id
                   FROM facts WHERE id=?""",
                (fact_id,),
            ).fetchone()
            if not row:
                return None
            d = dict(row)
            d["pinned"] = bool(d.get("pinned"))
            return d
        finally:
            conn.close()


def update_fact(
    fact_id: str, *, content: str | None = None, pinned: bool | None = None, subject: str | None = None
) -> dict | None:
    current = get_fact(fact_id)
    if not current:
        return None
    content = current["content"] if content is None else content.strip()
    if not content:
        return None
    pinned_val = current["pinned"] if pinned is None else bool(pinned)
    subject_val = current["subject"] if subject is None else subject
    with _lock:
        conn = _connect()
        try:
            conn.execute(
                "UPDATE facts SET content=?, pinned=?, subject=?, updated_at=? WHERE id=?",
                (content, 1 if pinned_val else 0, subject_val, time.time(), fact_id),
            )
            conn.commit()
        finally:
            conn.close()
    return get_fact(fact_id)


def delete_fact(fact_id: str) -> bool:
    with _lock:
        conn = _connect()
        try:
            cur = conn.execute("DELETE FROM facts WHERE id=?", (fact_id,))
            conn.commit()
            return cur.rowcount > 0
        finally:
            conn.close()


def memory_enabled() -> bool:
    val = get_kv("memory.enabled", True)
    return bool(val) if isinstance(val, bool) else True


def set_memory_enabled(enabled: bool) -> bool:
    set_kv("memory.enabled", bool(enabled))
    return bool(enabled)


def remember_enrollment(label: str, embedding: list[float], consent: bool) -> dict:
    eid = str(uuid.uuid4())
    now = time.time()
    with _lock:
        conn = _connect()
        try:
            conn.execute(
                "INSERT INTO enrollments(id,label,consent,embedding_json,created_at) VALUES(?,?,?,?,?)",
                (eid, label, 1 if consent else 0, json.dumps(embedding), now),
            )
            conn.commit()
            return {"id": eid, "label": label, "consent": consent}
        finally:
            conn.close()


def list_enrollments() -> list[dict]:
    with _lock:
        conn = _connect()
        try:
            rows = conn.execute(
                "SELECT id,label,consent,created_at FROM enrollments ORDER BY created_at DESC"
            ).fetchall()
            return [dict(r) for r in rows]
        finally:
            conn.close()


def delete_enrollment(eid: str) -> bool:
    with _lock:
        conn = _connect()
        try:
            cur = conn.execute("DELETE FROM enrollments WHERE id=?", (eid,))
            conn.commit()
            return cur.rowcount > 0
        finally:
            conn.close()


def get_kv(key: str, default: Any = None) -> Any:
    with _lock:
        conn = _connect()
        try:
            row = conn.execute("SELECT value_json FROM settings_kv WHERE key=?", (key,)).fetchone()
            if not row:
                return default
            return json.loads(row["value_json"])
        finally:
            conn.close()


def set_kv(key: str, value: Any) -> None:
    with _lock:
        conn = _connect()
        try:
            conn.execute(
                "INSERT INTO settings_kv(key,value_json) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json",
                (key, json.dumps(value)),
            )
            conn.commit()
        finally:
            conn.close()


def delete_kv(key: str) -> None:
    with _lock:
        conn = _connect()
        try:
            conn.execute("DELETE FROM settings_kv WHERE key=?", (key,))
            conn.commit()
        finally:
            conn.close()


def memory_prompt_block(limit: int = 12, *, profile_id: str | None = None) -> str:
    if not memory_enabled():
        return ""
    facts = list_facts(limit=limit, profile_id=profile_id)
    if not facts:
        return ""
    lines = ["Known facts about the user and world (durable memory):"]
    for f in facts:
        pin = " [pinned]" if f.get("pinned") else ""
        src = f" (source: {f.get('source') or 'user'})"
        lines.append(f"- ({f['subject']}){pin} {f['content']}{src}")
    return "\n".join(lines)


def extract_remember_command(text: str) -> str | None:
    t = (text or "").strip()
    lower = t.lower()
    for prefix in ("remember that ", "remember:", "please remember "):
        if lower.startswith(prefix):
            return t[len(prefix) :].strip()
    if lower.startswith("remember ") and len(t.split()) > 1:
        return t[9:].strip()
    return None


def extract_forget_command(text: str) -> str | None:
    t = (text or "").strip()
    lower = t.lower()
    for prefix in (
        "forget that ",
        "forget about ",
        "please forget ",
        "forget ",
    ):
        if lower.startswith(prefix) and len(t) > len(prefix) + 1:
            return t[len(prefix) :].strip().rstrip(".")
    return None


# ---------- conversations (explicit cross-device threads) ----------


def create_conversation(
    conv_id: str, device_id: str | None, profile_id: str = "default", title: str = ""
) -> dict:
    now = time.time()
    with _lock:
        conn = _connect()
        try:
            row = conn.execute("SELECT * FROM conversations WHERE id=?", (conv_id,)).fetchone()
            if row:
                return dict(row)
            conn.execute(
                "INSERT INTO conversations(id,device_id,profile_id,title,summary,created_at,updated_at) VALUES(?,?,?,?,?,?,?)",
                (conv_id, device_id, profile_id or "default", title or "Conversation", "", now, now),
            )
            conn.commit()
            return {
                "id": conv_id,
                "device_id": device_id,
                "profile_id": profile_id or "default",
                "title": title or "Conversation",
                "summary": "",
                "created_at": now,
                "updated_at": now,
            }
        finally:
            conn.close()


def get_conversation(conv_id: str) -> dict | None:
    if not conv_id:
        return None
    with _lock:
        conn = _connect()
        try:
            row = conn.execute("SELECT * FROM conversations WHERE id=?", (conv_id,)).fetchone()
            return dict(row) if row else None
        finally:
            conn.close()


def list_conversations(limit: int = 20, device_id: str | None = None) -> list[dict]:
    with _lock:
        conn = _connect()
        try:
            if device_id:
                rows = conn.execute(
                    "SELECT * FROM conversations WHERE device_id=? ORDER BY updated_at DESC LIMIT ?",
                    (device_id, limit),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT * FROM conversations ORDER BY updated_at DESC LIMIT ?", (limit,)
                ).fetchall()
            return [dict(r) for r in rows]
        finally:
            conn.close()


def add_turn(
    conv_id: str,
    role: str,
    content: str,
    device_id: str | None = None,
    *,
    profile_id: str = "default",
    meta: dict | None = None,
    source_kind: str = "",
) -> dict:
    if not get_conversation(conv_id):
        create_conversation(conv_id, device_id, profile_id)
    msg = add_message(
        role,
        content,
        device_id,
        meta,
        conversation_id=conv_id,
        profile_id=profile_id,
        source_kind=source_kind,
    )
    with _lock:
        conn = _connect()
        try:
            conn.execute("UPDATE conversations SET updated_at=? WHERE id=?", (time.time(), conv_id))
            conn.commit()
        finally:
            conn.close()
    _maintain_summary(conv_id)
    return msg


def conversation_turns(conv_id: str) -> list[dict]:
    if not conv_id:
        return []
    with _lock:
        conn = _connect()
        try:
            rows = conn.execute(
                """SELECT id,device_id,role,content,created_at,meta_json,conversation_id,profile_id,source_kind
                   FROM messages WHERE conversation_id=? ORDER BY created_at ASC""",
                (conv_id,),
            ).fetchall()
            return [
                {
                    "id": r["id"],
                    "device_id": r["device_id"],
                    "role": r["role"],
                    "content": r["content"],
                    "created_at": r["created_at"],
                    "meta": json.loads(r["meta_json"] or "{}"),
                    "profile_id": r["profile_id"],
                    "source": r["source_kind"],
                }
                for r in rows
            ]
        finally:
            conn.close()


def _short(text: str, n: int = 140) -> str:
    t = " ".join((text or "").split())
    return t if len(t) <= n else t[: n - 1].rstrip() + "…"


def _maintain_summary(conv_id: str, keep_recent: int = 16) -> None:
    """Fold older turns into a bounded rolling summary; recent turns stay exact.

    The summary is intentionally small (<=1400 chars) so a long conversation
    never resends an ever-growing transcript to the remote LAN model.
    """
    turns = conversation_turns(conv_id)
    if len(turns) <= keep_recent:
        return
    older = turns[:-keep_recent]
    pieces = [f"{t['role']}: {_short(t['content'], 110)}" for t in older if t["role"] in ("user", "assistant")]
    if not pieces:
        summary = ""
    else:
        head = pieces[:4]
        tail = pieces[-8:]
        body = " | ".join(head)
        if len(pieces) > len(head) + len(tail):
            body += " | … | " + " | ".join(tail)
        elif len(tail) > len(head):
            body += " | " + " | ".join(tail[len(head):])
        summary = ("Historical turns (condensed): " + body)[:1400].rstrip()
        if len(body) + 30 > 1400:
            summary = summary[:-1].rstrip() + "…"
    with _lock:
        conn = _connect()
        try:
            conn.execute("UPDATE conversations SET summary=? WHERE id=?", (summary, conv_id))
            conn.commit()
        finally:
            conn.close()


_WORD_RE = re.compile(r"[a-z0-9']+")
_STOP = {
    "the", "a", "an", "and", "or", "but", "to", "of", "in", "on", "for", "is", "are",
    "was", "were", "what", "who", "how", "why", "when", "where", "did", "do", "does",
    "i", "you", "we", "it", "this", "that", "my", "your", "about", "with", "have", "has",
    "me", "tell", "again", "remember", "said", "earlier", "our", "can", "could", "please",
}


def conversation_prompt_block(conv_id: str, query: str = "") -> str:
    """System-prompt context for long conversations: summary + early + relevant turns."""
    conv = get_conversation(conv_id)
    if not conv:
        return ""
    turns = conversation_turns(conv_id)
    if not turns:
        return ""
    parts: list[str] = []
    summary = (conv.get("summary") or "").strip()
    if summary:
        parts.append("Summary of earlier turns in this conversation:\n" + summary[:1200])
    # Always keep the opening turns available (early detail survival), even when
    # the model's recent-history window is small (e.g. Quick profile = 4 messages).
    opening = turns[:4]
    if len(turns) > 4 and opening:
        early = " | ".join(f"{t['role']}: {_short(t['content'], 200)}" for t in opening)
        parts.append("Opening of this conversation:\n" + early[:800])
    # Keyword-relevant earlier turns not in the recent window.
    qwords = {w for w in _WORD_RE.findall((query or "").lower()) if w not in _STOP and len(w) > 2}
    if qwords and len(turns) > 4:
        recent_ids = {t["id"] for t in turns[-8:]}
        scored: list[tuple[int, dict]] = []
        for t in turns[:-1]:
            if t["id"] in recent_ids:
                continue
            words = set(_WORD_RE.findall(t["content"].lower()))
            score = len(qwords & words)
            if score:
                scored.append((score, t))
        scored.sort(key=lambda x: -x[0])
        if scored:
            rel = " | ".join(
                f"{t['role']}: {_short(t['content'], 160)}" for _, t in scored[:3]
            )
            parts.append("Relevant earlier turns:\n" + rel[:600])
    if conv.get("device_id") and conv["device_id"] != "__shared__":
        parts.append(
            "This thread can be continued on another authorized device only when its conversation "
            "code is explicitly used. Do not mix unrelated device profiles."
        )
    return "\n\n".join(parts)[:2800]


def relevant_facts_prompt_block(
    query: str, *, profile_id: str | None = None, limit: int = 6, max_chars: int = 800
) -> str:
    """Bounded saved-fact block: pinned + query-relevant facts only."""
    if not memory_enabled():
        return ""
    facts = list_facts(limit=80, profile_id=profile_id)
    if not facts:
        return ""
    qwords = {w for w in _WORD_RE.findall((query or "").lower()) if w not in _STOP and len(w) > 2}
    scored: list[tuple[float, dict]] = []
    for f in facts:
        words = set(_WORD_RE.findall((f.get("content") or "").lower()))
        score = (2.0 if f.get("pinned") else 0.0) + float(len(qwords & words))
        if score > 0 or len(scored) < limit:
            scored.append((score, f))
    scored.sort(key=lambda x: (-x[0], -(x[1].get("weight") or 0), -(x[1].get("updated_at") or 0)))
    selected = [f for _, f in scored[: max(1, limit)]]
    lines = ["Relevant saved facts (durable memory):"]
    for f in selected:
        pin = " [pinned]" if f.get("pinned") else ""
        lines.append(f"- ({f.get('subject')}){pin} {_short(f.get('content') or '', 180)}")
    return "\n".join(lines)[:max_chars]


def conversation_history(conv_id: str, limit: int = 12) -> list[dict]:
    turns = conversation_turns(conv_id)
    return turns[-limit:] if limit > 0 else turns


# ---------- reminders ----------


def add_reminder(
    text: str, due_at: float, device_id: str | None = None, *, profile_id: str = "default", repeat_seconds: float | None = None
) -> dict:
    rid = str(uuid.uuid4())
    now = time.time()
    with _lock:
        conn = _connect()
        try:
            conn.execute(
                """INSERT INTO reminders(id,device_id,profile_id,text,due_at,created_at,fired_at,acked_at,repeat_seconds)
                   VALUES(?,?,?,?,?,?,?,?,?)""",
                (rid, device_id, profile_id or "default", text, due_at, now, None, None, repeat_seconds),
            )
            conn.commit()
            return get_reminder(rid) or {}
        finally:
            conn.close()


def get_reminder(rid: str) -> dict | None:
    with _lock:
        conn = _connect()
        try:
            row = conn.execute("SELECT * FROM reminders WHERE id=?", (rid,)).fetchone()
            return dict(row) if row else None
        finally:
            conn.close()


def list_reminders(
    device_id: str | None = None, *, profile_id: str | None = None, include_done: bool = False
) -> list[dict]:
    with _lock:
        conn = _connect()
        try:
            clauses = []
            params: list[Any] = []
            if device_id:
                clauses.append("device_id=?")
                params.append(device_id)
            if profile_id:
                clauses.append("profile_id=?")
                params.append(profile_id)
            if not include_done:
                clauses.append("acked_at IS NULL")
            where = ("WHERE " + " AND ".join(clauses)) if clauses else ""
            rows = conn.execute(
                f"SELECT * FROM reminders {where} ORDER BY due_at ASC LIMIT 100", tuple(params)
            ).fetchall()
            return [dict(r) for r in rows]
        finally:
            conn.close()


def due_reminders(
    now: float | None = None, device_id: str | None = None, *, profile_id: str | None = None
) -> list[dict]:
    """Reminders that are due and not acknowledged. Unacked reminders retry."""
    now = now if now is not None else time.time()
    items = list_reminders(device_id, profile_id=profile_id)
    out = []
    for r in items:
        if r["due_at"] > now:
            continue
        fired = r.get("fired_at")
        if fired and now - fired < 25:
            continue  # avoid spamming every poll within one retry window
        out.append(r)
    return out


def mark_reminder_fired(rid: str) -> None:
    with _lock:
        conn = _connect()
        try:
            conn.execute("UPDATE reminders SET fired_at=? WHERE id=?", (time.time(), rid))
            conn.commit()
        finally:
            conn.close()


def ack_reminder(rid: str) -> dict | None:
    with _lock:
        conn = _connect()
        try:
            row = conn.execute("SELECT * FROM reminders WHERE id=?", (rid,)).fetchone()
            if not row:
                return None
            now = time.time()
            if row["repeat_seconds"]:
                next_due = now + float(row["repeat_seconds"])
                conn.execute(
                    "UPDATE reminders SET due_at=?, fired_at=NULL, acked_at=NULL WHERE id=?",
                    (next_due, rid),
                )
            else:
                conn.execute("UPDATE reminders SET acked_at=?, fired_at=? WHERE id=?", (now, now, rid))
            conn.commit()
            return get_reminder(rid)
        finally:
            conn.close()


def delete_reminder(rid: str) -> bool:
    with _lock:
        conn = _connect()
        try:
            cur = conn.execute("DELETE FROM reminders WHERE id=?", (rid,))
            conn.commit()
            return cur.rowcount > 0
        finally:
            conn.close()


# ---------- games ----------


def save_game(game_id: str, game: str, state: dict, device_id: str | None = None) -> dict:
    now = time.time()
    with _lock:
        conn = _connect()
        try:
            conn.execute(
                """INSERT INTO game_sessions(id,game,device_id,state_json,created_at,updated_at)
                   VALUES(?,?,?,?,?,?)
                   ON CONFLICT(id) DO UPDATE SET state_json=excluded.state_json, updated_at=excluded.updated_at""",
                (game_id, game, device_id, json.dumps(state), now, now),
            )
            conn.commit()
            return {"id": game_id, "game": game, "state": state, "device_id": device_id}
        finally:
            conn.close()


# ---------- cable test notes (explicit user results, never camera frames) ----------


def add_cable_note(
    *,
    content: str,
    descriptor: str = "unmarked",
    setup: str = "",
    result: str = "video worked",
    profile_id: str = "default",
    source: str = "user-test",
) -> dict:
    nid = str(uuid.uuid4())
    now = time.time()
    with _lock:
        conn = _connect()
        try:
            conn.execute(
                """INSERT INTO cable_notes(id,profile_id,descriptor,setup,result,content,source,created_at,updated_at)
                   VALUES(?,?,?,?,?,?,?,?,?)""",
                (
                    nid,
                    profile_id or "default",
                    descriptor or "unmarked",
                    setup or "",
                    result or "video worked",
                    content.strip(),
                    source or "user-test",
                    now,
                    now,
                ),
            )
            conn.commit()
            return get_cable_note(nid) or {}
        finally:
            conn.close()


def get_cable_note(note_id: str) -> dict | None:
    with _lock:
        conn = _connect()
        try:
            row = conn.execute("SELECT * FROM cable_notes WHERE id=?", (note_id,)).fetchone()
            return dict(row) if row else None
        finally:
            conn.close()


def list_cable_notes(profile_id: str | None = None, limit: int = 50) -> list[dict]:
    with _lock:
        conn = _connect()
        try:
            if profile_id:
                rows = conn.execute(
                    "SELECT * FROM cable_notes WHERE profile_id=? ORDER BY updated_at DESC LIMIT ?",
                    (profile_id, limit),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT * FROM cable_notes ORDER BY updated_at DESC LIMIT ?", (limit,)
                ).fetchall()
            return [dict(r) for r in rows]
        finally:
            conn.close()


def update_cable_note(
    note_id: str,
    *,
    content: str | None = None,
    descriptor: str | None = None,
    setup: str | None = None,
    result: str | None = None,
) -> dict | None:
    current = get_cable_note(note_id)
    if not current:
        return None
    content = current["content"] if content is None else content.strip()
    if not content:
        return None
    with _lock:
        conn = _connect()
        try:
            conn.execute(
                "UPDATE cable_notes SET content=?, descriptor=?, setup=?, result=?, updated_at=? WHERE id=?",
                (
                    content,
                    current["descriptor"] if descriptor is None else descriptor,
                    current["setup"] if setup is None else setup,
                    current["result"] if result is None else result,
                    time.time(),
                    note_id,
                ),
            )
            conn.commit()
            return get_cable_note(note_id)
        finally:
            conn.close()


def delete_cable_note(note_id: str) -> bool:
    with _lock:
        conn = _connect()
        try:
            cur = conn.execute("DELETE FROM cable_notes WHERE id=?", (note_id,))
            conn.commit()
            return cur.rowcount > 0
        finally:
            conn.close()


def get_game(game_id: str) -> dict | None:
    with _lock:
        conn = _connect()
        try:
            row = conn.execute("SELECT * FROM game_sessions WHERE id=?", (game_id,)).fetchone()
            if not row:
                return None
            return {
                "id": row["id"],
                "game": row["game"],
                "device_id": row["device_id"],
                "state": json.loads(row["state_json"] or "{}"),
                "created_at": row["created_at"],
                "updated_at": row["updated_at"],
            }
        finally:
            conn.close()
