"""Excel export utilities for per-employee `screenshots.<username>.xlsx` and master workbook."""

from __future__ import annotations

from datetime import datetime
from pathlib import Path
from typing import Any

from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill

from .config import get_master_excel_path, get_user_excel_path


def parse_time_ampm(value: str) -> datetime:
    cleaned = (value or "").strip().upper().replace(".", "")
    for fmt in ("%I:%M %p", "%I:%M%p", "%H:%M"):
        try:
            return datetime.strptime(cleaned, fmt)
        except ValueError:
            pass
    raise ValueError("Use 12-hour format, e.g. 09:00 AM or 06:30 PM")


def normalize_time_ampm(value: str) -> str:
    cleaned = (value or "").strip()
    if not cleaned:
        return ""
    return parse_time_ampm(cleaned).strftime("%I:%M %p")


def _style_workbook(wb: Workbook) -> None:
    header_font = Font(bold=True, color="FFFFFF")
    header_fill = PatternFill("solid", fgColor="263B5A")
    for ws in wb.worksheets:
        ws.freeze_panes = "A2"
        if ws.max_row >= 1 and ws.max_column >= 1:
            ws.auto_filter.ref = ws.dimensions
        for cell in ws[1]:
            cell.font = header_font
            cell.fill = header_fill
        for col in ws.columns:
            letter = col[0].column_letter
            max_len = max((len(str(x.value or "")) for x in col[:250]), default=10)
            ws.column_dimensions[letter].width = min(55, max(12, max_len + 2))


def export_user_excel(
    username: str,
    sessions: list[dict[str, Any]],
    work_records: list[dict[str, Any]],
    screenshots: list[dict[str, Any]],
    excel_dir: Path | None = None,
) -> Path:
    """Create/refresh `excel/screenshots.<username>.xlsx` for one employee."""
    target = get_user_excel_path(username, excel_dir=excel_dir)
    wb = Workbook()

    ws_sess = wb.active
    ws_sess.title = "Sessions (Login-Logout)"
    ws_sess.append(
        [
            "Date",
            "Employee",
            "PC ID",
            "IP Address",
            "Login At",
            "Logout At",
            "Logout Reason",
            "Active Hours",
            "Idle Hours",
        ]
    )
    for s in sessions:
        ws_sess.append(
            [
                s.get("work_date", ""),
                s.get("employee_name", username),
                s.get("pc_id", ""),
                s.get("ip", ""),
                s.get("login_at", ""),
                s.get("logout_at") or "Active / Open",
                s.get("logout_reason") or "-",
                round(float(s.get("active_seconds", 0.0)) / 3600.0, 2),
                round(float(s.get("idle_seconds", 0.0)) / 3600.0, 2),
            ]
        )

    ws_work = wb.create_sheet("Daily Work")
    ws_work.append(
        [
            "Date",
            "Project / Client",
            "Office In",
            "Desktop Start",
            "System Exit",
            "Lunch Hours",
            "Work Hours",
            "Status",
            "Quality",
            "Productivity",
            "Task / Progress",
            "Remarks",
            "Updated By",
        ]
    )
    for r in work_records:
        ws_work.append(
            [
                r.get("work_date", ""),
                r.get("project", ""),
                r.get("office_in", ""),
                r.get("desktop_in", ""),
                r.get("system_out", ""),
                r.get("break_hours", 0.5),
                r.get("work_hours", ""),
                r.get("status", ""),
                r.get("quality", ""),
                r.get("productivity", ""),
                r.get("task", ""),
                r.get("remarks", ""),
                r.get("updated_by", "employee"),
            ]
        )

    ws_shots = wb.create_sheet("Screenshots")
    ws_shots.append(["Date", "Captured At", "Project / Client", "Source", "Screenshot Path", "Note"])
    for sh in screenshots:
        ws_shots.append(
            [
                sh.get("work_date", ""),
                sh.get("captured_at", ""),
                sh.get("project", ""),
                sh.get("source", "auto"),
                sh.get("rel_path") or sh.get("local_path", ""),
                sh.get("note", ""),
            ]
        )

    _style_workbook(wb)
    wb.save(str(target))
    return target


