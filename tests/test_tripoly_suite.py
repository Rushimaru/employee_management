"""Automated unit and integration tests for TRIPOLY core, backend service, and offline sync."""

from __future__ import annotations

import tempfile
import unittest
from datetime import datetime, timedelta
from pathlib import Path

from openpyxl import load_workbook
from PIL import Image

from employee_app.screenshotter import ScreenshotScheduler
from employee_app.sync_worker import SyncWorker
from server.db import InMemoryMongoDatabase
from server.service import TripolyService
from tripoly_core.config import get_user_excel_path, sanitize_username
from tripoly_core.device_id import get_pc_id, valid_ip
from tripoly_core.excel_sync import export_master_excel
from tripoly_core.idle_tracker import ActivityEngine
from tripoly_core.local_db import LocalDatabase
from tripoly_core.security import (
    hash_password,
    sign_admin_jwt,
    verify_admin_jwt,
    verify_password,
)


class TripolySuiteTests(unittest.TestCase):
    def test_security_and_device_id(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            pc1 = get_pc_id(app_dir=tmp_path)
            pc2 = get_pc_id(app_dir=tmp_path)
            self.assertTrue(pc1.startswith("PC-"))
            self.assertEqual(pc1, pc2)
            self.assertTrue(valid_ip("192.168.1.50"))
            self.assertFalse(valid_ip("999.168.1.50"))

            pw_rec = hash_password("StrongPass123")
            self.assertTrue(verify_password("StrongPass123", pw_rec))
            self.assertFalse(verify_password("WrongPass", pw_rec))

            jwt = sign_admin_jwt({"sub": "admin"}, "secret-key", ttl_seconds=60)
            self.assertEqual(verify_admin_jwt(jwt, "secret-key")["sub"], "admin")
            self.assertIsNone(verify_admin_jwt(jwt, "wrong-secret"))

    def test_activity_engine_idle_and_shutdown_recovery(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            db = LocalDatabase(Path(tmp) / "local.db")
            db.save_policy(
                {
                    "idle_threshold_seconds": 30,
                    "screenshot_interval_minutes": 5,
                    "pause_screenshots_when_idle": True,
                    "shift_cutoff_time": "23:59",
                }
            )

            clock = [1000.0]
            idle_val = [0.0]
            now_dt = [datetime(2026, 11, 27, 10, 0, 0)]

            def mono() -> float:
                return clock[0]

            def now() -> datetime:
                return now_dt[0]

            engine = ActivityEngine(
                db=db,
                employee_id="emp-1",
                employee_name="Rahul Patel",
                pc_id="PC-1234567890AB",
                ip="192.168.0.10",
                idle_fn=lambda: idle_val[0],
                now_fn=now,
                mono_fn=mono,
            )

            # 2 seconds active
            for _ in range(2):
                clock[0] += 1.0
                now_dt[0] += timedelta(seconds=1)
                idle_val[0] = 2.0
                snap = engine.tick()
            self.assertEqual(snap["state"], "Active")
            self.assertAlmostEqual(snap["active_seconds"], 2.0, places=2)
            self.assertAlmostEqual(snap["idle_seconds"], 0.0, places=2)

            # 3 seconds idle (>= 30s threshold)
            for _ in range(3):
                clock[0] += 1.0
                now_dt[0] += timedelta(seconds=1)
                idle_val[0] = 45.0
                snap = engine.tick()
            self.assertEqual(snap["state"], "Idle")
            self.assertAlmostEqual(snap["active_seconds"], 2.0, places=2)
            self.assertAlmostEqual(snap["idle_seconds"], 3.0, places=2)

            # Admin lowers idle threshold to 10s dynamically
            engine.refresh_policy({"idle_threshold_seconds": 10, "screenshot_interval_minutes": 15})
            clock[0] += 1.0
            now_dt[0] += timedelta(seconds=1)
            idle_val[0] = 15.0
            snap = engine.tick()
            self.assertEqual(snap["state"], "Idle")
            self.assertAlmostEqual(snap["idle_seconds"], 4.0, places=2)

            # Shutdown hook closes session cleanly
            closed = engine.close_session(reason="shutdown")
            self.assertIsNotNone(closed["logout_at"])
            self.assertEqual(closed["logout_reason"], "shutdown")

            # Simulate an unclosed session from power loss and verify recovery
            db.upsert_session(
                {
                    "session_id": "crash-sess-1",
                    "employee_id": "emp-1",
                    "employee_name": "Rahul Patel",
                    "pc_id": "PC-1234567890AB",
                    "ip": "192.168.0.10",
                    "work_date": "2026-11-26",
                    "login_at": "2026-11-26T09:00:00",
                    "last_seen_at": "2026-11-26T18:12:00",
                    "logout_at": None,
                    "logout_reason": None,
                    "active_seconds": 100.0,
                    "idle_seconds": 20.0,
                },
                enqueue=False,
            )
            recovered = db.recover_unclosed_sessions()
            self.assertEqual(len(recovered), 1)
            self.assertEqual(recovered[0]["logout_at"], "2026-11-26T18:12:00")
            self.assertEqual(recovered[0]["logout_reason"], "recovered_power_loss")

    def test_server_enrollment_policy_sync_and_excel(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            db = InMemoryMongoDatabase()
            svc = TripolyService(db, storage_root=root / "server_data", secret_key="super-secret")

            # Setup Admin
            self.assertFalse(svc.is_admin_configured())
            admin_token = svc.setup_admin("AdminPass99")
            self.assertTrue(svc.verify_admin_bearer(admin_token))

            # Employee enrolls with PC ID
            enroll_res = svc.enroll_employee(
                name="Rahul Patel",
                role="3D Modeler",
                pc_id="PC-AABBCC112233",
                hostname="WORKSTATION-01",
                ip="192.168.0.55",
            )
            self.assertEqual(enroll_res["approval_status"], "pending")
            emp_id = enroll_res["employee_id"]
            claim_secret = enroll_res["claim_secret"]

            # Before approval, no token issued
            st_pending = svc.check_enrollment_status("PC-AABBCC112233", claim_secret)
            self.assertEqual(st_pending["approval_status"], "pending")
            self.assertNotIn("device_token", st_pending)

            # Admin updates global idle & screenshot policy and approves employee
            svc.update_global_policy(
                {
                    "idle_threshold_seconds": 45,
                    "screenshot_interval_minutes": 15,
                    "pause_screenshots_when_idle": True,
                    "shift_cutoff_time": "19:00",
                }
            )
            svc.approve_employee(emp_id)

            # Wrong claim secret cannot retrieve device_token
            bad_claim = svc.check_enrollment_status("PC-AABBCC112233", "wrong-secret")
            self.assertNotIn("device_token", bad_claim)

            # Correct claim secret retrieves device_token once + dynamic policy
            st_approved = svc.check_enrollment_status("PC-AABBCC112233", claim_secret)
            self.assertEqual(st_approved["approval_status"], "approved")
            self.assertIn("device_token", st_approved)
            self.assertEqual(st_approved["policy"]["idle_threshold_seconds"], 45)
            self.assertEqual(st_approved["policy"]["screenshot_interval_minutes"], 15)

            emp = svc.authenticate_device(st_approved["device_token"])
            self.assertEqual(emp["name"], "Rahul Patel")

            # Sync batch + screenshot upload
            sync_res = svc.sync_employee_batch(
                emp,
                {
                    "ip": "192.168.0.55",
                    "sessions": [
                        {
                            "session_id": "sess-1",
                            "work_date": "2026-11-27",
                            "pc_id": "PC-AABBCC112233",
                            "ip": "192.168.0.55",
                            "login_at": "2026-11-27T09:30:00",
                            "last_seen_at": "2026-11-27T18:00:00",
                            "logout_at": "2026-11-27T18:00:00",
                            "logout_reason": "shutdown",
                            "active_seconds": 28800,
                            "idle_seconds": 1200,
                        }
                    ],
                    "activity_daily": [
                        {"work_date": "2026-11-27", "active_seconds": 28800, "idle_seconds": 1200}
                    ],
                    "work_records": [],
                },
            )
            self.assertEqual(sync_res["synced_sessions"], 1)

            # Admin adds daily work data on user
            svc.admin_upsert_work_record(
                emp_id,
                {
                    "work_date": "2026-11-27",
                    "project": "Villa Exterior",
                    "status": "Completed",
                    "work_hours": 8.0,
                    "task": "Final renders",
                },
            )

            # Save screenshot under screenshot/<username>/
            img_path = root / "sample.jpg"
            Image.new("RGB", (100, 80), color=(40, 80, 120)).save(img_path, format="JPEG")
            shot_doc = svc.save_screenshot(
                emp=emp,
                screenshot_id="shot-1",
                work_date="2026-11-27",
                project="Villa Exterior",
                source="auto",
                captured_at="2026-11-27T11:00:00",
                note="Scheduled",
                original_filename="2026-11-27_11-00-00.jpg",
                file_bytes=img_path.read_bytes(),
            )
            self.assertEqual(shot_doc["rel_path"], "screenshot/Rahul_Patel/2026-11-27_11-00-00.jpg")
            self.assertTrue((root / "server_data" / shot_doc["rel_path"]).is_file())

            # Export master + per-user screenshots.<username>.xlsx
            bundle = svc.get_export_bundle()
            master_xlsx, user_xlsxs = export_master_excel(bundle, excel_dir=root / "excel")
            self.assertTrue(master_xlsx.is_file())
            expected_user_xlsx = get_user_excel_path("Rahul Patel", excel_dir=root / "excel")
            self.assertEqual(user_xlsxs, [expected_user_xlsx])
            self.assertEqual(expected_user_xlsx.name, f"screenshots.{sanitize_username('Rahul Patel')}.xlsx")

            wb = load_workbook(expected_user_xlsx)
            self.assertIn("Sessions (Login-Logout)", wb.sheetnames)
            self.assertIn("Daily Work", wb.sheetnames)
            self.assertIn("Screenshots", wb.sheetnames)
            self.assertEqual(wb["Sessions (Login-Logout)"]["G2"].value, "shutdown")
            self.assertEqual(wb["Daily Work"]["M2"].value, "admin")

    def test_screenshot_scheduler_and_offline_sync_worker(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            db = LocalDatabase(root / "local.db")
            server_db = InMemoryMongoDatabase()
            svc = TripolyService(server_db, storage_root=root / "vps", secret_key="sec")
            svc.setup_admin("AdminPass99")

            enroll = svc.enroll_employee("Anita Shah", "BIM Architect", "PC-998877665544", "PC2", "10.0.0.5")
            svc.approve_employee(enroll["employee_id"])
            st = svc.check_enrollment_status("PC-998877665544", enroll["claim_secret"])
            token = st["device_token"]

            # Test ScreenshotScheduler
            clock = [0.0]

            def fake_capture(dest: Path) -> Path:
                dest.parent.mkdir(parents=True, exist_ok=True)
                Image.new("RGB", (64, 64), color=(10, 20, 30)).save(dest, format="JPEG")
                return dest

            sched = ScreenshotScheduler(
                db=db,
                app_dir=root,
                employee_id=enroll["employee_id"],
                employee_name="Anita Shah",
                capture_fn=fake_capture,
                mono_fn=lambda: clock[0],
            )
            policy = {"screenshot_interval_minutes": 10, "pause_screenshots_when_idle": True}
            # Before 10 minutes: no capture
            clock[0] = 300.0
            self.assertIsNone(sched.maybe_capture(policy, is_idle=False))
            # At 10 minutes while idle: paused
            clock[0] = 601.0
            self.assertIsNone(sched.maybe_capture(policy, is_idle=True))
            # At 10 minutes while active: captured into screenshot/Anita_Shah/
            shot = sched.maybe_capture(policy, is_idle=False, project="BIM Tower")
            self.assertIsNotNone(shot)
            self.assertTrue(shot["rel_path"].startswith("screenshot/Anita_Shah/"))

            # Also queue a session offline, then run SyncWorker with an in-process fake API adapter
            db.upsert_session(
                {
                    "session_id": "offline-s1",
                    "employee_id": enroll["employee_id"],
                    "employee_name": "Anita Shah",
                    "pc_id": "PC-998877665544",
                    "ip": "10.0.0.5",
                    "work_date": "2026-11-27",
                    "login_at": "2026-11-27T09:00:00",
                    "last_seen_at": "2026-11-27T09:10:00",
                    "logout_at": "2026-11-27T09:10:00",
                    "logout_reason": "shutdown",
                    "active_seconds": 500,
                    "idle_seconds": 100,
                },
                enqueue=True,
            )
            self.assertEqual(db.pending_sync_count(), 2)

            class FakeEmployeeApi:
                def __init__(self) -> None:
                    self.token = token
                    self.emp = svc.authenticate_device(token)

                def set_token(self, t: str) -> None:
                    self.token = t

                def health(self, timeout: float = 4.0):
                    return {"status": "ok"}

                def fetch_policy(self):
                    return svc.get_effective_policy(self.emp)

                def sync_batch(self, payload, timeout=None):
                    return svc.sync_employee_batch(self.emp, payload)

                def upload_screenshot(self, meta, file_path: Path):
                    return svc.save_screenshot(
                        emp=self.emp,
                        screenshot_id=meta["screenshot_id"],
                        work_date=meta["work_date"],
                        project=meta.get("project", ""),
                        source=meta.get("source", "auto"),
                        captured_at=meta.get("captured_at", ""),
                        note=meta.get("note", ""),
                        original_filename=file_path.name,
                        file_bytes=file_path.read_bytes(),
                    )

            profile = {
                "employee_id": enroll["employee_id"],
                "name": "Anita Shah",
                "pc_id": "PC-998877665544",
                "approval_status": "approved",
                "device_token": token,
                "last_ip": "10.0.0.5",
            }
            worker = SyncWorker(db=db, api=FakeEmployeeApi(), app_dir=root, profile=profile)
            self.assertTrue(worker.run_once())
            self.assertEqual(db.pending_sync_count(), 0)
            self.assertEqual(len(svc.list_sessions(employee_id=enroll["employee_id"])), 1)
            self.assertEqual(len(svc.list_screenshots(employee_id=enroll["employee_id"])), 1)

    def test_ui_theme_components(self) -> None:
        import tkinter as tk
        from tripoly_core.ui_theme import (
            Card,
            MetricCard,
            ModernButton,
            SidebarNav,
            StatusPill,
            apply_tripoly_theme,
            apply_window_icon,
            configure_treeview_tags,
            create_scrolled_treeview,
            ensure_brand_assets,
            format_hms,
            load_logo_photo,
        )

        self.assertEqual(format_hms(3661), "01:01:01")
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            assets = ensure_brand_assets(tmp_path)
            self.assertTrue(assets["ico"].is_file())
            self.assertTrue(assets["logo_40"].is_file())
            self.assertTrue(assets["logo_72"].is_file())

            root = tk.Tk()
            root.withdraw()
            try:
                apply_tripoly_theme(root, tmp_path)
                apply_window_icon(root, tmp_path)
                logo40 = load_logo_photo(40, tmp_path)
                pill = StatusPill(root, "Online", tone="success")
                pill.set_status("Idle", tone="warning")
                card = MetricCard(root, "Active", "01:00:00", "1.00 hrs", on_click=lambda: None)
                card.update_card("02:00:00", "2.00 hrs")
                panel = Card(root, title="Panel", subtitle="Sub")
                ModernButton(panel.body, "Save", lambda: None, variant="primary")
                nav = SidebarNav(
                    root,
                    "TRIPOLY",
                    "ADMIN",
                    logo40,
                    [("a", "✓", "Approvals"), ("b", "⚙", "Policy")],
                    on_select=lambda _k: None,
                )
                nav.set_badge("a", 3)
                nav.select("a")
                tree = create_scrolled_treeview(panel.body, [("a", "Col A", 100, "w")])
                configure_treeview_tags(tree)
            finally:
                root.destroy()


if __name__ == "__main__":
    unittest.main()
