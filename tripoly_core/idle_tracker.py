"""Windows idle detection and UI-agnostic session/activity state machine."""

from __future__ import annotations

import sys
import time
import uuid
from datetime import datetime, time as dt_time
from typing import Any, Callable

from .local_db import LocalDatabase


def system_idle_seconds() -> float:
    """Return global keyboard/mouse idle seconds on Windows (0.0 fallback elsewhere)."""
    if sys.platform == "win32":
        try:
            import ctypes
            from ctypes import wintypes

            class LASTINPUTINFO(ctypes.Structure):
                _fields_ = [("cbSize", wintypes.UINT), ("dwTime", wintypes.DWORD)]

            li = LASTINPUTINFO()
            li.cbSize = ctypes.sizeof(li)
            if ctypes.windll.user32.GetLastInputInfo(ctypes.byref(li)):
                tick = ctypes.windll.kernel32.GetTickCount()
                return max(0.0, ((tick - li.dwTime) & 0xFFFFFFFF) / 1000.0)
        except Exception:
            return 0.0
    return 0.0


def parse_cutoff_time(value: str) -> dt_time:
    """Parse HH:MM 24-hour cutoff time safely, defaulting to 19:00."""
    try:
        parts = (value or "19:00").strip().split(":")
        return dt_time(int(parts[0]), int(parts[1]))
    except Exception:
        return dt_time(19, 0)


class ActivityEngine:
    """Tracks login session, active seconds, and idle seconds according to Admin policy."""

    def __init__(
        self,
        db: LocalDatabase,
        employee_id: str,
        employee_name: str,
        pc_id: str,
        ip: str,
        idle_fn: Callable[[], float] = system_idle_seconds,
        now_fn: Callable[[], datetime] = datetime.now,
        mono_fn: Callable[[], float] = time.time,
    ) -> None:
        self.db = db
        self.employee_id = employee_id
        self.employee_name = employee_name
        self.pc_id = pc_id
        self.ip = ip
        self._idle_fn = idle_fn
        self._now_fn = now_fn
        self._mono_fn = mono_fn

        self.policy = self.db.get_policy()
        self.session_id = str(uuid.uuid4())
        now_dt = self._now_fn()
        self.work_date = now_dt.date().isoformat()
        self.login_at = now_dt.isoformat(timespec="seconds")
        self.last_seen_at = self.login_at
        self.logout_at: str | None = None
        self.logout_reason: str | None = None

        self.session_active_seconds = 0.0
        self.session_idle_seconds = 0.0
        self.daily_active_seconds, self.daily_idle_seconds = self.db.get_activity_daily(
            self.employee_id, self.work_date
        )

        self._last_tick = self._mono_fn()
        self._last_persist = self._last_tick
        self.current_state = "Active"
        self.closed = False

        # Recover any leftover session from an unexpected power loss first, then open today's session.
        self.db.recover_unclosed_sessions()
        self.persist(enqueue=True)

    def refresh_policy(self, new_policy: dict[str, Any] | None = None) -> dict[str, Any]:
        if new_policy is not None:
            self.policy = self.db.save_policy(new_policy)
        else:
            self.policy = self.db.get_policy()
        return self.policy

    def update_ip(self, new_ip: str) -> None:
        if new_ip:
            self.ip = new_ip

    def tick(self) -> dict[str, Any]:
        """Advance tracking by elapsed wall time; separates active vs. idle seconds."""
        if self.closed:
            return self.snapshot()

        mono_now = self._mono_fn()
        dt = max(0.0, min(mono_now - self._last_tick, 5.0))
        self._last_tick = mono_now
        now_dt = self._now_fn()
        today = now_dt.date().isoformat()

        if today != self.work_date:
            self.persist(enqueue=True)
            self.work_date = today
            self.daily_active_seconds, self.daily_idle_seconds = self.db.get_activity_daily(
                self.employee_id, self.work_date
            )

        cutoff = parse_cutoff_time(self.policy.get("shift_cutoff_time", "19:00"))
        idle_secs = float(self._idle_fn())
        threshold = max(5, int(self.policy.get("idle_threshold_seconds", 60)))

        if now_dt.time() < cutoff:
            if idle_secs >= threshold:
                self.session_idle_seconds += dt
                self.daily_idle_seconds += dt
                self.current_state = "Idle"
            else:
                self.session_active_seconds += dt
                self.daily_active_seconds += dt
                self.current_state = "Active"
        else:
            self.current_state = "After Cutoff"

        self.last_seen_at = now_dt.isoformat(timespec="seconds")

        if mono_now - self._last_persist >= 15.0:
            self._last_persist = mono_now
            self.persist(enqueue=True)
        return self.snapshot()

    def snapshot(self) -> dict[str, Any]:
        return {
            "session_id": self.session_id,
            "employee_id": self.employee_id,
            "employee_name": self.employee_name,
            "pc_id": self.pc_id,
            "ip": self.ip,
            "work_date": self.work_date,
            "login_at": self.login_at,
            "last_seen_at": self.last_seen_at,
            "logout_at": self.logout_at,
            "logout_reason": self.logout_reason,
            "active_seconds": round(self.session_active_seconds, 2),
            "idle_seconds": round(self.session_idle_seconds, 2),
            "daily_active_seconds": round(self.daily_active_seconds, 2),
            "daily_idle_seconds": round(self.daily_idle_seconds, 2),
            "state": self.current_state,
            "policy": dict(self.policy),
        }

    def persist(self, enqueue: bool = True) -> None:
        session_payload = {
            "session_id": self.session_id,
            "employee_id": self.employee_id,
            "employee_name": self.employee_name,
            "pc_id": self.pc_id,
            "ip": self.ip,
            "work_date": self.work_date,
            "login_at": self.login_at,
            "last_seen_at": self.last_seen_at,
            "logout_at": self.logout_at,
            "logout_reason": self.logout_reason,
            "active_seconds": round(self.session_active_seconds, 2),
            "idle_seconds": round(self.session_idle_seconds, 2),
        }
        self.db.upsert_session(session_payload, enqueue=enqueue)
        self.db.upsert_activity_daily(
            self.employee_id,
            self.employee_name,
            self.work_date,
            self.daily_active_seconds,
            self.daily_idle_seconds,
            enqueue=enqueue,
        )

    def close_session(self, reason: str = "manual_logout") -> dict[str, Any]:
        """Finalize session logout timestamp and queue final sync."""
        if not self.closed:
            now_str = self._now_fn().isoformat(timespec="seconds")
            self.last_seen_at = now_str
            self.logout_at = now_str
            self.logout_reason = reason
            self.closed = True
            self.current_state = "Logged Out"
            self.persist(enqueue=True)
        return self.snapshot()
