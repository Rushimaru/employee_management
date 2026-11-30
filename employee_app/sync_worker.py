"""Background offline-to-online sync worker for Employee workstations."""

from __future__ import annotations

import json
import threading
from pathlib import Path
from typing import Any, Callable

from tripoly_core.config import save_device_profile
from tripoly_core.device_id import local_ipv4
from tripoly_core.local_db import LocalDatabase

from .api_client import ApiError, EmployeeApiClient


class SyncWorker:
    """Periodically flushes local SQLite sync_queue to the VPS API and pulls policy updates."""

    def __init__(
        self,
        db: LocalDatabase,
        api: EmployeeApiClient,
        app_dir: Path,
        profile: dict[str, Any],
        on_status: Callable[[bool, int, str], None] | None = None,
        on_policy: Callable[[dict[str, Any]], None] | None = None,
        on_approval_change: Callable[[dict[str, Any]], None] | None = None,
        interval_seconds: float = 20.0,
    ) -> None:
        self.db = db
        self.api = api
        self.app_dir = app_dir
        self.profile = profile
        self.on_status = on_status
        self.on_policy = on_policy
        self.on_approval_change = on_approval_change
        self.interval_seconds = interval_seconds

        self._stop_event = threading.Event()
        self._wake_event = threading.Event()
        self._lock = threading.Lock()
        self._thread: threading.Thread | None = None
        self.online = False
        self.last_message = "Starting sync..."

    def start(self) -> None:
        if self._thread and self._thread.is_alive():
            return
        self._stop_event.clear()
        self._thread = threading.Thread(target=self._loop, daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop_event.set()
        self._wake_event.set()

    def trigger_now(self) -> None:
        self._wake_event.set()

    def _loop(self) -> None:
        while not self._stop_event.is_set():
            self.run_once()
            self._wake_event.wait(timeout=self.interval_seconds)
            self._wake_event.clear()

    def run_once(self, fast_timeout: float | None = None) -> bool:
        """Attempt one full sync pass. Returns True if server is reachable."""
        with self._lock:
            pending_count = self.db.pending_sync_count()
            try:
                self.api.health(timeout=fast_timeout or 4.0)
                self.online = True
            except ApiError as ex:
                self.online = False
                self.last_message = f"Offline ({pending_count} queued): {ex}"
                if self.on_status:
                    self.on_status(False, pending_count, self.last_message)
                return False

            # 1. Flush any pending enrollment request if still offline-queued.
            self._flush_enrollments()

            # 2. Check approval status if pending or missing token.
            if self.profile.get("pc_id") and (
                self.profile.get("approval_status") != "approved" or not self.profile.get("device_token")
            ):
                try:
                    st = self.api.check_status(
                        self.profile["pc_id"],
                        self.profile.get("claim_secret", ""),
                    )
                    new_status = st.get("approval_status", "pending")
                    changed = new_status != self.profile.get("approval_status")
                    if st.get("employee_id"):
                        self.profile["employee_id"] = st["employee_id"]
                    if st.get("name"):
                        self.profile["name"] = st["name"]
                    if st.get("role") is not None:
                        self.profile["role"] = st["role"]
                    self.profile["approval_status"] = new_status
                    if st.get("device_token"):
                        self.profile["device_token"] = st["device_token"]
                        self.api.set_token(st["device_token"])
                        changed = True
                    if st.get("policy"):
                        saved = self.db.save_policy(st["policy"])
                        if self.on_policy:
                            self.on_policy(saved)
                    save_device_profile(self.profile, self.app_dir)
                    if changed and self.on_approval_change:
                        self.on_approval_change(dict(self.profile))
                except ApiError:
                    pass

            # 3. If approved with token, pull latest policy and flush queued records/screenshots.
            if self.profile.get("approval_status") == "approved" and self.profile.get("device_token"):
                self.api.set_token(self.profile["device_token"])
                try:
                    policy = self.api.fetch_policy()
                    saved_policy = self.db.save_policy(policy)
                    if self.on_policy:
                        self.on_policy(saved_policy)
                except ApiError as ex:
                    if ex.status_code == 401:
                        self.profile["approval_status"] = "disabled"
                        save_device_profile(self.profile, self.app_dir)
                        if self.on_approval_change:
                            self.on_approval_change(dict(self.profile))
                        return True

                self._flush_data_queue(fast_timeout=fast_timeout)

            remaining = self.db.pending_sync_count()
            self.last_message = "Online — All synced" if remaining == 0 else f"Online ({remaining} queued)"
            if self.on_status:
                self.on_status(True, remaining, self.last_message)
            return True

    def _flush_enrollments(self) -> None:
        items = [x for x in self.db.get_pending_sync(limit=20) if x["entity_type"] == "registration"]
        for item in items:
            try:
                payload = json.loads(item["payload_json"])
                resp = self.api.enroll(
                    payload["name"],
                    payload.get("role", ""),
                    payload["pc_id"],
                    payload.get("hostname", ""),
                    payload.get("ip", ""),
                )
                self.profile["employee_id"] = resp.get("employee_id", self.profile.get("employee_id", ""))
                self.profile["approval_status"] = resp.get("approval_status", "pending")
                if resp.get("claim_secret"):
                    self.profile["claim_secret"] = resp["claim_secret"]
                save_device_profile(self.profile, self.app_dir)
                self.db.mark_synced(item["id"], "registration", item["entity_id"])
            except ApiError as ex:
                self.db.mark_sync_failed(item["id"], str(ex))

    def _flush_data_queue(self, fast_timeout: float | None = None) -> None:
        pending = self.db.get_pending_sync(limit=50)
        sessions: list[dict[str, Any]] = []
        session_qids: list[tuple[int, str]] = []
        activities: list[dict[str, Any]] = []
        activity_qids: list[tuple[int, str]] = []
        records: list[dict[str, Any]] = []
        record_qids: list[tuple[int, str]] = []
        screenshots: list[dict[str, Any]] = []

        for item in pending:
            etype = item["entity_type"]
            if etype == "session":
                sessions.append(json.loads(item["payload_json"]))
                session_qids.append((item["id"], item["entity_id"]))
            elif etype == "activity":
                activities.append(json.loads(item["payload_json"]))
                activity_qids.append((item["id"], item["entity_id"]))
            elif etype == "work_record":
                records.append(json.loads(item["payload_json"]))
                record_qids.append((item["id"], item["entity_id"]))
            elif etype == "screenshot":
                screenshots.append(item)

        if sessions or activities or records:
            ips = local_ipv4()
            batch_payload = {
                "ip": ips[0] if ips else self.profile.get("last_ip", ""),
                "sessions": sessions,
                "activity_daily": activities,
                "work_records": records,
            }
            try:
                resp = self.api.sync_batch(batch_payload, timeout=fast_timeout)
                if resp.get("policy"):
                    saved_policy = self.db.save_policy(resp["policy"])
                    if self.on_policy:
                        self.on_policy(saved_policy)
                for qid, eid in session_qids:
                    self.db.mark_synced(qid, "session", eid)
                for qid, eid in activity_qids:
                    self.db.mark_synced(qid, "activity", eid)
                for qid, eid in record_qids:
                    self.db.mark_synced(qid, "work_record", eid)
            except ApiError as ex:
                for qid, _ in session_qids + activity_qids + record_qids:
                    self.db.mark_sync_failed(qid, str(ex))

        if fast_timeout is not None:
            # During Windows shutdown, flush lightweight metadata fast without blocking on large files.
            return

        for item in screenshots:
            try:
                meta = json.loads(item["payload_json"])
                fpath = Path(item.get("file_path") or meta.get("local_path", ""))
                if not fpath.is_file():
                    self.db.mark_sync_failed(item["id"], "Local screenshot file missing")
                    continue
                self.api.upload_screenshot(meta, fpath)
                self.db.mark_synced(item["id"], "screenshot", item["entity_id"])
            except ApiError as ex:
                self.db.mark_sync_failed(item["id"], str(ex))
