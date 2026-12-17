"""SQLite conversation history + persistent companion memory."""

from __future__ import annotations

import json
import sqlite3
import threading
import time
import uuid
from pathlib import Path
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
                """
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
            row = conn.execute(
                "SELECT id FROM devices WHERE id=?", (device_id,)
            ).fetchone()
            if row:
                conn.execute(
                    "UPDATE devices SET label=?, last_seen=?, meta_json=? WHERE id=?",
                    (label, now, meta_json, device_id),
                )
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
            out = []
            for r in rows:
                out.append(
                    {
                        "id": r["id"],
                        "label": r["label"],
                        "created_at": r["created_at"],
                        "last_seen": r["last_seen"],
                        "meta": json.loads(r["meta_json"] or "{}"),
                    }
                )
            return out
        finally:
            conn.close()


def add_message(
    role: str, content: str, device_id: str | None = None, meta: dict | None = None
) -> dict:
    mid = str(uuid.uuid4())
    now = time.time()
    with _lock:
        conn = _connect()
        try:
            conn.execute(
                "INSERT INTO messages(id,device_id,role,content,created_at,meta_json) VALUES(?,?,?,?,?,?)",
                (mid, device_id, role, content, now, json.dumps(meta or {})),
            )
            conn.commit()
            return {
                "id": mid,
                "role": role,
                "content": content,
                "created_at": now,
                "device_id": device_id,
            }
        finally:
            conn.close()


def recent_messages(limit: int = 40, device_id: str | None = None) -> list[dict]:
    with _lock:
        conn = _connect()
        try:
            if device_id:
                rows = conn.execute(
                    """
                    SELECT id,device_id,role,content,created_at,meta_json FROM messages
                    WHERE device_id IS NULL OR device_id=?
                    ORDER BY created_at DESC LIMIT ?
                    """,
                    (device_id, limit),
                ).fetchall()
            else:
                rows = conn.execute(
                    """
                    SELECT id,device_id,role,content,created_at,meta_json FROM messages
                    ORDER BY created_at DESC LIMIT ?
                    """,
                    (limit,),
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
                    }
                )
            return out
        finally:
            conn.close()


def add_fact(
    content: str,
    subject: str = "user",
    weight: float = 1.0,
    device_id: str | None = None,
    pinned: bool = False,
) -> dict:
    fid = str(uuid.uuid4())
    now = time.time()
    with _lock:
        conn = _connect()
        try:
            conn.execute(
                """
                INSERT INTO facts(id,subject,content,weight,created_at,updated_at,device_id,pinned)
                VALUES(?,?,?,?,?,?,?,?)
                """,
                (fid, subject, content, weight, now, now, device_id, 1 if pinned else 0),
            )
            conn.commit()
            return {"id": fid, "subject": subject, "content": content, "weight": weight}
        finally:
            conn.close()


def list_facts(limit: int = 50) -> list[dict]:
    with _lock:
        conn = _connect()
        try:
            rows = conn.execute(
                """
                SELECT id,subject,content,weight,created_at,updated_at,device_id,pinned
                FROM facts ORDER BY pinned DESC, weight DESC, updated_at DESC LIMIT ?
                """,
                (limit,),
            ).fetchall()
            return [dict(r) for r in rows]
        finally:
            conn.close()


def delete_fact(fact_id: str) -> bool:
    with _lock:
        conn = _connect()
        try:
            cur = conn.execute("DELETE FROM facts WHERE id=?", (fact_id,))
            conn.commit()
            return cur.rowcount > 0
        finally:
            conn.close()


def remember_enrollment(label: str, embedding: list[float], consent: bool) -> dict:
    eid = str(uuid.uuid4())
    now = time.time()
    with _lock:
        conn = _connect()
        try:
            conn.execute(
                """
                INSERT INTO enrollments(id,label,consent,embedding_json,created_at)
                VALUES(?,?,?,?,?)
                """,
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
            row = conn.execute(
                "SELECT value_json FROM settings_kv WHERE key=?", (key,)
            ).fetchone()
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
                """
                INSERT INTO settings_kv(key,value_json) VALUES(?,?)
                ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json
                """,
                (key, json.dumps(value)),
            )
            conn.commit()
        finally:
            conn.close()


def memory_prompt_block(limit: int = 12) -> str:
    facts = list_facts(limit=limit)
    if not facts:
        return ""
    lines = ["Known facts about the user and world:"]
    for f in facts:
        pin = " [pinned]" if f.get("pinned") else ""
        lines.append(f"- ({f['subject']}){pin} {f['content']}")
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
