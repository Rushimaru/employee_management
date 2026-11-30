"""Configuration, constants, and local path helpers for TRIPOLY applications."""

from __future__ import annotations

import json
import os
import re
import sys
from pathlib import Path
from typing import Any

COMPANY_EMAIL = "info@tripolystudio.com"
ADMIN_EMAIL = "Prachit@tripolystudio.com"
ADDITIONAL_ADMIN_EMAIL = "Vishal@tripolystudio.com"
VISHAL_PHONE = "9898869160"
REPORT_EMAILS = [COMPANY_EMAIL, ADMIN_EMAIL, ADDITIONAL_ADMIN_EMAIL]
COMPANY_PHONE = "9898371717"
ADMIN_PHONE = "9898869160"

DESIGNATIONS = [
    "3D Visualizer – Exterior",
    "3D Visualizer – Interior",
    "3D Visualizer – Walkthrough",
    "3D Visualization Artist",
    "Architectural Visualization Artist",
    "3D Modeler",
    "3D Modeler – Architectural",
    "BIM Modeler",
    "BIM Coordinator",
    "BIM Architect",
    "BIM Technician / Revit Technician",
    "BIM Manager",
    "CAD Draftsman",
    "Video Editor",
    "Motion Graphics Artist",
    "Graphics Designer",
    "Graphic Designer – Branding",
    "Architect",
    "Interior Designer",
    "Landscape Designer",
    "Project Coordinator",
    "Project Manager – Visualization",
    "Quality Control / Render Reviewer",
    "IT Support Executive",
    "IT Administrator",
    "IT Systems & Network Administrator",
    "Software Developer",
    "Web / Application Developer",
    "Technical Support Engineer",
    "Marketing Executive",
    "Business Development Executive",
    "Admin / Operations Executive",
    "Studio Manager",
]

DEFAULT_POLICY: dict[str, Any] = {
    "idle_threshold_seconds": 60,
    "screenshot_interval_minutes": 10,
    "pause_screenshots_when_idle": True,
    "shift_cutoff_time": "19:00",
}


def get_app_data_dir() -> Path:
    """Return the writable application data directory (overridable via TRIPOLY_DATA_DIR)."""
    override = os.environ.get("TRIPOLY_DATA_DIR", "").strip()
    if override:
        path = Path(override)
    elif sys.platform == "win32":
        base = os.environ.get("LOCALAPPDATA") or str(Path.home() / "AppData" / "Local")
        path = Path(base) / "TRIPOLY"
    else:
        path = Path.home() / ".tripoly"
    path.mkdir(parents=True, exist_ok=True)
    return path


def sanitize_username(username: str) -> str:
    """Sanitize an employee display name for filesystem folders and Excel filenames."""
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", (username or "").strip()).strip("._")
    return cleaned or "unknown_user"


def get_screenshot_dir(username: str, root_dir: Path | None = None) -> Path:
    """Return `screenshot/<username>/` path and ensure it exists."""
    base = root_dir or get_app_data_dir()
    folder = base / "screenshot" / sanitize_username(username)
    folder.mkdir(parents=True, exist_ok=True)
    return folder


def get_excel_dir(root_dir: Path | None = None) -> Path:
    """Return `excel/` output directory and ensure it exists."""
    base = root_dir or get_app_data_dir()
    folder = base / "excel"
    folder.mkdir(parents=True, exist_ok=True)
    return folder


def get_user_excel_path(username: str, excel_dir: Path | None = None) -> Path:
    """Return per-user Excel path `excel/screenshots.<username>.xlsx`."""
    target_dir = excel_dir or get_excel_dir()
    target_dir.mkdir(parents=True, exist_ok=True)
    return target_dir / f"screenshots.{sanitize_username(username)}.xlsx"


def get_master_excel_path(excel_dir: Path | None = None) -> Path:
    """Return master Admin Excel path `excel/TRIPOLY_Master_Report.xlsx`."""
    target_dir = excel_dir or get_excel_dir()
    target_dir.mkdir(parents=True, exist_ok=True)
    return target_dir / "TRIPOLY_Master_Report.xlsx"


def _read_json(path: Path, default: dict[str, Any]) -> dict[str, Any]:
    if path.exists():
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except Exception:
            pass
    return dict(default)


def _write_json(path: Path, data: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")
    tmp.replace(path)


def load_client_settings(app_dir: Path | None = None) -> dict[str, Any]:
    """Load persisted server URL and startup preferences."""
    base = app_dir or get_app_data_dir()
    default = {
        "server_url": "https://your-vps-domain.com",
        "auto_start": True,
        "excel_output_dir": str(get_excel_dir(base)),
    }
    data = _read_json(base / "client_settings.json", default)
    for k, v in default.items():
        data.setdefault(k, v)
    return data


def save_client_settings(settings: dict[str, Any], app_dir: Path | None = None) -> None:
    base = app_dir or get_app_data_dir()
    _write_json(base / "client_settings.json", settings)


def load_device_profile(app_dir: Path | None = None) -> dict[str, Any]:
    """Load cached employee enrollment & approval metadata."""
    base = app_dir or get_app_data_dir()
    default = {
        "employee_id": "",
        "name": "",
        "role": "",
        "pc_id": "",
        "hostname": "",
        "last_ip": "",
        "approval_status": "unregistered",
        "device_token": "",
    }
    data = _read_json(base / "device_profile.json", default)
    for k, v in default.items():
        data.setdefault(k, v)
    return data


def save_device_profile(profile: dict[str, Any], app_dir: Path | None = None) -> None:
    base = app_dir or get_app_data_dir()
    _write_json(base / "device_profile.json", profile)


def load_admin_settings(app_dir: Path | None = None) -> dict[str, Any]:
    """Load Admin desktop client settings (VPS URL, cached session, Excel path)."""
    base = app_dir or get_app_data_dir()
    default = {
        "server_url": "https://your-vps-domain.com",
        "excel_output_dir": str(get_excel_dir(base)),
        "admin_token": "",
    }
    data = _read_json(base / "admin_settings.json", default)
    for k, v in default.items():
        data.setdefault(k, v)
    return data


def save_admin_settings(settings: dict[str, Any], app_dir: Path | None = None) -> None:
    base = app_dir or get_app_data_dir()
    _write_json(base / "admin_settings.json", settings)
