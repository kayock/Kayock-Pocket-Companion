"""SQLite conversation history, durable memory, reminders, games and device sync.

LOOI Ultra keeps live conversation context separate from durable memories:
- messages with conversation_id belong to an explicit conversation thread.
- facts are durable, carry provenance (`source`), and can be edited or forgotten.
- memory can be turned off globally; raw mic/camera/screen input is never stored.
- profiles keep unrelated users' facts separate.
"""

from __future__ import annotations

import hashlib
import ipaddress
import json
import math
import re
import socket
import sqlite3
import threading
import time
import urllib.parse
import urllib.request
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
                    summarized_count INTEGER NOT NULL DEFAULT 0,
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
            if "expires_at" not in fcols:
                conn.execute("ALTER TABLE facts ADD COLUMN expires_at REAL")
            ccols = _columns(conn, "conversations")
            if "summarized_count" not in ccols:
                conn.execute(
                    "ALTER TABLE conversations ADD COLUMN summarized_count INTEGER NOT NULL DEFAULT 0"
                )
            rcols = _columns(conn, "reminders")
            if "snooze_of" not in rcols:
                conn.execute("ALTER TABLE reminders ADD COLUMN snooze_of TEXT")
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id, created_at)"
            )
            # Indexed full-text recall (FTS5, local SQLite). Triggers keep it in sync
            # with facts and conversation turns, including corrections/deletions.
            conn.execute(
                """CREATE VIRTUAL TABLE IF NOT EXISTS memory_fts USING fts5(
                       kind UNINDEXED, ref_id UNINDEXED, profile_id UNINDEXED,
                       conversation_id UNINDEXED, content, tokenize='unicode61 remove_diacritics 2')"""
            )
            conn.execute(
                """CREATE TABLE IF NOT EXISTS memory_embeddings (
                       kind TEXT NOT NULL, ref_id TEXT NOT NULL,
                       profile_id TEXT NOT NULL DEFAULT 'default',
                       content_hash TEXT NOT NULL, dim INTEGER NOT NULL,
                       vector_json TEXT NOT NULL, updated_at REAL NOT NULL,
                       PRIMARY KEY (kind, ref_id))"""
            )
            conn.executescript(
                """
                CREATE TRIGGER IF NOT EXISTS emb_facts_ad AFTER DELETE ON facts BEGIN
                    DELETE FROM memory_embeddings WHERE kind='fact' AND ref_id=old.id;
                END;
                CREATE TRIGGER IF NOT EXISTS emb_facts_au AFTER UPDATE OF content ON facts BEGIN
                    DELETE FROM memory_embeddings WHERE kind='fact' AND ref_id=old.id;
                END;
                CREATE TRIGGER IF NOT EXISTS emb_msg_ad AFTER DELETE ON messages BEGIN
                    DELETE FROM memory_embeddings WHERE kind='turn' AND ref_id=old.id;
                END;
                CREATE TRIGGER IF NOT EXISTS emb_msg_au AFTER UPDATE OF content ON messages BEGIN
                    DELETE FROM memory_embeddings WHERE kind='turn' AND ref_id=old.id;
                END;
                CREATE TRIGGER IF NOT EXISTS fts_facts_ai AFTER INSERT ON facts BEGIN
                    INSERT INTO memory_fts(kind,ref_id,profile_id,conversation_id,content)
                    VALUES('fact',new.id,COALESCE(new.profile_id,'default'),new.conversation_id,new.content);
                END;
                CREATE TRIGGER IF NOT EXISTS fts_facts_au AFTER UPDATE ON facts BEGIN
                    DELETE FROM memory_fts WHERE kind='fact' AND ref_id=old.id;
                    INSERT INTO memory_fts(kind,ref_id,profile_id,conversation_id,content)
                    VALUES('fact',new.id,COALESCE(new.profile_id,'default'),new.conversation_id,new.content);
                END;
                CREATE TRIGGER IF NOT EXISTS fts_facts_ad AFTER DELETE ON facts BEGIN
                    DELETE FROM memory_fts WHERE kind='fact' AND ref_id=old.id;
                END;
                CREATE TRIGGER IF NOT EXISTS fts_msg_ai AFTER INSERT ON messages
                WHEN new.role IN ('user','assistant') AND COALESCE(new.source_kind,'') NOT IN ('local-error','error','web-error') BEGIN
                    INSERT INTO memory_fts(kind,ref_id,profile_id,conversation_id,content)
                    VALUES('turn',new.id,COALESCE(NULLIF(new.profile_id,''),'default'),new.conversation_id,new.content);
                END;
                CREATE TRIGGER IF NOT EXISTS fts_msg_ad AFTER DELETE ON messages BEGIN
                    DELETE FROM memory_fts WHERE kind='turn' AND ref_id=old.id;
                END;
                """
            )
            # Backfill FTS rows for databases created before v2.1 (idempotent).
            conn.execute(
                """INSERT INTO memory_fts(kind,ref_id,profile_id,conversation_id,content)
                   SELECT 'fact', f.id, COALESCE(f.profile_id,'default'), f.conversation_id, f.content
                   FROM facts f WHERE NOT EXISTS (
                       SELECT 1 FROM memory_fts m WHERE m.kind='fact' AND m.ref_id=f.id)"""
            )
            conn.execute(
                """INSERT INTO memory_fts(kind,ref_id,profile_id,conversation_id,content)
                   SELECT 'turn', m.id, COALESCE(NULLIF(m.profile_id,''),'default'), m.conversation_id, m.content
                   FROM messages m WHERE m.role IN ('user','assistant')
                     AND COALESCE(m.source_kind,'') NOT IN ('local-error','error','web-error')
                     AND NOT EXISTS (
                       SELECT 1 FROM memory_fts f WHERE f.kind='turn' AND f.ref_id=m.id)"""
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
    with _lock:
        conn = _connect()
        try:
            row = conn.execute("SELECT id, label, meta_json FROM devices WHERE id=?", (device_id,)).fetchone()
            merged: dict[str, Any] = {}
            if row:
                try:
                    merged = json.loads(row["meta_json"] or "{}")
                    if not isinstance(merged, dict):
                        merged = {}
                except (TypeError, ValueError):
                    merged = {}
            # Durable device capabilities/platform merge across partial registrations.
            incoming = dict(meta or {})
            for k, v in incoming.items():
                if k == "capabilities" and isinstance(v, list):
                    prev = merged.get("capabilities") if isinstance(merged.get("capabilities"), list) else []
                    merged[k] = list(dict.fromkeys([*prev, *v]))
                elif v not in (None, ""):
                    merged[k] = v
            if not merged.get("capabilities") and isinstance(merged.get("capabilities"), list):
                merged.pop("capabilities", None)
            meta_json = json.dumps(merged)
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
            return {"id": device_id, "label": label, "last_seen": now, "meta": merged}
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
    expires_at: float | None = None,
) -> dict:
    fid = str(uuid.uuid4())
    now = time.time()
    with _lock:
        conn = _connect()
        try:
            conn.execute(
                """
                INSERT INTO facts(id,subject,content,weight,created_at,updated_at,device_id,pinned,source,profile_id,conversation_id,expires_at)
                VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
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
                    expires_at,
                ),
            )
            conn.commit()
            _schedule_embedding_index()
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
                "expires_at": expires_at,
            }
        finally:
            conn.close()


def list_facts(
    limit: int = 50, *, profile_id: str | None = None, include_off: bool = True
) -> list[dict]:
    if not include_off and not memory_enabled():
        return []
    now = time.time()
    with _lock:
        conn = _connect()
        try:
            # Expired facts are invisible and cleaned up lazily (never in derived summaries).
            conn.execute("DELETE FROM facts WHERE expires_at IS NOT NULL AND expires_at <= ?", (now,))
            conn.commit()
            cols = "id,subject,content,weight,created_at,updated_at,device_id,pinned,source,profile_id,conversation_id,expires_at"
            if profile_id:
                rows = conn.execute(
                    f"""SELECT {cols} FROM facts WHERE profile_id=?
                        ORDER BY pinned DESC, weight DESC, updated_at DESC LIMIT ?""",
                    (profile_id, limit),
                ).fetchall()
            else:
                rows = conn.execute(
                    f"""SELECT {cols} FROM facts
                        ORDER BY pinned DESC, weight DESC, updated_at DESC LIMIT ?""",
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
                """SELECT id,subject,content,weight,created_at,updated_at,device_id,pinned,source,profile_id,conversation_id,expires_at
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


def invalidate_derived_recall(profile_id: str | None = None, *, content: str | None = None) -> int:
    """Invalidate derived recall after a fact correction or forgetting.

    Bumps a profile recall generation and removes cached vision observation
    contexts that contain the corrected/forgotten text, so later turns cannot
    reuse stale derived recall from observations.
    """
    removed = 0
    with _lock:
        conn = _connect()
        try:
            conn.execute(
                "INSERT INTO settings_kv(key,value_json) VALUES(?,?)\n"
                " ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json",
                (
                    f"recall.generation:{(profile_id or 'default')}",
                    json.dumps(time.time()),
                ),
            )
            if content:
                needle = content.strip().lower()
                if needle:
                    rows = conn.execute(
                        "SELECT key, value_json FROM settings_kv WHERE key LIKE 'vision:%'"
                    ).fetchall()
                    for r in rows:
                        val = str(r["value_json"] or "").lower()
                        if needle and needle in val:
                            conn.execute("DELETE FROM settings_kv WHERE key=?", (r["key"],))
                            removed += 1
            conn.commit()
        finally:
            conn.close()
    # Corrections/deletions propagate into derived conversation digests and summaries.
    if removed or content is not None or profile_id is not None:
        try:
            from . import companion as comp_mod

            if content:
                comp_mod.propagate_fact_change(profile_id, content)
        except Exception:
            pass
    return removed


def update_fact(
    fact_id: str,
    *,
    content: str | None = None,
    pinned: bool | None = None,
    subject: str | None = None,
    expires_at: float | None = None,
    clear_expiry: bool = False,
) -> dict | None:
    current = get_fact(fact_id)
    if not current:
        return None
    content = current["content"] if content is None else content.strip()
    if not content:
        return None
    pinned_val = current["pinned"] if pinned is None else bool(pinned)
    subject_val = current["subject"] if subject is None else subject
    expiry_val = None if clear_expiry else (current.get("expires_at") if expires_at is None else expires_at)
    with _lock:
        conn = _connect()
        try:
            conn.execute(
                "UPDATE facts SET content=?, pinned=?, subject=?, expires_at=?, updated_at=? WHERE id=?",
                (content, 1 if pinned_val else 0, subject_val, expiry_val, time.time(), fact_id),
            )
            conn.commit()
        finally:
            conn.close()
    invalidate_derived_recall(current.get("profile_id"), content=current.get("content"))
    try:
        from . import companion as comp_mod

        comp_mod.propagate_fact_change(current.get("profile_id"), current.get("content"))
    except Exception:
        pass
    return get_fact(fact_id)


def delete_fact(fact_id: str) -> bool:
    current = get_fact(fact_id)
    removed = False
    with _lock:
        conn = _connect()
        try:
            cur = conn.execute("DELETE FROM facts WHERE id=?", (fact_id,))
            removed = cur.rowcount > 0
            conn.commit()
        finally:
            conn.close()
    if removed:
        invalidate_derived_recall((current or {}).get("profile_id"), content=(current or {}).get("content"))
        try:
            from . import companion as comp_mod

            comp_mod.propagate_fact_change((current or {}).get("profile_id"), (current or {}).get("content"))
        except Exception:
            pass
        return True
    return False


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
            try:
                return json.loads(row["value_json"])
            except (TypeError, ValueError):
                # Corrupt settings value: recover to default and drop the bad entry.
                conn.execute("DELETE FROM settings_kv WHERE key=?", (key,))
                conn.commit()
                return default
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


class ProfileConflict(ValueError):
    """Conversation exists and belongs to a different profile."""


def claim_or_validate_conversation(
    conv_id: str, device_id: str | None, profile_id: str = "default", title: str = ""
) -> dict:
    """Atomically validate profile ownership or create the conversation.

    A single IMMEDIATE transaction prevents two concurrent requests from
    creating or switching the same thread across profiles.
    """
    prof = (profile_id or "default").strip() or "default"
    now = time.time()
    with _lock:
        conn = _connect()
        try:
            conn.execute("BEGIN IMMEDIATE")
            row = conn.execute("SELECT * FROM conversations WHERE id=?", (conv_id,)).fetchone()
            if row:
                existing_prof = (row["profile_id"] or "default") or "default"
                conn.commit()
                if existing_prof != prof:
                    raise ProfileConflict("conversation belongs to another profile")
                return dict(row)
            conn.execute(
                "INSERT INTO conversations(id,device_id,profile_id,title,summary,created_at,updated_at) VALUES(?,?,?,?,?,?,?)",
                (conv_id, device_id, prof, title or "Conversation", "", now, now),
            )
            conn.commit()
            return {
                "id": conv_id,
                "device_id": device_id,
                "profile_id": prof,
                "title": title or "Conversation",
                "summary": "",
                "created_at": now,
                "updated_at": now,
                "summarized_count": 0,
            }
        except Exception:
            try:
                conn.rollback()
            except Exception:
                pass
            raise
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
            conn.execute(
                "UPDATE conversations SET updated_at=? WHERE id=?", (time.time(), conv_id)
            )
            conn.commit()
        finally:
            conn.close()
    _maintain_summary(conv_id)
    _schedule_embedding_index()
    # Structured digest updates on every turn (entities, decisions, preferences, open loops).
    try:
        from . import companion as comp_mod

        comp_mod.update_digest(conv_id)
    except Exception:
        pass
    return msg


def _row_is_transient_error(role: str, meta: dict, source_kind: str) -> bool:
    if role != "assistant":
        return False
    src = (source_kind or "").lower()
    if src in ("local-error", "error", "web-error"):
        return True
    return bool(isinstance(meta, dict) and (meta.get("error") or meta.get("busy")))


def conversation_turns(conv_id: str, *, limit: int | None = None, include_errors: bool = True) -> list[dict]:
    """Return conversation turns (bounded). Context builders exclude transient errors."""
    if not conv_id:
        return []
    with _lock:
        conn = _connect()
        try:
            if limit and limit > 0:
                rows = conn.execute(
                    """SELECT * FROM (
                           SELECT id,device_id,role,content,created_at,meta_json,conversation_id,profile_id,source_kind
                           FROM messages WHERE conversation_id=? ORDER BY created_at DESC LIMIT ?
                       ) ORDER BY created_at ASC""",
                    (conv_id, int(limit)),
                ).fetchall()
            else:
                rows = conn.execute(
                    """SELECT id,device_id,role,content,created_at,meta_json,conversation_id,profile_id,source_kind
                       FROM messages WHERE conversation_id=? ORDER BY created_at ASC LIMIT 1000""",
                    (conv_id,),
                ).fetchall()
            out = []
            for r in rows:
                try:
                    meta = json.loads(r["meta_json"] or "{}")
                except (TypeError, ValueError):
                    meta = {}
                if not include_errors and _row_is_transient_error(r["role"], meta, r["source_kind"]):
                    continue
                out.append(
                    {
                        "id": r["id"],
                        "device_id": r["device_id"],
                        "role": r["role"],
                        "content": r["content"],
                        "created_at": r["created_at"],
                        "meta": meta,
                        "profile_id": r["profile_id"],
                        "source": r["source_kind"],
                    }
                )
            return out
        finally:
            conn.close()


def _short(text: str, n: int = 140) -> str:
    t = " ".join((text or "").split())
    return t if len(t) <= n else t[: n - 1].rstrip() + "…"


def _maintain_summary(conv_id: str, keep_recent: int = 16) -> None:
    """Fold newly aged turns into a bounded rolling summary; recent turns stay exact.

    Advances ``summarized_count`` so every older turn is summarized once and
    no turn range is silently dropped. The summary stays <=1600 chars.
    """
    with _lock:
        conn = _connect()
        try:
            row = conn.execute(
                "SELECT summary, summarized_count FROM conversations WHERE id=?", (conv_id,)
            ).fetchone()
            if not row:
                return
            total = conn.execute(
                "SELECT COUNT(*) AS n FROM messages WHERE conversation_id=?", (conv_id,)
            ).fetchone()["n"]
            already = int(row["summarized_count"] or 0)
            if total - already <= keep_recent:
                return
            end = max(already, total - keep_recent)
            rows = conn.execute(
                """SELECT role, content, meta_json, source_kind FROM messages
                   WHERE conversation_id=? ORDER BY created_at ASC, rowid ASC LIMIT ? OFFSET ?""",
                (conv_id, end - already, already),
            ).fetchall()
            new_pieces = []
            for r in rows:
                try:
                    meta = json.loads(r["meta_json"] or "{}")
                except (TypeError, ValueError):
                    meta = {}
                if r["role"] not in ("user", "assistant"):
                    continue
                if _row_is_transient_error(r["role"], meta, r["source_kind"]):
                    continue
                new_pieces.append(f"{r['role']}: {_short(r['content'], 110)}")
            prev = (row["summary"] or "").strip()
            body = " | ".join(new_pieces)
            combined = (prev + (" | " if prev and body else "") + body) if (prev or body) else ""
            if combined:
                prefix = "Historical turns (condensed): "
                if not prev:
                    text = prefix + combined
                elif prev.startswith(prefix):
                    text = prev + ((" | " + body) if body else "")
                else:
                    text = prev + ((" | " + body) if body else "")
                if len(text) > 1600:
                    # Keep the newest detail, note the truncation explicitly.
                    tail_text = (prefix + "…" + combined[-1500:]) if not prev else ("…" + text[-1540:])
                    text = tail_text[:1600]
                summary = text.rstrip()
            else:
                summary = prev
            conn.execute(
                "UPDATE conversations SET summary=?, summarized_count=? WHERE id=?",
                (summary, end, conv_id),
            )
            conn.commit()
        finally:
            conn.close()
    # Maintain the structured digest (entities, decisions, preferences, open loops)
    # alongside the rolling summary. Failure here never breaks chat persistence.
    try:
        from . import companion as comp_mod

        comp_mod.update_digest(conv_id)
    except Exception:
        pass


_WORD_RE = re.compile(r"[a-z0-9']+")
_STOP = {
    "the", "a", "an", "and", "or", "but", "to", "of", "in", "on", "for", "is", "are",
    "was", "were", "what", "who", "how", "why", "when", "where", "did", "do", "does",
    "i", "you", "we", "it", "this", "that", "my", "your", "about", "with", "have", "has",
    "me", "tell", "again", "remember", "said", "earlier", "our", "can", "could", "please",
}


def conversation_prompt_block(conv_id: str, query: str = "", *, max_turns: int = 240) -> str:
    """System-prompt context for long conversations: summary + early + relevant turns."""
    conv = get_conversation(conv_id)
    if not conv:
        return ""
    if not memory_enabled():
        # Memory off: still allow recent conversation continuity, but no summary recall.
        turns = conversation_turns(conv_id, limit=16, include_errors=False)
        if not turns:
            return ""
        recent = " | ".join(f"{t['role']}: {_short(t['content'], 200)} " for t in turns[-12:])
        return ("Recent turns in this conversation:\n" + recent)[:1800]
    turns = conversation_turns(conv_id, limit=max_turns, include_errors=False)
    if not turns:
        return ""
    parts: list[str] = []
    summary = (conv.get("summary") or "").strip()
    if summary:
        parts.append("Summary of earlier turns in this conversation:\n" + summary[:1300])
    # Always keep the opening turns available (early detail survival), even when
    # the model's recent-history window is small (e.g. Quick profile = 4 messages).
    opening = turns[:4]
    opening_ids = {t["id"] for t in opening}
    if len(turns) > 4 and opening:
        early = " | ".join(f"{t['role']}: {_short(t['content'], 200)}" for t in opening)
        parts.append("Opening of this conversation:\n" + early[:800])
    # Keyword-relevant earlier turns outside the opening and recent windows.
    qwords = {w for w in _WORD_RE.findall((query or "").lower()) if w not in _STOP and len(w) > 2}
    if qwords and len(turns) > 8:
        recent_ids = {t["id"] for t in turns[-8:]}
        scored: list[tuple[int, dict]] = []
        for t in turns:
            if t["id"] in recent_ids or t["id"] in opening_ids:
                continue
            words = set(_WORD_RE.findall(t["content"].lower()))
            score = len(qwords & words)
            # Require at least two matching terms or one distinctive long term
            # to avoid pulling in unrelated turns on a generic word match.
            if score >= 2 or (score == 1 and any(len(w) >= 6 for w in qwords & words) and len(qwords) <= 4):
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


def recall_search(
    query: str,
    *,
    profile_id: str | None = None,
    conversation_id: str | None = None,
    kinds: tuple[str, ...] | None = None,
    limit: int = 8,
) -> list[dict]:
    """Indexed full-text recall over durable facts and conversation turns (FTS5).

    Returns ranked matches with provenance references. Profile scoping is
    enforced in SQL; callers decide whether memory-off suppresses results.
    """
    tokens = [w for w in _WORD_RE.findall((query or "").lower()) if len(w) > 1 and w not in _STOP]
    if not tokens:
        return []
    tokens = tokens[:12]

    def _match(joiner: str) -> str:
        return f" {joiner} ".join('"' + t.replace('"', '') + '"*' for t in tokens)

    base_clauses: list[str] = []
    base_params: list[Any] = []
    if profile_id:
        base_clauses.append("COALESCE(m.profile_id,'default')=?")
        base_params.append(profile_id)
    if conversation_id:
        base_clauses.append("m.conversation_id=?")
        base_params.append(conversation_id)
    if kinds:
        placeholders = ",".join("?" for _ in kinds)
        base_clauses.append(f"m.kind IN ({placeholders})")
        base_params.extend(kinds)
    scope = (" AND " + " AND ".join(base_clauses)) if base_clauses else ""
    want = max(1, int(limit))
    with _lock:
        conn = _connect()
        try:
            def _fetch(match: str, cap: int) -> list[sqlite3.Row]:
                return conn.execute(
                    f"""SELECT m.kind, m.ref_id, COALESCE(m.profile_id,'default') AS profile_id,
                               m.conversation_id, m.content, bm25(memory_fts) AS rank,
                               snippet(memory_fts, 4, '', '', '…', 18) AS snippet
                        FROM memory_fts m
                        WHERE memory_fts MATCH ?{scope}
                        ORDER BY rank LIMIT ?""",
                    tuple([match, *base_params, cap]),
                ).fetchall()

            # All-token query first (exact constraints like a unique label),
            # then broad OR candidates re-ranked by rarity-weighted coverage.
            strict = _fetch(_match("AND"), max(want * 2, 10))
            broad = _fetch(_match("OR"), 160)
            seen: dict[tuple[str, str], dict[str, Any]] = {}
            for r in strict:
                seen[(r["kind"], r["ref_id"])] = dict(r)
            for r in broad:
                seen.setdefault((r["kind"], r["ref_id"]), dict(r))
            if not seen:
                return []
            token_re = {t: re.compile(r"\b" + re.escape(t)) for t in tokens}
            qnums = {t for t in tokens if t.isdigit()}
            df = {t: 0 for t in tokens}
            texts: dict[tuple[str, str], str] = {}
            for key, row in seen.items():
                low = (row.get("content") or "").lower()
                texts[key] = low
                for t in tokens:
                    if token_re[t].search(low):
                        df[t] += 1
            n_docs = len(seen) + 1
            phrase = " ".join(tokens)
            scored: list[tuple[float, float, dict[str, Any]]] = []
            for key, row in seen.items():
                low = texts[key]
                score = 0.0
                for t in tokens:
                    if token_re[t].search(low):
                        score += 1.0 + math.log(1.0 + n_docs / (1.0 + df[t]))
                        if t in qnums:
                            score += 4.0
                if len(tokens) > 1 and phrase in low:
                    score += 3.0
                row["score"] = round(score, 4)
                scored.append((-score, float(row.get("rank") or 0.0), row))
            scored.sort(key=lambda x: (x[0], x[1]))
            return [row for _, _, row in scored[:want]]
        except sqlite3.OperationalError:
            # Old database before init_db FTS migration: fall back to LIKE bounded scan.
            like = "%" + tokens[0] + "%"
            rows = conn.execute(
                """SELECT 'fact' AS kind, id AS ref_id, profile_id, conversation_id, content
                   FROM facts WHERE content LIKE ? LIMIT ?""",
                (like, max(1, int(limit))),
            ).fetchall()
            return [dict(r) | {"snippet": _short(r["content"], 120), "rank": 0.0} for r in rows]
        finally:
            conn.close()


# ---------- optional remote embeddings / semantic recall ----------

_EMBED_CFG: dict[str, Any] = {"enabled": False}


def embeddings_settings(cfg: dict[str, Any] | None = None) -> dict[str, Any]:
    """Read explicit remote-only embedding config (never localhost/Station)."""
    c = cfg if isinstance(cfg, dict) else _EMBED_CFG
    emb = ((c.get("providers") or {}).get("embeddings") or {}) if isinstance(c, dict) else {}
    base = str(emb.get("base_url") or "").rstrip("/")
    model = str(emb.get("model") or emb.get("embed_model") or "").strip()
    return {
        "enabled": bool(emb.get("enabled")) and bool(base) and bool(model),
        "base_url": base,
        "model": model,
        "timeout_sec": float(emb.get("timeout_sec") or 12.0),
        "max_docs": int(emb.get("max_docs") or 5000),
        "batch_size": max(1, min(64, int(emb.get("batch_size") or 32))),
    }


def configure_embeddings(cfg: dict[str, Any] | None) -> dict[str, Any]:
    """Set process-level embedding config from the app config."""
    global _EMBED_CFG
    _EMBED_CFG = cfg if isinstance(cfg, dict) else {"enabled": False}
    return embeddings_settings(_EMBED_CFG)


def _remote_embed_url(base_url: str) -> str:
    u = urllib.parse.urlparse(base_url)
    host = (u.hostname or "").lower()
    if u.scheme not in ("http", "https") or not host:
        raise ValueError("embeddings base_url must be http(s) with a host")
    if host in ("localhost", "127.0.0.1", "::1", "0.0.0.0"):
        raise ValueError("embeddings must use a remote LAN host, not localhost")
    try:
        addrs = {info[4][0] for info in socket.getaddrinfo(host, None)}
        local = {info[4][0] for info in socket.getaddrinfo(socket.gethostname(), None)}
    except OSError:
        addrs, local = set(), set()
    for a in addrs:
        try:
            ip = ipaddress.ip_address(a)
        except ValueError:
            continue
        if ip.is_loopback or a in local:
            raise ValueError("embeddings must not point at this Station")
    path = (u.path.rstrip("/") or "") + "/api/embed"
    return urllib.parse.urlunparse((u.scheme, u.netloc, path, "", "", ""))


def _embed_texts(cfg: dict[str, Any], texts: list[str]) -> list[list[float]]:
    es = embeddings_settings(cfg)
    if not es["enabled"]:
        raise RuntimeError("embeddings disabled")
    url = _remote_embed_url(es["base_url"])
    out: list[list[float]] = []
    for i in range(0, len(texts), es["batch_size"]):
        batch = texts[i : i + es["batch_size"]]
        body = json.dumps({"model": es["model"], "input": batch}).encode("utf-8")
        req = urllib.request.Request(url, data=body, headers={"Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=es["timeout_sec"]) as r:
            data = json.loads(r.read().decode("utf-8"))
        vecs = data.get("embeddings")
        if vecs is None and "embedding" in data:
            vecs = [data["embedding"]]
        if not isinstance(vecs, list) or len(vecs) != len(batch):
            raise RuntimeError("embedding worker returned unexpected shape")
        out.extend([[float(x) for x in v] for v in vecs])
    return out


def _content_hash(text: str) -> str:
    return hashlib.sha256((text or "").encode("utf-8")).hexdigest()[:32]


def index_pending_embeddings(cfg: dict[str, Any] | None = None, *, limit: int = 256) -> dict[str, Any]:
    """Embed facts/turns that lack a current vector. Best effort; bounded."""
    es = embeddings_settings(cfg if cfg is not None else _EMBED_CFG)
    if not es["enabled"]:
        return {"enabled": False, "embedded": 0}
    use_cfg = cfg if isinstance(cfg, dict) else _EMBED_CFG
    pending: list[tuple[str, str, str, str]] = []
    with _lock:
        conn = _connect()
        try:
            has_table = conn.execute(
                "SELECT 1 FROM sqlite_master WHERE type='table' AND name='memory_embeddings'"
            ).fetchone()
            if not has_table:
                return {"enabled": True, "embedded": 0, "error": "memory_embeddings table missing"}
            existing = {
                (r["kind"], r["ref_id"]): r["content_hash"]
                for r in conn.execute("SELECT kind,ref_id,content_hash FROM memory_embeddings")
            }
            rows = conn.execute(
                """SELECT 'fact' AS kind, id AS ref_id, profile_id, content FROM facts
                   WHERE COALESCE(content,'')<>''
                   UNION ALL
                   SELECT 'turn' AS kind, id AS ref_id, profile_id, content FROM messages
                   WHERE COALESCE(content,'')<>'' AND COALESCE(role,'') IN ('user','assistant')
                   LIMIT ?""",
                (max(1, min(5000, int(es["max_docs"]))),),
            ).fetchall()
            for r in rows:
                h = _content_hash(r["content"])
                if existing.get((r["kind"], r["ref_id"])) != h:
                    pending.append((r["kind"], r["ref_id"], r["profile_id"] or "default", r["content"]))
                    if len(pending) >= max(1, int(limit)):
                        break
        finally:
            conn.close()
    if not pending:
        return {"enabled": True, "embedded": 0, "model": es["model"]}
    try:
        vecs = _embed_texts(use_cfg, [p[3] for p in pending])
    except Exception as e:
        return {"enabled": True, "embedded": 0, "error": f"{type(e).__name__}: {e}", "model": es["model"]}
    now = time.time()
    with _lock:
        conn = _connect()
        try:
            for (kind, ref_id, prof, content), vec in zip(pending, vecs):
                conn.execute(
                    """INSERT INTO memory_embeddings(kind,ref_id,profile_id,content_hash,dim,vector_json,updated_at)
                       VALUES(?,?,?,?,?,?,?) ON CONFLICT(kind,ref_id) DO UPDATE SET
                       profile_id=excluded.profile_id, content_hash=excluded.content_hash,
                       dim=excluded.dim, vector_json=excluded.vector_json, updated_at=excluded.updated_at""",
                    (kind, ref_id, prof, _content_hash(content), len(vec), json.dumps(vec), now),
                )
            conn.commit()
        finally:
            conn.close()
    return {"enabled": True, "embedded": len(pending), "model": es["model"]}


def _cosine(a: list[float], b: list[float]) -> float:
    if not a or not b or len(a) != len(b):
        return -1.0
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    return dot / (na * nb) if na and nb else -1.0


def semantic_search(
    query: str,
    *,
    cfg: dict[str, Any] | None = None,
    profile_id: str | None = None,
    conversation_id: str | None = None,
    kinds: tuple[str, ...] | None = None,
    limit: int = 5,
    min_score: float = 0.25,
) -> list[dict]:
    """Semantic recall over locally stored remote embeddings (no raw input stored)."""
    use_cfg = cfg if isinstance(cfg, dict) else _EMBED_CFG
    es = embeddings_settings(use_cfg)
    if not es["enabled"] or not (query or "").strip():
        return []
    try:
        qvec = _embed_texts(use_cfg, [query.strip()[:1000]])[0]
    except Exception:
        return []
    clauses = ["e.profile_id<>''"]
    params: list[Any] = []
    if profile_id:
        clauses.append("e.profile_id=?")
        params.append(profile_id)
    if kinds:
        clauses.append("e.kind IN (" + ",".join("?" for _ in kinds) + ")")
        params.extend(kinds)
    with _lock:
        conn = _connect()
        try:
            rows = conn.execute(
                f"""SELECT e.kind, e.ref_id, e.profile_id, e.vector_json, e.content_hash,
                           COALESCE(f.content, m.content) AS content,
                           COALESCE(f.conversation_id, m.conversation_id) AS conversation_id
                    FROM memory_embeddings e
                    LEFT JOIN facts f ON e.kind='fact' AND f.id=e.ref_id
                    LEFT JOIN messages m ON e.kind='turn' AND m.id=e.ref_id
                    WHERE {' AND '.join(clauses)}""",
                tuple(params),
            ).fetchall()
            scored: list[tuple[float, dict[str, Any]]] = []
            for r in rows:
                content = r["content"]
                if not content or _content_hash(content) != r["content_hash"]:
                    continue
                if conversation_id and r["conversation_id"] != conversation_id:
                    continue
                try:
                    vec = json.loads(r["vector_json"])
                except (TypeError, ValueError):
                    continue
                s = _cosine(qvec, vec)
                if s < min_score:
                    continue
                scored.append((s, {
                    "kind": r["kind"], "ref_id": r["ref_id"],
                    "profile_id": r["profile_id"], "conversation_id": r["conversation_id"],
                    "content": content, "snippet": _short(content, 120),
                    "rank": 0.0, "score": round(s, 4), "source": "semantic",
                }))
            scored.sort(key=lambda x: -x[0])
            return [row for _, row in scored[: max(1, int(limit))]]
        except sqlite3.OperationalError:
            return []
        finally:
            conn.close()


def recall_hybrid(
    query: str,
    *,
    cfg: dict[str, Any] | None = None,
    profile_id: str | None = None,
    conversation_id: str | None = None,
    kinds: tuple[str, ...] | None = None,
    limit: int = 8,
) -> list[dict]:
    """Reciprocal-rank fusion of FTS5 and (when configured) semantic hits."""
    fts = recall_search(query, profile_id=profile_id, conversation_id=conversation_id, kinds=kinds, limit=limit * 2)
    sem = semantic_search(query, cfg=cfg, profile_id=profile_id, conversation_id=conversation_id, kinds=kinds, limit=limit * 2)
    if not sem:
        return fts[:limit]
    fused: dict[tuple[str, str], dict[str, Any]] = {}
    scores: dict[tuple[str, str], float] = {}
    for rank, h in enumerate(fts, 1):
        key = (h["kind"], h["ref_id"])
        fused[key] = h | {"source": "fts"}
        scores[key] = scores.get(key, 0.0) + 1.0 / (60 + rank)
    for rank, h in enumerate(sem, 1):
        key = (h["kind"], h["ref_id"])
        fused.setdefault(key, h)
        fused[key]["semantic_score"] = h.get("score")
        scores[key] = scores.get(key, 0.0) + 1.0 / (60 + rank)
    order = sorted(scores, key=lambda k: -scores[k])[:limit]
    out = []
    for k in order:
        row = fused[k]
        row["hybrid_score"] = round(scores[k], 5)
        out.append(row)
    return out


_embed_thread_lock = threading.Lock()
_embed_thread_running = False


def _schedule_embedding_index() -> None:
    """Best-effort background embedding index when remote embeddings are enabled."""
    global _embed_thread_running
    if not embeddings_settings(_EMBED_CFG)["enabled"]:
        return
    with _embed_thread_lock:
        if _embed_thread_running:
            return
        _embed_thread_running = True
    def _work() -> None:
        global _embed_thread_running
        try:
            index_pending_embeddings(_EMBED_CFG, limit=64)
        except Exception:
            pass
        finally:
            with _embed_thread_lock:
                _embed_thread_running = False
    threading.Thread(target=_work, name="kpc-embed-index", daemon=True).start()


def recall_prompt_block(
    query: str, *, profile_id: str | None = None, limit: int = 5, max_chars: int = 900,
    cfg: dict[str, Any] | None = None,
) -> str:
    if not memory_enabled():
        return ""
    if embeddings_settings(cfg if isinstance(cfg, dict) else _EMBED_CFG)["enabled"]:
        hits = recall_hybrid(query, cfg=cfg, profile_id=profile_id, limit=limit)
    else:
        hits = recall_search(query, profile_id=profile_id, limit=limit)
    if not hits:
        return ""
    lines = ["Indexed recall (ranked matches with references):"]
    for h in hits[:limit]:
        ref = f"{h['kind']}:{str(h.get('ref_id') or '')[:8]}"
        lines.append(f"- [{ref}] {_short(h.get('snippet') or h.get('content') or '', 160)}")
    return "\n".join(lines)[:max_chars]


def relevant_facts_prompt_block(
    query: str, *, profile_id: str | None = None, limit: int = 6, max_chars: int = 800,
    cfg: dict[str, Any] | None = None,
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
    # Add indexed full-text recall (deduplicated by content) for earlier turns/facts.
    seen = {f.get("content", "").lower()[:80] for f in selected}
    try:
        if embeddings_settings(cfg if isinstance(cfg, dict) else _EMBED_CFG)["enabled"]:
            raw_hits = recall_hybrid(query, cfg=cfg, profile_id=profile_id, limit=limit + 4)
        else:
            raw_hits = recall_search(query, profile_id=profile_id, limit=limit + 2)
        hits = [h for h in raw_hits if h["kind"] == "fact"]
        extra_lines = []
        for h in hits:
            key = (h.get("content") or "").lower()[:80]
            if key in seen:
                continue
            seen.add(key)
            extra_lines.append(f"- [recall] {_short(h.get('snippet') or h.get('content') or '', 140)}")
        if extra_lines:
            lines.append("Indexed recall:")
            lines.extend(extra_lines[:3])
    except Exception:
        pass
    return "\n".join(lines)[:max_chars]


def conversation_history(conv_id: str, limit: int = 12) -> list[dict]:
    turns = conversation_turns(conv_id, include_errors=False)
    return turns[-limit:] if limit > 0 else turns


# ---------- vision observation context (bounded + expiring) ----------


def set_vision_context(conv_id: str, text: str, *, ocr_text: str = "", ttl_sec: float = 1800.0, save_ocr: bool | None = None) -> bool:
    """Store transient observation context keyed by conversation.

    Honors memory-off and no-save OCR policy. Returns True when stored.
    """
    if not conv_id or not memory_enabled():
        return False
    if save_ocr is False and ocr_text:
        parts = [p for p in (text or "").split(" | OCR: ") if p and p != (ocr_text or "")]
        text = " | ".join(parts) if parts else text
    payload = json.dumps({"text": (text or "")[:900], "at": time.time(), "ttl": float(ttl_sec)})
    set_kv(f"vision:{conv_id}", payload)
    return True


def get_vision_context(conv_id: str, *, now: float | None = None) -> str:
    """Return unexpired observation context for a conversation (empty if expired/memory off)."""
    if not conv_id or not memory_enabled():
        return ""
    raw = get_kv(f"vision:{conv_id}", "")
    if not raw:
        return ""
    if isinstance(raw, str) and raw.startswith("{"):
        try:
            data = json.loads(raw)
        except ValueError:
            data = None
        if isinstance(data, dict) and "text" in data:
            at = float(data.get("at") or 0)
            ttl = float(data.get("ttl") or 1800.0)
            now = time.time() if now is None else now
            if at and now - at > ttl:
                delete_kv(f"vision:{conv_id}")
                return ""
            return str(data.get("text") or "")
    # Legacy plain-string observation: treat as expired unless timestamped.
    if isinstance(raw, str):
        return raw
    return ""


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
    with _lock:
        conn = _connect()
        try:
            clauses = ["acked_at IS NULL", "due_at <= ?"]
            params: list[Any] = [now]
            if device_id:
                clauses.append("device_id=?")
                params.append(device_id)
            if profile_id:
                clauses.append("profile_id=?")
                params.append(profile_id)
            rows = conn.execute(
                f"SELECT * FROM reminders WHERE {' AND '.join(clauses)} ORDER BY due_at ASC LIMIT 100",
                tuple(params),
            ).fetchall()
            out = []
            for r in rows:
                fired = r["fired_at"]
                if fired and now - fired < 25:
                    continue  # avoid spamming every poll within one retry window
                out.append(dict(r))
            return out
        finally:
            conn.close()


def claim_due_reminders(
    now: float | None = None,
    device_id: str | None = None,
    *,
    profile_id: str | None = None,
    retry_after: float = 25.0,
) -> list[dict]:
    """Atomically claim due reminders so concurrent devices never double-deliver."""
    now = now if now is not None else time.time()
    with _lock:
        conn = _connect()
        try:
            conn.execute("BEGIN IMMEDIATE")
            clauses = ["acked_at IS NULL", "due_at <= ?"]
            params: list[Any] = [now]
            if device_id:
                clauses.append("device_id=?")
                params.append(device_id)
            if profile_id:
                clauses.append("profile_id=?")
                params.append(profile_id)
            rows = conn.execute(
                f"SELECT * FROM reminders WHERE {' AND '.join(clauses)} ORDER BY due_at ASC LIMIT 100",
                tuple(params),
            ).fetchall()
            claimed: list[dict] = []
            for r in rows:
                fired = r["fired_at"]
                if fired and now - fired < retry_after:
                    continue
                conn.execute("UPDATE reminders SET fired_at=? WHERE id=?", (now, r["id"]))
                d = dict(r)
                d["fired_at"] = now
                claimed.append(d)
            conn.commit()
            return claimed
        except Exception:
            try:
                conn.rollback()
            except Exception:
                pass
            raise
        finally:
            conn.close()


def mark_reminder_fired(rid: str) -> None:
    with _lock:
        conn = _connect()
        try:
            conn.execute("UPDATE reminders SET fired_at=? WHERE id=?", (time.time(), rid))
            conn.commit()
        finally:
            conn.close()


def ack_reminder(rid: str, *, idempotent: bool = True) -> dict | None:
    """Atomically acknowledge a reminder. Repeated acks are idempotent."""
    with _lock:
        conn = _connect()
        try:
            conn.execute("BEGIN IMMEDIATE")
            row = conn.execute("SELECT * FROM reminders WHERE id=?", (rid,)).fetchone()
            if not row:
                conn.commit()
                return None
            now = time.time()
            if row["acked_at"] is not None and not row["repeat_seconds"]:
                conn.commit()
                return dict(row)
            if row["repeat_seconds"]:
                next_due = now + float(row["repeat_seconds"])
                conn.execute(
                    "UPDATE reminders SET due_at=?, fired_at=NULL, acked_at=NULL WHERE id=?",
                    (next_due, rid),
                )
            else:
                conn.execute("UPDATE reminders SET acked_at=?, fired_at=? WHERE id=?", (now, now, rid))
            conn.commit()
            out = conn.execute("SELECT * FROM reminders WHERE id=?", (rid,)).fetchone()
            return dict(out) if out else None
        except Exception:
            try:
                conn.rollback()
            except Exception:
                pass
            raise
        finally:
            conn.close()


def snooze_reminder(
    rid: str,
    seconds: float,
    *,
    now: float | None = None,
    idempotency_key: str | None = None,
) -> dict | None:
    """Transactionally create a snoozed reminder and ack the original.

    Idempotent: repeating with the same idempotency_key returns the same new
    reminder without creating duplicates. Returns None if rid is not found.
    """
    now = time.time() if now is None else float(now)
    delay = max(1.0, float(seconds))
    with _lock:
        conn = _connect()
        try:
            conn.execute("BEGIN IMMEDIATE")
            row = conn.execute("SELECT * FROM reminders WHERE id=?", (rid,)).fetchone()
            if not row:
                conn.commit()
                return None
            key = f"reminder.snooze:{idempotency_key}" if idempotency_key else None
            created = None
            if key:
                existing = conn.execute(
                    "SELECT value_json FROM settings_kv WHERE key=?", (key,)
                ).fetchone()
                if existing:
                    try:
                        existing_id = json.loads(existing["value_json"])
                    except (TypeError, ValueError):
                        existing_id = None
                    if existing_id:
                        er = conn.execute("SELECT * FROM reminders WHERE id=?", (existing_id,)).fetchone()
                        if er:
                            conn.commit()
                            return {"reminder": dict(er), "original": dict(row), "duplicate": True}
            if row["acked_at"] is None:
                if row["repeat_seconds"]:
                    conn.execute(
                        "UPDATE reminders SET due_at=?, fired_at=NULL, acked_at=NULL WHERE id=?",
                        (now + delay, rid),
                    )
                else:
                    conn.execute(
                        "UPDATE reminders SET acked_at=?, fired_at=? WHERE id=?", (now, now, rid)
                    )
            new_id = str(uuid.uuid4())
            conn.execute(
                """INSERT INTO reminders(id,device_id,profile_id,text,due_at,created_at,fired_at,acked_at,repeat_seconds,snooze_of)
                   VALUES(?,?,?,?,?,?,?,?,?,?)""",
                (
                    new_id,
                    row["device_id"],
                    row["profile_id"] or "default",
                    row["text"],
                    now + delay,
                    now,
                    None,
                    None,
                    None,
                    rid,
                ),
            )
            if key:
                conn.execute(
                    "INSERT INTO settings_kv(key,value_json) VALUES(?,?)\n"
                    " ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json",
                    (key, json.dumps(new_id)),
                )
            created = conn.execute("SELECT * FROM reminders WHERE id=?", (new_id,)).fetchone()
            conn.commit()
            return {"reminder": dict(created), "original": dict(row), "duplicate": False}
        except Exception:
            try:
                conn.rollback()
            except Exception:
                pass
            raise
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
