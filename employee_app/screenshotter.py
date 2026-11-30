"""Transparent policy-driven screenshot capture into screenshot/<username>/."""

from __future__ import annotations

import importlib
import time
import uuid
from datetime import datetime
from pathlib import Path
from typing import Any, Callable

from PIL import Image, ImageGrab

from tripoly_core.config import get_screenshot_dir, sanitize_username
from tripoly_core.local_db import LocalDatabase


def capture_screen_jpeg(dest_path: Path, max_width: int = 1600, quality: int = 75) -> Path:
    """Capture desktop screen and write a compressed JPEG file."""
    dest_path.parent.mkdir(parents=True, exist_ok=True)
    img: Image.Image | None = None
    try:
        img = ImageGrab.grab(all_screens=True)
    except Exception:
        try:
            mss_mod = importlib.import_module("mss")
            with mss_mod.mss() as sct:
                mon = sct.monitors[0]
                shot = sct.grab(mon)
                img = Image.frombytes("RGB", shot.size, shot.bgra, "raw", "BGRX")
        except Exception as ex:
            raise RuntimeError(f"Unable to capture screen: {ex}") from ex

    if img is None:
        raise RuntimeError("Unable to capture screen: returned empty image.")
    if img.mode != "RGB":
        img = img.convert("RGB")
    if max_width and img.width > max_width:
        ratio = max_width / float(img.width)
        img = img.resize((max_width, max(1, int(img.height * ratio))), Image.Resampling.LANCZOS)
    img.save(str(dest_path), format="JPEG", quality=quality, optimize=True)
    return dest_path


class ScreenshotScheduler:
    """Triggers scheduled screenshots based on Admin-configured interval & idle policy."""

    def __init__(
        self,
        db: LocalDatabase,
        app_dir: Path,
        employee_id: str,
        employee_name: str,
        capture_fn: Callable[[Path], Path] = capture_screen_jpeg,
        mono_fn: Callable[[], float] = time.time,
        now_fn: Callable[[], datetime] = datetime.now,
    ) -> None:
        self.db = db
        self.app_dir = app_dir
        self.employee_id = employee_id
        self.employee_name = employee_name
        self._capture_fn = capture_fn
        self._mono_fn = mono_fn
        self._now_fn = now_fn
        self._last_capture_mono = self._mono_fn()
        self.last_capture_label = "Not captured yet"

    def maybe_capture(
        self,
        policy: dict[str, Any],
        is_idle: bool,
        project: str = "",
    ) -> dict[str, Any] | None:
        interval_min = int(policy.get("screenshot_interval_minutes", 10))
        if interval_min <= 0:
            return None
        if is_idle and bool(policy.get("pause_screenshots_when_idle", True)):
            return None

        now_mono = self._mono_fn()
        if (now_mono - self._last_capture_mono) < (interval_min * 60):
            return None

        self._last_capture_mono = now_mono
        return self.capture_now(project=project, source="auto", note="Scheduled work capture")

    def capture_now(
        self,
        project: str = "",
        source: str = "auto",
        note: str = "",
    ) -> dict[str, Any] | None:
        now_dt = self._now_fn()
        day = now_dt.date().isoformat()
        stamp = now_dt.strftime("%Y-%m-%d_%H-%M-%S")
        safe_user = sanitize_username(self.employee_name)
        folder = get_screenshot_dir(self.employee_name, root_dir=self.app_dir)
        filename = f"{stamp}.jpg"
        dest = folder / filename
        if dest.exists():
            filename = f"{stamp}_{uuid.uuid4().hex[:6]}.jpg"
            dest = folder / filename

        self._capture_fn(dest)
        shot = {
            "screenshot_id": str(uuid.uuid4()),
            "employee_id": self.employee_id,
            "employee_name": self.employee_name,
            "work_date": day,
            "project": project,
            "source": source,
            "local_path": str(dest),
            "rel_path": f"screenshot/{safe_user}/{filename}",
            "captured_at": now_dt.isoformat(timespec="seconds"),
            "note": note,
            "uploaded": 0,
        }
        self.db.insert_screenshot(shot, enqueue=True)
        self.last_capture_label = now_dt.strftime("%I:%M:%S %p")
        return shot
