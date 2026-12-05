from __future__ import annotations

import json
import sqlite3
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from typing import Any, Iterator

from app.config import DB_PATH


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


@contextmanager
def get_conn() -> Iterator[sqlite3.Connection]:
    conn = sqlite3.connect(DB_PATH, timeout=5.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA busy_timeout=5000")
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


def init_db() -> None:
    with get_conn() as conn:
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA synchronous=NORMAL")
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS audio_cache (
                cache_key TEXT PRIMARY KEY,
                audio_filename TEXT NOT NULL,
                duration_ms INTEGER NOT NULL,
                payload_json TEXT NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS projects (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                original_text TEXT NOT NULL,
                normalized_text TEXT NOT NULL,
                settings_json TEXT NOT NULL,
                result_json TEXT,
                audio_key TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS translation_cache (
                text_hash TEXT PRIMARY KEY,
                source_text TEXT NOT NULL,
                translated_text TEXT NOT NULL,
                created_at TEXT NOT NULL
            );
            """
        )


def get_cached_synthesis(cache_key: str) -> dict[str, Any] | None:
    with get_conn() as conn:
        row = conn.execute(
            "SELECT audio_filename, duration_ms, payload_json FROM audio_cache WHERE cache_key = ?",
            (cache_key,),
        ).fetchone()
    if not row:
        return None
    return {
        "audio_filename": row["audio_filename"],
        "duration_ms": row["duration_ms"],
        "payload": json.loads(row["payload_json"]),
    }


def save_cached_synthesis(
    cache_key: str,
    audio_filename: str,
    duration_ms: int,
    payload: dict[str, Any],
) -> None:
    with get_conn() as conn:
        conn.execute(
            """
            INSERT OR REPLACE INTO audio_cache
                (cache_key, audio_filename, duration_ms, payload_json, created_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (cache_key, audio_filename, duration_ms, json.dumps(payload, ensure_ascii=False), _utc_now()),
        )


def get_cached_translation(text_hash: str) -> str | None:
    with get_conn() as conn:
        row = conn.execute(
            "SELECT translated_text FROM translation_cache WHERE text_hash = ?",
            (text_hash,),
        ).fetchone()
    return str(row["translated_text"]) if row else None


def save_cached_translation(text_hash: str, source_text: str, translated_text: str) -> None:
    with get_conn() as conn:
        conn.execute(
            """
            INSERT OR REPLACE INTO translation_cache
                (text_hash, source_text, translated_text, created_at)
            VALUES (?, ?, ?, ?)
            """,
            (text_hash, source_text, translated_text, _utc_now()),
        )


# --- Saved Projects CRUD ---

def list_projects_db() -> list[dict[str, Any]]:
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT id, title, original_text, normalized_text, settings_json, audio_key, created_at, updated_at
            FROM projects
            ORDER BY updated_at DESC
            """
        ).fetchall()
    out: list[dict[str, Any]] = []
    for r in rows:
        settings = json.loads(r["settings_json"])
        out.append(
            {
                "id": r["id"],
                "title": r["title"],
                "original_text": r["original_text"],
                "normalized_text": r["normalized_text"],
                "settings": settings,
                "audio_key": r["audio_key"],
                "word_count": len(r["original_text"].split()),
                "created_at": r["created_at"],
                "updated_at": r["updated_at"],
            }
        )
    return out


def get_project_db(project_id: str) -> dict[str, Any] | None:
    with get_conn() as conn:
        r = conn.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone()
    if not r:
        return None
    return {
        "id": r["id"],
        "title": r["title"],
        "original_text": r["original_text"],
        "normalized_text": r["normalized_text"],
        "settings": json.loads(r["settings_json"]),
        "result": json.loads(r["result_json"]) if r["result_json"] else None,
        "audio_key": r["audio_key"],
        "word_count": len(r["original_text"].split()),
        "created_at": r["created_at"],
        "updated_at": r["updated_at"],
    }


def create_project_db(
    title: str,
    original_text: str,
    normalized_text: str,
    settings: dict[str, Any],
    result: dict[str, Any] | None,
    audio_key: str | None,
) -> dict[str, Any]:
    pid = uuid.uuid4().hex[:12]
    now = _utc_now()
    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO projects
                (id, title, original_text, normalized_text, settings_json, result_json, audio_key, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                pid,
                title,
                original_text,
                normalized_text,
                json.dumps(settings, ensure_ascii=False),
                json.dumps(result, ensure_ascii=False) if result else None,
                audio_key,
                now,
                now,
            ),
        )
    return get_project_db(pid)  # type: ignore[return-value]


def update_project_db(
    project_id: str,
    title: str | None = None,
    original_text: str | None = None,
    normalized_text: str | None = None,
    settings: dict[str, Any] | None = None,
    result: dict[str, Any] | None = None,
    audio_key: str | None = None,
) -> dict[str, Any] | None:
    existing = get_project_db(project_id)
    if not existing:
        return None
    now = _utc_now()
    with get_conn() as conn:
        conn.execute(
            """
            UPDATE projects
            SET title = ?, original_text = ?, normalized_text = ?, settings_json = ?,
                result_json = ?, audio_key = ?, updated_at = ?
            WHERE id = ?
            """,
            (
                title if title is not None else existing["title"],
                original_text if original_text is not None else existing["original_text"],
                normalized_text if normalized_text is not None else existing["normalized_text"],
                json.dumps(settings if settings is not None else existing["settings"], ensure_ascii=False),
                json.dumps(result if result is not None else existing["result"], ensure_ascii=False)
                if (result is not None or existing["result"] is not None)
                else None,
                audio_key if audio_key is not None else existing["audio_key"],
                now,
                project_id,
            ),
        )
    return get_project_db(project_id)


def delete_project_db(project_id: str) -> bool:
    with get_conn() as conn:
        cur = conn.execute("DELETE FROM projects WHERE id = ?", (project_id,))
    return cur.rowcount > 0
