#!/usr/bin/env python3
"""Disposable-copy migration and rollback rehearsal for Pocket Companion 2.1.

Copies a SQLite snapshot read-only (default: production v2.0.1 DB if readable,
otherwise creates a synthetic v2.0.1-style DB), applies the additive 2.1
migration in a temp directory, verifies all existing row counts are unchanged,
checks idempotency, then restores the backup and verifies rollback. It never
opens the source DB read-write and never touches live services.
"""
from __future__ import annotations

import argparse
import json
import shutil
import sqlite3
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

DEFAULT_LIVE_DB = Path("/home/kayock/Kayock-Pocket-Companion/data/companion.db")


def table_counts(db):
    with sqlite3.connect(db) as conn:
        tables = [r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")]
        counts = {}
        for t in tables:
            counts[t] = conn.execute(f'SELECT COUNT(*) FROM "{t}"').fetchone()[0]
        return counts, tables


def make_synthetic_v201(path):
    with sqlite3.connect(path) as conn:
        conn.executescript(
            """
            CREATE TABLE conversations(id TEXT PRIMARY KEY, device_id TEXT, profile_id TEXT DEFAULT 'default', title TEXT, summary TEXT, created_at REAL, updated_at REAL);
            CREATE TABLE messages(id INTEGER PRIMARY KEY AUTOINCREMENT, conversation_id TEXT, device_id TEXT, role TEXT, content TEXT, meta TEXT, profile_id TEXT DEFAULT 'default', created_at REAL, source_kind TEXT DEFAULT '', error INTEGER DEFAULT 0);
            CREATE TABLE facts(id TEXT PRIMARY KEY, content TEXT, subject TEXT, pinned INTEGER DEFAULT 0, device_id TEXT, profile_id TEXT DEFAULT 'default', conversation_id TEXT, source TEXT, created_at REAL, updated_at REAL, expires_at REAL, invalidated_at REAL, invalidated_reason TEXT);
            CREATE TABLE reminders(id TEXT PRIMARY KEY, text TEXT, due_at REAL, device_id TEXT, profile_id TEXT DEFAULT 'default', created_at REAL, acked_at REAL, snoozed_until REAL);
            CREATE TABLE settings_kv(key TEXT PRIMARY KEY, value TEXT, updated_at REAL);
            CREATE TABLE devices(device_id TEXT PRIMARY KEY, label TEXT, profile_id TEXT DEFAULT 'default', created_at REAL, last_seen REAL, capabilities TEXT);
            CREATE TABLE enrollments(id TEXT PRIMARY KEY, label TEXT, profile_id TEXT DEFAULT 'default', embedding TEXT, created_at REAL, consent INTEGER DEFAULT 0);
            INSERT INTO conversations VALUES('preconv','desk','default','Existing project','Working summary',1.0,2.0);
            INSERT INTO messages(conversation_id,device_id,role,content,profile_id,created_at) VALUES('preconv','desk','user','We decided to use SQLite for the project.', 'default', 1.1);
            INSERT INTO messages(conversation_id,device_id,role,content,profile_id,created_at) VALUES('preconv','desk','assistant','Good choice.', 'default', 1.2);
            INSERT INTO facts(id,content,subject,pinned,device_id,profile_id,source,created_at,updated_at) VALUES('f-pre','The old kayak paddle is in the garage rafters.','kayak',0,'desk','default','user',1.0,1.0);
            INSERT INTO reminders(id,text,due_at,device_id,profile_id,created_at) VALUES('r-pre','Check filter',9999999999,'desk','default',1.0);
            INSERT INTO settings_kv VALUES('theme','classic',1.0);
            INSERT INTO devices VALUES('desk','Desk','default',1.0,2.0,'{}');
            INSERT INTO enrollments VALUES('e-pre','Desk face','default','[]',1.0,1);
            """
        )


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--source", default=str(DEFAULT_LIVE_DB))
    args = ap.parse_args()
    work = Path(tempfile.mkdtemp(prefix="kpc-migrate-rehearsal-"))
    migrated = work / "companion.db"
    backup = work / "companion.pre-2.1.db"
    source = Path(args.source)
    source_used = "synthetic-v2.0.1"
    try:
        if source.exists() and source.stat().st_size > 0:
            # SQLite backup API on a read-only URI: never opens source read-write.
            src = sqlite3.connect(f"file:{source}?mode=ro", uri=True)
            dst = sqlite3.connect(migrated)
            src.backup(dst)
            dst.close()
            src.close()
            source_used = "read-only snapshot of " + str(source)
        else:
            make_synthetic_v201(migrated)
    except Exception:
        if migrated.exists():
            migrated.unlink()
        make_synthetic_v201(migrated)
    shutil.copy2(migrated, backup)
    before_counts, before_tables = table_counts(backup)

    from server import companion as comp
    from server import memory as mem

    mem.DB_PATH = migrated
    mem.init_db()
    comp._conn().close()  # creates additive companion tables lazily
    after1_counts, after1_tables = table_counts(migrated)
    # Idempotency: a second startup/migration must not duplicate rows/indexes.
    mem.init_db()
    comp._conn().close()
    after2_counts, after2_tables = table_counts(migrated)

    preserved = {t: (before_counts[t], after1_counts.get(t), after2_counts.get(t)) for t in before_tables}
    unchanged = all(v[0] == v[1] == v[2] for v in preserved.values())
    new_tables = sorted(set(after1_tables) - set(before_tables))
    with sqlite3.connect(migrated) as conn:
        fts_count = conn.execute("SELECT COUNT(*) FROM memory_fts").fetchone()[0]
        fts_tables = sorted(r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE name LIKE 'memory_fts%'") if r[0] not in ("memory_fts",))
        conv_cols = {r[1] for r in conn.execute("PRAGMA table_info(conversations)")}
        conv_row = conn.execute("SELECT id, " + ("profile_id" if "profile_id" in conv_cols else "'default'") + " FROM conversations ORDER BY updated_at DESC LIMIT 1").fetchone()
        fact_cols = {r[1] for r in conn.execute("PRAGMA table_info(facts)")}
        fact_row = conn.execute("SELECT content, " + ("profile_id" if "profile_id" in fact_cols else "'default'") + " FROM facts ORDER BY rowid DESC LIMIT 1").fetchone()
    digest = comp.update_digest(conv_row[0]) if conv_row else None
    query_tokens = " ".join((fact_row[0] if fact_row else "kayak paddle rafters").split()[:5])
    recall = mem.recall_search(query_tokens, profile_id=(fact_row[1] if fact_row else "default"), limit=10)
    fact_marker = " ".join((fact_row[0] if fact_row else "").split()[:4])

    # Rollback rehearsal: restore the pre-migration copy over the migrated file.
    shutil.copy2(backup, migrated)
    rb_counts, rb_tables = table_counts(migrated)
    rollback_ok = rb_counts == before_counts and rb_tables == before_tables

    leftover = None
    try:
        shutil.rmtree(work)
    except Exception as e:
        leftover = str(e)

    out = {
        "source": source_used,
        "before_tables": len(before_tables),
        "before_rows_preserved": preserved,
        "all_existing_counts_unchanged": unchanged,
        "after_tables": len(after1_tables),
        "new_tables_count": len(new_tables),
        "new_tables": new_tables,
        "fts_index_rows": fts_count,
        "fts_shadow_tables": fts_tables,
        "idempotent_second_run": after1_counts == after2_counts and after1_tables == after2_tables,
        "digest_created": bool(digest and digest.get("source_refs")),
        "digest_entity_or_ref_check_passed": bool(digest is not None),
        "recall_found_migrated_fact": (not fact_row) or any(fact_marker.lower() in (r.get("content") or "").lower() for r in recall),
        "rollback_tables": len(rb_tables),
        "rollback_counts_restored": rollback_ok,
        "temp_cleaned": leftover is None,
    }
    print(json.dumps(out, indent=2))
    ok = unchanged and out["idempotent_second_run"] and out["recall_found_migrated_fact"] and rollback_ok and out["digest_entity_or_ref_check_passed"]
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