def export_master_excel(bundle: dict[str, Any], excel_dir: Path | None = None) -> tuple[Path, list[Path]]:
    """Generate master workbook and per-user `screenshots.<username>.xlsx` workbooks."""
    employees = bundle.get("employees", [])
    sessions = bundle.get("sessions", [])
    activity_daily = bundle.get("activity_daily", [])
    work_records = bundle.get("work_records", [])
    screenshots = bundle.get("screenshots", [])

    master_path = get_master_excel_path(excel_dir=excel_dir)
    wb = Workbook()

    ws_emp = wb.active
    ws_emp.title = "Employee Register"
    ws_emp.append(["Employee", "Designation", "PC ID", "Hostname", "Last IP", "Approval Status", "Idle Threshold (s)", "Screenshot Interval (m)"])
    for e in sorted(employees, key=lambda x: str(x.get("name", ""))):
        ov = e.get("policy_override") or {}
        ws_emp.append(
            [
                e.get("name", ""),
                e.get("role", ""),
                e.get("pc_id", ""),
                e.get("hostname", ""),
                e.get("last_ip", ""),
                e.get("approval_status", ""),
                ov.get("idle_threshold_seconds", "Global"),
                ov.get("screenshot_interval_minutes", "Global"),
            ]
        )

    ws_sess = wb.create_sheet("Sessions (Login-Logout)")
    ws_sess.append(["Employee", "Date", "PC ID", "IP", "Login At", "Logout At", "Logout Reason", "Active Hours", "Idle Hours"])
    for s in sessions:
        ws_sess.append(
            [
                s.get("employee_name", ""),
                s.get("work_date", ""),
                s.get("pc_id", ""),
                s.get("ip", ""),
                s.get("login_at", ""),
                s.get("logout_at") or "Active / Open",
                s.get("logout_reason") or "-",
                round(float(s.get("active_seconds", 0.0)) / 3600.0, 2),
                round(float(s.get("idle_seconds", 0.0)) / 3600.0, 2),
            ]
        )

    ws_act = wb.create_sheet("Activity & Idle Hours")
    ws_act.append(["Employee", "Date", "Active Seconds", "Active Hours", "Idle Seconds", "Idle Hours"])
    for a in activity_daily:
        asec = float(a.get("active_seconds", 0.0))
        isec = float(a.get("idle_seconds", 0.0))
        ws_act.append(
            [
                a.get("employee_name", ""),
                a.get("work_date", ""),
                round(asec, 1),
                round(asec / 3600.0, 2),
                round(isec, 1),
                round(isec / 3600.0, 2),
            ]
        )

    ws_work = wb.create_sheet("Daily Work")
    ws_work.append(
        [
            "Employee",
            "Date",
            "Project / Client",
            "Office In",
            "Desktop Start",
            "System Exit",
            "Lunch Hours",
            "Work Hours",
            "Status",
            "Quality",
            "Productivity",
            "Task / Progress",
            "Remarks",
            "Updated By",
        ]
    )
    for r in work_records:
        ws_work.append(
            [
                r.get("employee_name", ""),
                r.get("work_date", ""),
                r.get("project", ""),
                r.get("office_in", ""),
                r.get("desktop_in", ""),
                r.get("system_out", ""),
                r.get("break_hours", 0.5),
                r.get("work_hours", ""),
                r.get("status", ""),
                r.get("quality", ""),
                r.get("productivity", ""),
                r.get("task", ""),
                r.get("remarks", ""),
                r.get("updated_by", "employee"),
            ]
        )

    ws_shots = wb.create_sheet("Work Screenshots")
    ws_shots.append(["Employee", "Date", "Project / Client", "Source", "Captured At", "Relative Path", "Note"])
    for sh in screenshots:
        ws_shots.append(
            [
                sh.get("employee_name", ""),
                sh.get("work_date", ""),
                sh.get("project", ""),
                sh.get("source", "auto"),
                sh.get("captured_at", ""),
                sh.get("rel_path", ""),
                sh.get("note", ""),
            ]
        )

    _style_workbook(wb)
    wb.save(str(master_path))

    per_user_paths: list[Path] = []
    names = sorted({str(e.get("name", "")).strip() for e in employees if e.get("name")})
    for name in names:
        u_sess = [s for s in sessions if s.get("employee_name") == name]
        u_work = [r for r in work_records if r.get("employee_name") == name]
        u_shots = [sh for sh in screenshots if sh.get("employee_name") == name]
        per_user_paths.append(export_user_excel(name, u_sess, u_work, u_shots, excel_dir=excel_dir))

    return master_path, per_user_paths
