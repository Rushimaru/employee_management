"""Local SQLite persistence and offline-first sync queue for Employee workstations."""

from __future__ import annotations

import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime
from pathlib import Path
from typing import Any, Iterator

from .config import DEFAULT_POLICY, get_app_data_dir


class LocalDatabase:
    """Thread-safe SQLite storage with offline sync queue and session recovery."""

    def __init__(self, db_path: Path | None = None) -> None:
        base = get_app_data_dir() if db_path is None else db_path.parent
        base.mkdir(parents=True, exist_ok=True)
        self.db_path = db_path or (base / "tripoly_local.db")
        self.init_schema()

    @contextmanager
    def _connect(self) -> Iterator[sqlite3.Connection]:
        conn = sqlite3.connect(str(self.db_path), timeout=15.0)
        conn.row_factory = sqlite3.Row
        try:
            conn.execute("PRAGMA journal_mode=WAL")
            conn.execute("PRAGMA synchronous=NORMAL")
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def init_schema(self) -> None:
        with self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS policy_cache (
                    id INTEGER PRIMARY KEY CHECK (id = 1),
                    idle_threshold_seconds INTEGER NOT NULL DEFAULT 60,
                    screenshot_interval_minutes INTEGER NOT NULL DEFAULT 10,
                    pause_screenshots_when_idle INTEGER NOT NULL DEFAULT 1,
                    shift_cutoff_time TEXT NOT NULL DEFAULT '19:00',
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS sessions (
                    session_id TEXT PRIMARY KEY,
                    employee_id TEXT NOT NULL,
                    employee_name TEXT NOT NULL,
                    pc_id TEXT NOT NULL,
                    ip TEXT NOT NULL,
                    work_date TEXT NOT NULL,
                    login_at TEXT NOT NULL,
                    last_seen_at TEXT NOT NULL,
                    logout_at TEXT,
                    logout_reason TEXT,
                    active_seconds REAL NOT NULL DEFAULT 0,
                    idle_seconds REAL NOT NULL DEFAULT 0,
                    sync_status TEXT NOT NULL DEFAULT 'pending'
                );

                CREATE TABLE IF NOT EXISTS activity_daily (
                    employee_id TEXT NOT NULL,
                    work_date TEXT NOT NULL,
                    employee_name TEXT NOT NULL,
                    active_seconds REAL NOT NULL DEFAULT 0,
                    idle_seconds REAL NOT NULL DEFAULT 0,
                    updated_at TEXT NOT NULL,
                    PRIMARY KEY (employee_id, work_date)
                );

                CREATE TABLE IF NOT EXISTS work_records (
                    record_id TEXT PRIMARY KEY,
                    employee_id TEXT NOT NULL,
                    employee_name TEXT NOT NULL,
                    work_date TEXT NOT NULL,
                    project TEXT,
                    office_in TEXT,
                    desktop_in TEXT,
                    system_out TEXT,
                    break_hours REAL DEFAULT 0.5,
                    work_hours REAL,
                    status TEXT,
                    quality TEXT,
                    productivity TEXT,
                    task TEXT,
                    remarks TEXT,
                    updated_by TEXT NOT NULL DEFAULT 'employee',
                    updated_at TEXT NOT NULL,
                    UNIQUE (employee_id, work_date)
                );

                CREATE TABLE IF NOT EXISTS work_screenshots (
                    screenshot_id TEXT PRIMARY KEY,
                    employee_id TEXT NOT NULL,
                    employee_name TEXT NOT NULL,
                    work_date TEXT NOT NULL,
                    project TEXT,
                    source TEXT NOT NULL DEFAULT 'auto',
                    local_path TEXT NOT NULL,
                    rel_path TEXT NOT NULL,
                    captured_at TEXT NOT NULL,
                    note TEXT DEFAULT '',
                    uploaded INTEGER NOT NULL DEFAULT 0
                );

                CREATE TABLE IF NOT EXISTS sync_queue (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    entity_type TEXT NOT NULL,
                    entity_id TEXT NOT NULL,
                    payload_json TEXT NOT NULL,
                    file_path TEXT,
                    retry_count INTEGER NOT NULL DEFAULT 0,
                    last_error TEXT DEFAULT '',
                    created_at TEXT NOT NULL,
                    synced_at TEXT
                );

                CREATE INDEX IF NOT EXISTS idx_sync_pending
                    ON sync_queue (synced_at, id);
                """
            )
            now = datetime.now().isoformat(timespec="seconds")
            conn.execute(
                """
                INSERT OR IGNORE INTO policy_cache (
                    id, idle_threshold_seconds, screenshot_interval_minutes,
                    pause_screenshots_when_idle, shift_cutoff_time, updated_at
                ) VALUES (1, ?, ?, ?, ?, ?)
                """,
                (
                    DEFAULT_POLICY["idle_threshold_seconds"],
                    DEFAULT_POLICY["screenshot_interval_minutes"],
                    1 if DEFAULT_POLICY["pause_screenshots_when_idle"] else 0,
                    DEFAULT_POLICY["shift_cutoff_time"],
                    now,
                ),
            )

    def get_policy(self) -> dict[str, Any]:
        with self._connect() as conn:
            row = conn.execute("SELECT * FROM policy_cache WHERE id = 1").fetchone()
        if not row:
            return dict(DEFAULT_POLICY)
        return {
            "idle_threshold_seconds": int(row["idle_threshold_seconds"]),
            "screenshot_interval_minutes": int(row["screenshot_interval_minutes"]),
            "pause_screenshots_when_idle": bool(row["pause_screenshots_when_idle"]),
            "shift_cutoff_time": str(row["shift_cutoff_time"]),
            "updated_at": str(row["updated_at"]),
        }

    def save_policy(self, policy: dict[str, Any]) -> dict[str, Any]:
        clean = {
            "idle_threshold_seconds": max(5, int(policy.get("idle_threshold_seconds", 60))),
            "screenshot_interval_minutes": max(0, int(policy.get("screenshot_interval_minutes", 10))),
            "pause_screenshots_when_idle": bool(policy.get("pause_screenshots_when_idle", True)),
            "shift_cutoff_time": str(policy.get("shift_cutoff_time") or "19:00"),
            "updated_at": str(policy.get("updated_at") or datetime.now().isoformat(timespec="seconds")),
        }
        with self._connect() as conn:
            conn.execute(
                """
                UPDATE policy_cache
                SET idle_threshold_seconds = ?,
                    screenshot_interval_minutes = ?,
                    pause_screenshots_when_idle = ?,
                    shift_cutoff_time = ?,
                    updated_at = ?
                WHERE id = 1
                """,
                (
                    clean["idle_threshold_seconds"],
                    clean["screenshot_interval_minutes"],
                    1 if clean["pause_screenshots_when_idle"] else 0,
                    clean["shift_cutoff_time"],
                    clean["updated_at"],
                ),
            )
        return clean

    def enqueue_sync(
        self,
        entity_type: str,
        entity_id: str,
        payload: dict[str, Any],
        file_path: str | None = None,
    ) -> None:
        """Queue an event for upload; replaces an earlier unsynced entry for the same entity."""
        now = datetime.now().isoformat(timespec="seconds")
        payload_json = json.dumps(payload, ensure_ascii=False)
        with self._connect() as conn:
            if entity_type != "screenshot":
                conn.execute(
                    "DELETE FROM sync_queue WHERE synced_at IS NULL AND entity_type = ? AND entity_id = ?",
                    (entity_type, entity_id),
                )
            conn.execute(
                """
                INSERT INTO sync_queue (entity_type, entity_id, payload_json, file_path, created_at)
                VALUES (?, ?, ?, ?, ?)
                """,
                (entity_type, entity_id, payload_json, file_path, now),
            )

    def pending_sync_count(self) -> int:
        with self._connect() as conn:
            row = conn.execute("SELECT COUNT(*) AS cnt FROM sync_queue WHERE synced_at IS NULL").fetchone()
        return int(row["cnt"]) if row else 0

    def get_pending_sync(self, limit: int = 50) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT * FROM sync_queue
                WHERE synced_at IS NULL
                ORDER BY id ASC
                LIMIT ?
                """,
                (limit,),
            ).fetchall()
        return [dict(r) for r in rows]

    def mark_synced(self, queue_id: int, entity_type: str, entity_id: str) -> None:
        now = datetime.now().isoformat(timespec="seconds")
        with self._connect() as conn:
            conn.execute("UPDATE sync_queue SET synced_at = ? WHERE id = ?", (now, queue_id))
            if entity_type == "session":
                conn.execute("UPDATE sessions SET sync_status = 'synced' WHERE session_id = ?", (entity_id,))
            elif entity_type == "screenshot":
                conn.execute("UPDATE work_screenshots SET uploaded = 1 WHERE screenshot_id = ?", (entity_id,))

    def mark_sync_failed(self, queue_id: int, error_message: str) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                UPDATE sync_queue
                SET retry_count = retry_count + 1,
                    last_error = ?
                WHERE id = ?
                """,
                (error_message[:500], queue_id),
            )

    def upsert_session(self, session: dict[str, Any], enqueue: bool = True) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO sessions (
                    session_id, employee_id, employee_name, pc_id, ip, work_date,
                    login_at, last_seen_at, logout_at, logout_reason,
                    active_seconds, idle_seconds, sync_status
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(session_id) DO UPDATE SET
                    ip = excluded.ip,
                    last_seen_at = excluded.last_seen_at,
                    logout_at = COALESCE(excluded.logout_at, sessions.logout_at),
                    logout_reason = COALESCE(excluded.logout_reason, sessions.logout_reason),
                    active_seconds = excluded.active_seconds,
                    idle_seconds = excluded.idle_seconds,
                    sync_status = excluded.sync_status
                """,
                (
                    session["session_id"],
                    session["employee_id"],
                    session["employee_name"],
                    session["pc_id"],
                    session["ip"],
                    session["work_date"],
                    session["login_at"],
                    session["last_seen_at"],
                    session.get("logout_at"),
                    session.get("logout_reason"),
                    float(session.get("active_seconds", 0.0)),
                    float(session.get("idle_seconds", 0.0)),
                    "pending",
                ),
            )
        if enqueue:
            self.enqueue_sync("session", session["session_id"], session)

    def recover_unclosed_sessions(self) -> list[dict[str, Any]]:
        """Close any sessions left open by power loss using their last_seen_at timestamp."""
        recovered: list[dict[str, Any]] = []
        with self._connect() as conn:
            rows = conn.execute("SELECT * FROM sessions WHERE logout_at IS NULL").fetchall()
            for r in rows:
                item = dict(r)
                item["logout_at"] = item["last_seen_at"]
                item["logout_reason"] = "recovered_power_loss"
                item["sync_status"] = "pending"
                conn.execute(
                    """
                    UPDATE sessions
                    SET logout_at = ?, logout_reason = 'recovered_power_loss', sync_status = 'pending'
                    WHERE session_id = ?
                    """,
                    (item["logout_at"], item["session_id"]),
                )
                recovered.append(item)
        for item in recovered:
            self.enqueue_sync("session", item["session_id"], item)
        return recovered

    def get_activity_daily(self, employee_id: str, work_date: str) -> tuple[float, float]:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT active_seconds, idle_seconds FROM activity_daily WHERE employee_id = ? AND work_date = ?",
                (employee_id, work_date),
            ).fetchone()
        if not row:
            return 0.0, 0.0
        return float(row["active_seconds"]), float(row["idle_seconds"])

    def upsert_activity_daily(
        self,
        employee_id: str,
        employee_name: str,
        work_date: str,
        active_seconds: float,
        idle_seconds: float,
        enqueue: bool = True,
    ) -> dict[str, Any]:
        now = datetime.now().isoformat(timespec="seconds")
        payload = {
            "employee_id": employee_id,
            "employee_name": employee_name,
            "work_date": work_date,
            "active_seconds": round(max(0.0, active_seconds), 2),
            "idle_seconds": round(max(0.0, idle_seconds), 2),
            "updated_at": now,
        }
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO activity_daily (
                    employee_id, work_date, employee_name, active_seconds, idle_seconds, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(employee_id, work_date) DO UPDATE SET
                    employee_name = excluded.employee_name,
                    active_seconds = excluded.active_seconds,
                    idle_seconds = excluded.idle_seconds,
                    updated_at = excluded.updated_at
                """,
                (
                    employee_id,
                    work_date,
                    employee_name,
                    payload["active_seconds"],
                    payload["idle_seconds"],
                    now,
                ),
            )
        if enqueue:
            self.enqueue_sync("activity", f"{employee_id}:{work_date}", payload)
        return payload

    def upsert_work_record(self, record: dict[str, Any], enqueue: bool = True) -> dict[str, Any]:
        now = record.get("updated_at") or datetime.now().isoformat(timespec="seconds")
        payload = dict(record)
        payload["updated_at"] = now
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO work_records (
                    record_id, employee_id, employee_name, work_date, project,
                    office_in, desktop_in, system_out, break_hours, work_hours,
                    status, quality, productivity, task, remarks, updated_by, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(employee_id, work_date) DO UPDATE SET
                    project = excluded.project,
                    office_in = excluded.office_in,
                    desktop_in = excluded.desktop_in,
                    system_out = excluded.system_out,
                    break_hours = excluded.break_hours,
                    work_hours = excluded.work_hours,
                    status = excluded.status,
                    quality = excluded.quality,
                    productivity = excluded.productivity,
                    task = excluded.task,
                    remarks = excluded.remarks,
                    updated_by = excluded.updated_by,
                    updated_at = excluded.updated_at
                """,
                (
                    payload["record_id"],
                    payload["employee_id"],
                    payload["employee_name"],
                    payload["work_date"],
                    payload.get("project", ""),
                    payload.get("office_in", ""),
                    payload.get("desktop_in", ""),
                    payload.get("system_out", ""),
                    float(payload.get("break_hours") or 0.5),
                    payload.get("work_hours"),
                    payload.get("status", "In Progress"),
                    payload.get("quality", ""),
                    payload.get("productivity", ""),
                    payload.get("task", ""),
                    payload.get("remarks", ""),
                    payload.get("updated_by", "employee"),
                    now,
                ),
            )
        if enqueue:
            self.enqueue_sync("work_record", payload["record_id"], payload)
        return payload

    def get_work_record(self, employee_id: str, work_date: str) -> dict[str, Any] | None:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM work_records WHERE employee_id = ? AND work_date = ?",
                (employee_id, work_date),
            ).fetchone()
        return dict(row) if row else None

    def list_work_records(self, employee_id: str) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM work_records WHERE employee_id = ? ORDER BY work_date DESC",
                (employee_id,),
            ).fetchall()
        return [dict(r) for r in rows]

    def list_sessions(self, employee_id: str, limit: int = 30) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM sessions WHERE employee_id = ? ORDER BY login_at DESC LIMIT ?",
                (employee_id, limit),
            ).fetchall()
        return [dict(r) for r in rows]

    def insert_screenshot(self, shot: dict[str, Any], enqueue: bool = True) -> dict[str, Any]:
        with self._connect() as conn:
            conn.execute(
                """
                INSERT OR REPLACE INTO work_screenshots (
                    screenshot_id, employee_id, employee_name, work_date, project,
                    source, local_path, rel_path, captured_at, note, uploaded
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    shot["screenshot_id"],
                    shot["employee_id"],
                    shot["employee_name"],
                    shot["work_date"],
                    shot.get("project", ""),
                    shot.get("source", "auto"),
                    shot["local_path"],
                    shot["rel_path"],
                    shot["captured_at"],
                    shot.get("note", ""),
                    1 if shot.get("uploaded") else 0,
                ),
            )
        if enqueue:
            self.enqueue_sync("screenshot", shot["screenshot_id"], shot, file_path=shot["local_path"])
        return shot

    def list_screenshots(self, employee_id: str, work_date: str | None = None) -> list[dict[str, Any]]:
        with self._connect() as conn:
            if work_date:
                rows = conn.execute(
                    """
                    SELECT * FROM work_screenshots
                    WHERE employee_id = ? AND work_date = ?
                    ORDER BY captured_at DESC
                    """,
                    (employee_id, work_date),
                ).fetchall()
            else:
                rows = conn.execute(
                    """
                    SELECT * FROM work_screenshots
                    WHERE employee_id = ?
                    ORDER BY captured_at DESC
                    LIMIT 100
                    """,
                    (employee_id,),
                ).fetchall()
        return [dict(r) for r in rows]
