"""Core server business logic decoupled from FastAPI HTTP transport."""

from __future__ import annotations

import uuid
from datetime import datetime
from pathlib import Path
from typing import Any

from tripoly_core.config import DEFAULT_POLICY, sanitize_username
from tripoly_core.security import (
    generate_token,
    hash_password,
    hash_token,
    sign_admin_jwt,
    verify_admin_jwt,
    verify_password,
    verify_token_hash,
)


def _now_iso() -> str:
    return datetime.now().isoformat(timespec="seconds")


class TripolyService:
    """Handles enrollment, policy distribution, sync ingestion, and Admin operations."""

    def __init__(self, db: Any, storage_root: Path, secret_key: str) -> None:
        self.db = db
        self.storage_root = Path(storage_root)
        self.storage_root.mkdir(parents=True, exist_ok=True)
        self.secret_key = secret_key
        self._ensure_default_policy()

    def _ensure_default_policy(self) -> None:
        existing = self.db.settings.find_one({"_id": "global_policy"})
        if not existing:
            doc = dict(DEFAULT_POLICY)
            doc["_id"] = "global_policy"
            doc["updated_at"] = _now_iso()
            self.db.settings.insert_one(doc)

    # ---- Admin authentication ----

    def is_admin_configured(self) -> bool:
        return self.db.admin_auth.find_one({"_id": "admin"}) is not None

    def setup_admin(self, password: str) -> str:
        if self.is_admin_configured():
            raise ValueError("Admin password is already configured.")
        self.db.admin_auth.insert_one(
            {
                "_id": "admin",
                "password": hash_password(password),
                "updated_at": _now_iso(),
            }
        )
        return sign_admin_jwt({"sub": "admin"}, self.secret_key)

    def login_admin(self, password: str) -> str:
        rec = self.db.admin_auth.find_one({"_id": "admin"})
        if not rec:
            raise PermissionError("Admin is not configured yet.")
        if not verify_password(password, rec.get("password")):
            raise PermissionError("Invalid Admin password.")
        return sign_admin_jwt({"sub": "admin"}, self.secret_key)

    def change_admin_password(self, new_password: str) -> None:
        self.db.admin_auth.update_one(
            {"_id": "admin"},
            {"$set": {"password": hash_password(new_password), "updated_at": _now_iso()}},
            upsert=True,
        )

    def verify_admin_bearer(self, token: str) -> bool:
        return verify_admin_jwt(token, self.secret_key) is not None

    # ---- Policy settings ----

    def get_global_policy(self) -> dict[str, Any]:
        doc = self.db.settings.find_one({"_id": "global_policy"}, {"_id": 0})
        if not doc:
            return dict(DEFAULT_POLICY)
        return doc

    def update_global_policy(self, policy: dict[str, Any]) -> dict[str, Any]:
        clean = {
            "idle_threshold_seconds": max(5, int(policy.get("idle_threshold_seconds", 60))),
            "screenshot_interval_minutes": max(0, int(policy.get("screenshot_interval_minutes", 10))),
            "pause_screenshots_when_idle": bool(policy.get("pause_screenshots_when_idle", True)),
            "shift_cutoff_time": str(policy.get("shift_cutoff_time") or "19:00"),
            "updated_at": _now_iso(),
        }
        self.db.settings.update_one({"_id": "global_policy"}, {"$set": clean}, upsert=True)
        return clean

    def get_effective_policy(self, employee: dict[str, Any] | None) -> dict[str, Any]:
        base = self.get_global_policy()
        if employee and isinstance(employee.get("policy_override"), dict):
            merged = dict(base)
            merged.update(employee["policy_override"])
            return merged
        return base

    # ---- Employee enrollment & device auth ----

    def enroll_employee(self, name: str, role: str, pc_id: str, hostname: str, ip: str) -> dict[str, Any]:
        clean_name = name.strip()
        clean_pc = pc_id.strip().upper()
        existing = self.db.employees.find_one({"pc_id": clean_pc}, {"_id": 0})

        if existing:
            claim_secret = generate_token(24)
            updates: dict[str, Any] = {
                "hostname": hostname,
                "last_ip": ip,
                "claim_secret_hash": hash_token(claim_secret),
                "updated_at": _now_iso(),
            }
            if existing.get("approval_status") in ("rejected", "pending"):
                updates["name"] = clean_name
                updates["role"] = role
                updates["approval_status"] = "pending"
            self.db.employees.update_one({"pc_id": clean_pc}, {"$set": updates})
            refreshed = self.db.employees.find_one({"pc_id": clean_pc}, {"_id": 0})
            return {
                "employee_id": refreshed["employee_id"],
                "name": refreshed["name"],
                "role": refreshed.get("role", ""),
                "pc_id": clean_pc,
                "approval_status": refreshed["approval_status"],
                "claim_secret": claim_secret,
            }

        name_conflict = self.db.employees.find_one({"name": clean_name}, {"_id": 0})
        if name_conflict and name_conflict.get("pc_id") != clean_pc:
            raise ValueError(f"Employee '{clean_name}' is already registered on another PC ({name_conflict.get('pc_id')}).")

        employee_id = str(uuid.uuid4())
        claim_secret = generate_token(24)
        doc = {
            "employee_id": employee_id,
            "name": clean_name,
            "role": role,
            "pc_id": clean_pc,
            "hostname": hostname,
            "last_ip": ip,
            "approval_status": "pending",
            "device_token_hash": "",
            "pending_device_token": "",
            "claim_secret_hash": hash_token(claim_secret),
            "policy_override": None,
            "created_at": _now_iso(),
            "approved_at": None,
            "updated_at": _now_iso(),
        }
        self.db.employees.insert_one(doc)
        return {
            "employee_id": employee_id,
            "name": clean_name,
            "role": role,
            "pc_id": clean_pc,
            "approval_status": "pending",
            "claim_secret": claim_secret,
        }

    def check_enrollment_status(self, pc_id: str, claim_secret: str = "") -> dict[str, Any]:
        clean_pc = pc_id.strip().upper()
        emp = self.db.employees.find_one({"pc_id": clean_pc}, {"_id": 0})
        if not emp:
            return {"approval_status": "unregistered"}

        result: dict[str, Any] = {
            "employee_id": emp["employee_id"],
            "name": emp["name"],
            "role": emp.get("role", ""),
            "pc_id": emp["pc_id"],
            "approval_status": emp.get("approval_status", "pending"),
            "policy": self.get_effective_policy(emp),
        }

        if (
            emp.get("approval_status") == "approved"
            and emp.get("pending_device_token")
            and claim_secret
            and verify_token_hash(claim_secret, emp.get("claim_secret_hash", ""))
        ):
            result["device_token"] = emp["pending_device_token"]
            self.db.employees.update_one(
                {"employee_id": emp["employee_id"]},
                {"$set": {"pending_device_token": ""}},
            )
        return result

    def authenticate_device(self, token: str) -> dict[str, Any]:
        if not token:
            raise PermissionError("Missing device token.")
        emp = self.db.employees.find_one({"device_token_hash": hash_token(token)}, {"_id": 0})
        if not emp:
            raise PermissionError("Invalid device token.")
        if emp.get("approval_status") != "approved":
            raise PermissionError(f"Device access is {emp.get('approval_status')}.")
        return emp

    # ---- Admin employee & request management ----

    def list_employees(self, status_filter: str | None = None) -> list[dict[str, Any]]:
        query = {"approval_status": status_filter} if status_filter else {}
        docs = list(self.db.employees.find(query, {"_id": 0}).sort("name", 1))
        for d in docs:
            d.pop("device_token_hash", None)
            d.pop("pending_device_token", None)
            d.pop("claim_secret_hash", None)
        return docs

    def approve_employee(
        self,
        employee_id: str,
        role: str | None = None,
        policy_override: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        emp = self.db.employees.find_one({"employee_id": employee_id}, {"_id": 0})
        if not emp:
            raise KeyError("Employee not found.")
        device_token = generate_token(32)
        updates: dict[str, Any] = {
            "approval_status": "approved",
            "device_token_hash": hash_token(device_token),
            "pending_device_token": device_token,
            "approved_at": _now_iso(),
            "updated_at": _now_iso(),
        }
        if role is not None:
            updates["role"] = role.strip()
        if policy_override is not None:
            updates["policy_override"] = policy_override
        self.db.employees.update_one({"employee_id": employee_id}, {"$set": updates})
        updated = self.db.employees.find_one({"employee_id": employee_id}, {"_id": 0})
        if updated is None:
            raise KeyError("Employee not found.")
        updated.pop("device_token_hash", None)
        updated.pop("pending_device_token", None)
        updated.pop("claim_secret_hash", None)
        return updated

    def reject_employee(self, employee_id: str, reason: str = "rejected") -> dict[str, Any]:
        emp = self.db.employees.find_one({"employee_id": employee_id}, {"_id": 0})
        if not emp:
            raise KeyError("Employee not found.")
        status = "disabled" if reason == "disabled" else "rejected"
        self.db.employees.update_one(
            {"employee_id": employee_id},
            {
                "$set": {
                    "approval_status": status,
                    "device_token_hash": "",
                    "pending_device_token": "",
                    "updated_at": _now_iso(),
                }
            },
        )
        updated = self.db.employees.find_one({"employee_id": employee_id}, {"_id": 0})
        if updated is None:
            raise KeyError("Employee not found.")
        updated.pop("device_token_hash", None)
        updated.pop("pending_device_token", None)
        updated.pop("claim_secret_hash", None)
        return updated

    def update_employee(self, employee_id: str, updates_in: dict[str, Any]) -> dict[str, Any]:
        emp = self.db.employees.find_one({"employee_id": employee_id}, {"_id": 0})
        if not emp:
            raise KeyError("Employee not found.")
        updates: dict[str, Any] = {"updated_at": _now_iso()}
        if updates_in.get("name"):
            updates["name"] = str(updates_in["name"]).strip()
        if updates_in.get("role") is not None:
            updates["role"] = str(updates_in["role"]).strip()
        if updates_in.get("pc_id"):
            updates["pc_id"] = str(updates_in["pc_id"]).strip().upper()
        if updates_in.get("approval_status") in ("pending", "approved", "rejected", "disabled"):
            updates["approval_status"] = updates_in["approval_status"]
        if updates_in.get("clear_policy_override"):
            updates["policy_override"] = None
        elif updates_in.get("policy_override") is not None:
            updates["policy_override"] = updates_in["policy_override"]

        self.db.employees.update_one({"employee_id": employee_id}, {"$set": updates})
        updated = self.db.employees.find_one({"employee_id": employee_id}, {"_id": 0})
        if updated is None:
            raise KeyError("Employee not found.")
        updated.pop("device_token_hash", None)
        updated.pop("pending_device_token", None)
        updated.pop("claim_secret_hash", None)
        return updated

    # ---- Sync ingestion ----

    def sync_employee_batch(self, emp: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        emp_id = emp["employee_id"]
        emp_name = emp["name"]
        if payload.get("ip"):
            self.db.employees.update_one(
                {"employee_id": emp_id},
                {"$set": {"last_ip": str(payload["ip"]), "updated_at": _now_iso()}},
            )

        for sess in payload.get("sessions", []):
            doc = dict(sess)
            doc["employee_id"] = emp_id
            doc["employee_name"] = emp_name
            doc["updated_at"] = _now_iso()
            self.db.sessions.update_one({"session_id": doc["session_id"]}, {"$set": doc}, upsert=True)

        for act in payload.get("activity_daily", []):
            doc = {
                "employee_id": emp_id,
                "employee_name": emp_name,
                "work_date": act["work_date"],
                "active_seconds": float(act.get("active_seconds", 0.0)),
                "idle_seconds": float(act.get("idle_seconds", 0.0)),
                "updated_at": act.get("updated_at") or _now_iso(),
            }
            self.db.activity_daily.update_one(
                {"employee_id": emp_id, "work_date": doc["work_date"]},
                {"$set": doc},
                upsert=True,
            )

        for rec in payload.get("work_records", []):
            rec_id = rec.get("record_id") or str(uuid.uuid4())
            doc = dict(rec)
            doc["record_id"] = rec_id
            doc["employee_id"] = emp_id
            doc["employee_name"] = emp_name
            doc["updated_at"] = doc.get("updated_at") or _now_iso()
            self.db.work_records.update_one(
                {"employee_id": emp_id, "work_date": doc["work_date"]},
                {"$set": doc},
                upsert=True,
            )

        return {
            "ok": True,
            "synced_sessions": len(payload.get("sessions", [])),
            "synced_activity": len(payload.get("activity_daily", [])),
            "synced_records": len(payload.get("work_records", [])),
            "policy": self.get_effective_policy(emp),
        }

    def save_screenshot(
        self,
        emp: dict[str, Any],
        screenshot_id: str,
        work_date: str,
        project: str,
        source: str,
        captured_at: str,
        note: str,
        original_filename: str,
        file_bytes: bytes,
    ) -> dict[str, Any]:
        safe_user = sanitize_username(emp["name"])
        ext = Path(original_filename or "capture.jpg").suffix.lower()
        if ext not in (".jpg", ".jpeg", ".png", ".webp", ".bmp"):
            ext = ".jpg"
        safe_name = Path(original_filename).name
        if not safe_name or "/" in safe_name or "\\" in safe_name:
            safe_name = f"{screenshot_id}{ext}"
        rel_path = f"screenshot/{safe_user}/{safe_name}"
        abs_path = self.storage_root / "screenshot" / safe_user / safe_name
        abs_path.parent.mkdir(parents=True, exist_ok=True)
        abs_path.write_bytes(file_bytes)

        doc = {
            "screenshot_id": screenshot_id,
            "employee_id": emp["employee_id"],
            "employee_name": emp["name"],
            "work_date": work_date,
            "project": project,
            "source": source or "auto",
            "rel_path": rel_path,
            "captured_at": captured_at or _now_iso(),
            "note": note,
        }
        self.db.work_screenshots.update_one({"screenshot_id": screenshot_id}, {"$set": doc}, upsert=True)
        return doc

    # ---- Admin data views & manual add/edit ----

    def admin_upsert_work_record(self, employee_id: str, rec: dict[str, Any]) -> dict[str, Any]:
        emp = self.db.employees.find_one({"employee_id": employee_id}, {"_id": 0})
        if not emp:
            raise KeyError("Employee not found.")
        existing = self.db.work_records.find_one(
            {"employee_id": employee_id, "work_date": rec["work_date"]}, {"_id": 0}
        )
        record_id = (existing or {}).get("record_id") or rec.get("record_id") or str(uuid.uuid4())
        doc = {
            "record_id": record_id,
            "employee_id": employee_id,
            "employee_name": emp["name"],
            "work_date": rec["work_date"],
            "project": rec.get("project", ""),
            "office_in": rec.get("office_in", ""),
            "desktop_in": rec.get("desktop_in", ""),
            "system_out": rec.get("system_out", ""),
            "break_hours": float(rec.get("break_hours") or 0.5),
            "work_hours": rec.get("work_hours"),
            "status": rec.get("status", "In Progress"),
            "quality": rec.get("quality", ""),
            "productivity": rec.get("productivity", ""),
            "task": rec.get("task", ""),
            "remarks": rec.get("remarks", ""),
            "updated_by": "admin",
            "updated_at": _now_iso(),
        }
        self.db.work_records.update_one(
            {"employee_id": employee_id, "work_date": doc["work_date"]},
            {"$set": doc},
            upsert=True,
        )
        return doc

    def list_sessions(self, work_date: str | None = None, employee_id: str | None = None) -> list[dict[str, Any]]:
        q: dict[str, Any] = {}
        if work_date:
            q["work_date"] = work_date
        if employee_id:
            q["employee_id"] = employee_id
        return list(self.db.sessions.find(q, {"_id": 0}).sort("login_at", -1))

    def list_activity(self, work_date: str | None = None, employee_id: str | None = None) -> list[dict[str, Any]]:
        q: dict[str, Any] = {}
        if work_date:
            q["work_date"] = work_date
        if employee_id:
            q["employee_id"] = employee_id
        return list(self.db.activity_daily.find(q, {"_id": 0}).sort([("work_date", -1), ("employee_name", 1)]))

    def list_work_records(self, work_date: str | None = None, employee_id: str | None = None) -> list[dict[str, Any]]:
        q: dict[str, Any] = {}
        if work_date:
            q["work_date"] = work_date
        if employee_id:
            q["employee_id"] = employee_id
        return list(self.db.work_records.find(q, {"_id": 0}).sort([("work_date", -1), ("employee_name", 1)]))

    def list_screenshots(self, work_date: str | None = None, employee_id: str | None = None) -> list[dict[str, Any]]:
        q: dict[str, Any] = {}
        if work_date:
            q["work_date"] = work_date
        if employee_id:
            q["employee_id"] = employee_id
        return list(self.db.work_screenshots.find(q, {"_id": 0}).sort("captured_at", -1))

    def get_screenshot_path(self, screenshot_id: str) -> Path | None:
        doc = self.db.work_screenshots.find_one({"screenshot_id": screenshot_id}, {"_id": 0})
        if not doc:
            return None
        path = (self.storage_root / doc["rel_path"]).resolve()
        if not str(path).startswith(str(self.storage_root.resolve())):
            return None
        return path

    def delete_screenshot(self, screenshot_id: str) -> bool:
        doc = self.db.work_screenshots.find_one({"screenshot_id": screenshot_id}, {"_id": 0})
        if not doc:
            return False
        path = (self.storage_root / doc["rel_path"]).resolve()
        if str(path).startswith(str(self.storage_root.resolve())) and path.is_file():
            try:
                path.unlink()
            except OSError:
                pass
        return self.db.work_screenshots.delete_one({"screenshot_id": screenshot_id}) > 0

    def get_export_bundle(self, employee_id: str | None = None) -> dict[str, Any]:
        return {
            "employees": self.list_employees() if not employee_id else [
                e for e in self.list_employees() if e["employee_id"] == employee_id
            ],
            "sessions": self.list_sessions(employee_id=employee_id),
            "activity_daily": self.list_activity(employee_id=employee_id),
            "work_records": self.list_work_records(employee_id=employee_id),
            "screenshots": self.list_screenshots(employee_id=employee_id),
        }
