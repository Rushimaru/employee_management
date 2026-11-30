"""Pydantic request/response schemas for the TRIPOLY FastAPI backend."""

from __future__ import annotations

from typing import Any
from pydantic import BaseModel, Field


class AdminSetupRequest(BaseModel):
    password: str = Field(min_length=8, max_length=128)


class AdminLoginRequest(BaseModel):
    password: str = Field(min_length=1, max_length=128)


class AdminChangePasswordRequest(BaseModel):
    new_password: str = Field(min_length=8, max_length=128)


class EnrollRequest(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    role: str = Field(default="", max_length=120)
    pc_id: str = Field(min_length=4, max_length=64)
    hostname: str = Field(default="", max_length=120)
    ip: str = Field(default="", max_length=64)


class PolicyPayload(BaseModel):
    idle_threshold_seconds: int = Field(default=60, ge=5, le=7200)
    screenshot_interval_minutes: int = Field(default=10, ge=0, le=240)
    pause_screenshots_when_idle: bool = True
    shift_cutoff_time: str = Field(default="19:00", max_length=10)


class EmployeeApproveRequest(BaseModel):
    role: str | None = None
    policy_override: PolicyPayload | None = None


class EmployeeUpdateRequest(BaseModel):
    name: str | None = None
    role: str | None = None
    approval_status: str | None = None
    pc_id: str | None = None
    policy_override: PolicyPayload | None = None
    clear_policy_override: bool = False


class SessionItem(BaseModel):
    session_id: str
    work_date: str
    pc_id: str
    ip: str = ""
    login_at: str
    last_seen_at: str
    logout_at: str | None = None
    logout_reason: str | None = None
    active_seconds: float = 0.0
    idle_seconds: float = 0.0


class ActivityDailyItem(BaseModel):
    work_date: str
    active_seconds: float = 0.0
    idle_seconds: float = 0.0
    updated_at: str = ""


class WorkRecordItem(BaseModel):
    record_id: str | None = None
    employee_id: str | None = None
    employee_name: str | None = None
    work_date: str
    project: str = ""
    office_in: str = ""
    desktop_in: str = ""
    system_out: str = ""
    break_hours: float = 0.5
    work_hours: float | None = None
    status: str = "In Progress"
    quality: str = ""
    productivity: str = ""
    task: str = ""
    remarks: str = ""
    updated_by: str = "employee"
    updated_at: str = ""


class SyncBatchRequest(BaseModel):
    ip: str = ""
    sessions: list[SessionItem] = Field(default_factory=list)
    activity_daily: list[ActivityDailyItem] = Field(default_factory=list)
    work_records: list[WorkRecordItem] = Field(default_factory=list)
    extra: dict[str, Any] = Field(default_factory=dict)
