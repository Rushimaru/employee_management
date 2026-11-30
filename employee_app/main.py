"""Standalone TRIPOLY Employee Desktop & Transparent System Tray Application."""

from __future__ import annotations

import os
import re
import shutil
import tkinter as tk
import uuid
from datetime import date, datetime
from pathlib import Path
from tkinter import filedialog, messagebox, ttk
from typing import Any

from PIL import Image, ImageTk

from tripoly_core.config import (
    COMPANY_EMAIL,
    COMPANY_PHONE,
    DESIGNATIONS,
    get_app_data_dir,
    get_screenshot_dir,
    load_client_settings,
    load_device_profile,
    sanitize_username,
    save_client_settings,
    save_device_profile,
)
from tripoly_core.device_id import collect_device_identity
from tripoly_core.excel_sync import export_user_excel, normalize_time_ampm, parse_time_ampm
from tripoly_core.idle_tracker import ActivityEngine
from tripoly_core.local_db import LocalDatabase
from tripoly_core.ui_theme import (
    PALETTE,
    Card,
    MetricCard,
    ModernButton,
    SidebarNav,
    StatusPill,
    apply_tripoly_theme,
    apply_window_icon,
    create_scrolled_treeview,
    format_hms,
    load_logo_photo,
)
from tripoly_core.win_hooks import (
    NativeTrayIcon,
    disable_windows_startup,
    enable_windows_startup,
    install_tk_shutdown_hook,
    is_windows_startup_enabled,
)

from .api_client import ApiError, EmployeeApiClient
from .screenshotter import ScreenshotScheduler
from .sync_worker import SyncWorker


class EmployeeApp:
    """Commercial desktop & System Tray client for Employee work tracking and sync."""

    PAGE_META = {
        "workboard": ("Daily Workboard", "Log shift timings, project tasks, and review saved daily entries"),
        "screenshots": ("My Screenshots", "Inspect scheduled captures and manual work uploads"),
        "sessions": ("Attendance & Shutdown Logs", "Review login timestamps, PC shutdown logouts, and active/idle hours"),
    }

    def __init__(self, root: tk.Tk) -> None:
        self.root = root
        self.root.title("TRIPOLY Studio — Employee Workspace")
        self.root.geometry("1220x820")
        self.root.minsize(1000, 680)
        self.app_dir = get_app_data_dir()
        apply_tripoly_theme(self.root, self.app_dir)
        self._logo_40 = load_logo_photo(40, self.app_dir)
        self._logo_72 = load_logo_photo(72, self.app_dir)

        self.db = LocalDatabase(self.app_dir / "tripoly_local.db")
        self.settings = load_client_settings(self.app_dir)
        self.profile = load_device_profile(self.app_dir)
        self.identity = collect_device_identity(self.app_dir)

        self.profile["pc_id"] = self.identity["pc_id"]
        self.profile["hostname"] = self.identity["hostname"]
        self.profile["last_ip"] = self.identity["primary_ip"]
        save_device_profile(self.profile, self.app_dir)

        self.api = EmployeeApiClient(
            self.settings.get("server_url", ""),
            self.profile.get("device_token", ""),
        )
        self.engine: ActivityEngine | None = None
        self.screenshotter: ScreenshotScheduler | None = None
        self.tick_job: str | None = None
        self.sync_online = False
        self.sync_pending = self.db.pending_sync_count()
        self.sync_status_text = "Connecting..."
        self._explicit_exit = False
        self._toast_job: str | None = None
        self._my_shot_thumb: ImageTk.PhotoImage | None = None
        self._shots_cache: list[dict[str, Any]] = []
        self._pages: dict[str, tk.Frame] = {}

        self.tray = NativeTrayIcon(
            tooltip="TRIPOLY Employee Workspace",
            menu_items=[
                ("Open Workboard", lambda: self.root.after(0, self.show_window)),
                ("My Screenshots", lambda: self.root.after(0, self.open_my_screenshots)),
                ("Sync Now", lambda: self.sync_worker.trigger_now()),
                ("Logout & Exit", lambda: self.root.after(0, self.logout_and_exit)),
            ],
            on_double_click=lambda: self.root.after(0, self.show_window),
        )
        self.tray.start()

        self.sync_worker = SyncWorker(
            db=self.db,
            api=self.api,
            app_dir=self.app_dir,
            profile=self.profile,
            on_status=self._on_sync_status,
            on_policy=self._on_policy_update,
            on_approval_change=self._on_approval_change,
            interval_seconds=15.0,
        )
        self.sync_worker.start()

        self.root.protocol("WM_DELETE_WINDOW", self.hide_to_tray)
        install_tk_shutdown_hook(self.root, self._on_windows_shutdown)

        self._render_initial_view()

    def _clear(self) -> None:
        for child in self.root.winfo_children():
            child.destroy()
        self._pages.clear()

    def _show_toast(self, message: str, tone: str = "info") -> None:
        if not hasattr(self, "toast_lbl") or not self.toast_lbl.winfo_exists():
            return
        self.toast_lbl.set_status(message, tone=tone)
        if self._toast_job:
            try:
                self.root.after_cancel(self._toast_job)
            except Exception:
                pass
        self._toast_job = self.root.after(
            4000,
            lambda: self.toast_lbl.set_status("Session active • Closing window keeps tray running", tone="neutral")
            if hasattr(self, "toast_lbl") and self.toast_lbl.winfo_exists()
            else None,
        )

    def show_window(self) -> None:
        self.root.deiconify()
        self.root.state("normal")
        self.root.lift()
        self.root.focus_force()

    def hide_to_tray(self) -> None:
        if self.engine is not None:
            self.root.withdraw()
            self.tray.update_tooltip(
                f"TRIPOLY — {self.profile.get('name')} ({self.engine.current_state}) | Running in tray"
            )
        else:
            self.logout_and_exit()

    def _on_windows_shutdown(self, reason: str) -> None:
        if self.engine and not self.engine.closed:
            self.engine.close_session(reason=reason)
            self.sync_worker.run_once(fast_timeout=1.5)

    def logout_and_exit(self) -> None:
        if self._explicit_exit:
            return
        if self.engine and not self.engine.closed:
            if not messagebox.askyesno(
                "Logout & Exit",
                "End your active session and save your logout timestamp?\n\n"
                "Tip: Close the window with X instead if you want to keep tracking in the System Tray.",
                parent=self.root,
            ):
                return
            self.engine.close_session(reason="manual_logout")
            self.sync_worker.run_once(fast_timeout=2.0)
        self._explicit_exit = True
        self.sync_worker.stop()
        self.tray.stop()
        self.root.destroy()

    def _on_sync_status(self, online: bool, pending: int, msg: str) -> None:
        self.sync_online = online
        self.sync_pending = pending
        self.sync_status_text = msg
        self.root.after(0, self._refresh_status_labels)

    def _on_policy_update(self, policy: dict[str, Any]) -> None:
        if self.engine:
            self.engine.refresh_policy(policy)
        self.root.after(0, self._refresh_status_labels)

    def _on_approval_change(self, updated_profile: dict[str, Any]) -> None:
        self.profile = updated_profile
        self.root.after(0, self._render_initial_view)

    def _refresh_status_labels(self) -> None:
        if hasattr(self, "sync_pill") and self.sync_pill.winfo_exists():
            if self.sync_online and self.sync_pending == 0:
                self.sync_pill.set_status("Online • Synced", tone="success")
            elif self.sync_online:
                self.sync_pill.set_status(f"Online • {self.sync_pending} queued", tone="info")
            else:
                self.sync_pill.set_status(f"Offline • {self.sync_pending} queued", tone="warning")

        if hasattr(self, "pending_pill") and self.pending_pill.winfo_exists():
            st = self.profile.get("approval_status", "pending").upper()
            tone = "warning" if st == "PENDING" else ("success" if st == "APPROVED" else "danger")
            self.pending_pill.set_status(f"{st} • {self.sync_status_text}", tone=tone)

    def _render_initial_view(self) -> None:
        status = self.profile.get("approval_status", "unregistered")
        if status == "approved" and self.profile.get("device_token") and self.profile.get("name"):
            self._enter_workspace()
        elif status in ("pending", "rejected", "disabled") and self.profile.get("name"):
            self._render_waiting_view()
        else:
            self._render_enrollment_view()

    # ---- Split-Screen Brand Panel ----

    def _build_split_shell(self, subtitle: str, bullets: list[str]) -> tk.Frame:
        shell = tk.Frame(self.root, bg=PALETTE["bg"])
        shell.pack(fill="both", expand=True)

        left = tk.Frame(shell, bg=PALETTE["nav_bg"], width=360, padx=34, pady=36)
        left.pack(side="left", fill="y")
        left.pack_propagate(False)

        tk.Label(left, image=self._logo_72, bg=PALETTE["nav_bg"]).pack(anchor="w", pady=(14, 18))
        tk.Label(
            left, text="TRIPOLY STUDIO", bg=PALETTE["nav_bg"], fg="#FFFFFF", font=("Segoe UI", 20, "bold")
        ).pack(anchor="w")
        tk.Label(
            left, text=subtitle, bg=PALETTE["nav_bg"], fg="#60A5FA", font=("Segoe UI", 10, "bold")
        ).pack(anchor="w", pady=(2, 24))

        tk.Frame(left, bg="#1E293B", height=1).pack(fill="x", pady=(0, 20))
        for item in bullets:
            tk.Label(
                left,
                text=f"✓  {item}",
                bg=PALETTE["nav_bg"],
                fg="#CBD5E1",
                font=("Segoe UI", 10),
                wraplength=285,
                justify="left",
            ).pack(anchor="w", pady=6)

        footer = tk.Frame(left, bg=PALETTE["nav_bg"])
        footer.pack(side="bottom", fill="x")
        tk.Label(
            footer,
            text=f"Support: {COMPANY_EMAIL}\nPhone: {COMPANY_PHONE}",
            bg=PALETTE["nav_bg"],
            fg=PALETTE["nav_sub"],
            justify="left",
            font=("Segoe UI", 8),
        ).pack(anchor="w")

        right = tk.Frame(shell, bg=PALETTE["bg"], padx=40, pady=32)
        right.pack(side="left", fill="both", expand=True)
        return right

    # ---- Enrollment & Pending Approval Views ----

    def _render_enrollment_view(self) -> None:
        self._clear()
        right = self._build_split_shell(
            "EMPLOYEE WORKSTATION",
            [
                "Automatic PC ID & IP detection",
                "One-time Admin approval — auto sign-in daily",
                "Visible System Tray presence & shutdown logout",
                "Offline SQLite queue with automatic cloud sync",
            ],
        )

        card = Card(
            right,
            title="Workstation Enrollment",
            subtitle="Register once. After Admin approval, your workstation opens automatically on startup.",
            padding=24,
        )
        card.pack(expand=True, fill="x", padx=20)
        body = card.body

        self.enroll_url = tk.StringVar(value=self.settings.get("server_url", ""))
        self.enroll_name = tk.StringVar(value=self.profile.get("name", ""))
        self.enroll_role = tk.StringVar(value=self.profile.get("role", DESIGNATIONS[0]))

        form = tk.Frame(body, bg=PALETTE["card"])
        form.pack(fill="x", pady=(4, 12))
        form.columnconfigure(1, weight=1)

        def row_input(r: int, label: str, widget_fn) -> None:
            tk.Label(
                form, text=label, bg=PALETTE["card"], fg=PALETTE["text_secondary"], font=("Segoe UI", 9, "bold")
            ).grid(row=r, column=0, sticky="w", padx=(0, 18), pady=7)
            widget_fn(form).grid(row=r, column=1, sticky="ew", pady=7)

        row_input(0, "VPS Server URL (HTTPS)", lambda p: ttk.Entry(p, textvariable=self.enroll_url))
        row_input(1, "Employee Full Name", lambda p: ttk.Entry(p, textvariable=self.enroll_name))
        row_input(
            2,
            "Designation / Role",
            lambda p: ttk.Combobox(p, textvariable=self.enroll_role, values=DESIGNATIONS),
        )

        # Hardware Identity Summary Strip
        hw = tk.Frame(
            body,
            bg=PALETTE["card_alt"],
            highlightbackground=PALETTE["border"],
            highlightthickness=1,
            padx=14,
            pady=10,
        )
        hw.pack(fill="x", pady=(4, 12))
        tk.Label(
            hw, text="AUTO-DETECTED WORKSTATION IDENTITY", bg=PALETTE["card_alt"], fg=PALETTE["muted"], font=("Segoe UI", 8, "bold")
        ).pack(anchor="w")
        tk.Label(
            hw,
            text=(
                f"PC ID: {self.identity['pc_id']}    •    Hostname: {self.identity['hostname']}    •    "
                f"IPv4: {', '.join(self.identity['ipv4_list']) or 'Unavailable'}"
            ),
            bg=PALETTE["card_alt"],
            fg=PALETTE["text"],
            font=("Segoe UI", 9, "bold"),
        ).pack(anchor="w", pady=(4, 0))

        # Transparent Notice
        notice = tk.Frame(
            body,
            bg="#EFF6FF",
            highlightbackground="#BFDBFE",
            highlightthickness=1,
            padx=14,
            pady=10,
        )
        notice.pack(fill="x", pady=(0, 16))
        tk.Label(
            notice,
            text="Transparent Monitoring & Privacy Notice",
            bg="#EFF6FF",
            fg="#1E40AF",
            font=("Segoe UI", 9, "bold"),
        ).pack(anchor="w")
        tk.Label(
            notice,
            text=(
                "Runs visibly in your System Tray during active work sessions. Records login time, "
                "PC shutdown/logout time, active vs. idle durations, daily entries, and scheduled screenshots "
                "according to Admin policy."
            ),
            bg="#EFF6FF",
            fg="#1E3A8A",
            wraplength=620,
            justify="left",
            font=("Segoe UI", 9),
        ).pack(anchor="w", pady=(3, 0))

        actions = tk.Frame(body, bg=PALETTE["card"])
        actions.pack(fill="x")
        ModernButton(
            actions,
            "Submit Access Request →",
            command=self._submit_enrollment,
            variant="primary",
            padx=18,
            pady=9,
        ).pack(side="right")

    def _submit_enrollment(self) -> None:
        url = self.enroll_url.get().strip().rstrip("/")
        name = self.enroll_name.get().strip()
        role = self.enroll_role.get().strip()
        if not url.startswith(("http://", "https://")):
            messagebox.showerror("Server URL", "Enter a valid http:// or https:// VPS server URL.")
            return
        if not name:
            messagebox.showerror("Required", "Please enter your full name.")
            return

        self.settings["server_url"] = url
        save_client_settings(self.settings, self.app_dir)
        self.api.set_base_url(url)

        self.profile["name"] = name
        self.profile["role"] = role
        self.profile["pc_id"] = self.identity["pc_id"]
        self.profile["hostname"] = self.identity["hostname"]
        self.profile["last_ip"] = self.identity["primary_ip"]
        self.profile["approval_status"] = "pending"

        try:
            resp = self.api.enroll(
                name=name,
                role=role,
                pc_id=self.identity["pc_id"],
                hostname=self.identity["hostname"],
                ip=self.identity["primary_ip"],
            )
            self.profile["employee_id"] = resp.get("employee_id", "")
            self.profile["approval_status"] = resp.get("approval_status", "pending")
            if resp.get("claim_secret"):
                self.profile["claim_secret"] = resp["claim_secret"]
            save_device_profile(self.profile, self.app_dir)
        except ApiError as ex:
            if ex.status_code == 409:
                messagebox.showerror("Name / PC Conflict", str(ex))
                return
            self.db.enqueue_sync(
                "registration",
                self.identity["pc_id"],
                {
                    "name": name,
                    "role": role,
                    "pc_id": self.identity["pc_id"],
                    "hostname": self.identity["hostname"],
                    "ip": self.identity["primary_ip"],
                },
            )
            save_device_profile(self.profile, self.app_dir)
            messagebox.showinfo(
                "Queued Offline",
                "VPS server is currently unreachable. Your request is queued and will submit automatically once online.",
            )

        self.sync_worker.trigger_now()
        self._render_waiting_view()

    def _render_waiting_view(self) -> None:
        self._clear()
        right = self._build_split_shell(
            "AWAITING ADMIN APPROVAL",
            [
                "Your PC ID has been registered",
                "Admin approval unlocks your workspace automatically",
                "No daily re-entry required once approved",
            ],
        )

        card = Card(right, padding=28)
        card.pack(expand=True, fill="x", padx=40)
        body = card.body

        tk.Label(
            body, text=self.profile.get("name", ""), bg=PALETTE["card"], fg=PALETTE["text"], font=("Segoe UI", 18, "bold")
        ).pack(anchor="w")
        tk.Label(
            body,
            text=f"PC ID: {self.profile.get('pc_id')}  •  IP: {self.identity['primary_ip']}  •  Server: {self.settings.get('server_url')}",
            bg=PALETTE["card"],
            fg=PALETTE["muted"],
            font=("Segoe UI", 9),
        ).pack(anchor="w", pady=(4, 16))

        st = self.profile.get("approval_status", "pending").upper()
        tone = "warning" if st == "PENDING" else "danger"
        self.pending_pill = StatusPill(body, f"{st} • {self.sync_status_text}", tone=tone)
        self.pending_pill.pack(anchor="w", pady=(0, 14))

        tk.Label(
            body,
            text="Please ask your Administrator to approve this PC ID in the TRIPOLY Admin Console.\nThis window checks automatically every 15 seconds.",
            bg=PALETTE["card"],
            fg=PALETTE["text_secondary"],
            justify="left",
            font=("Segoe UI", 10),
        ).pack(anchor="w", pady=(0, 20))

        btns = tk.Frame(body, bg=PALETTE["card"])
        btns.pack(fill="x")
        ModernButton(btns, "Check Approval Now", self.sync_worker.trigger_now, variant="primary").pack(
            side="left", padx=(0, 10)
        )
        ModernButton(btns, "Edit Name / Server URL", self._reset_to_enrollment, variant="secondary").pack(side="left")

    def _reset_to_enrollment(self) -> None:
        self.profile["approval_status"] = "unregistered"
        save_device_profile(self.profile, self.app_dir)
        self._render_enrollment_view()

    # ---- Active Approved Workspace (Sidebar + Header + Pages) ----

    def _enter_workspace(self) -> None:
        if self.engine is None:
            self.engine = ActivityEngine(
                db=self.db,
                employee_id=self.profile["employee_id"],
                employee_name=self.profile["name"],
                pc_id=self.profile["pc_id"],
                ip=self.identity["primary_ip"],
            )
        if self.screenshotter is None:
            self.screenshotter = ScreenshotScheduler(
                db=self.db,
                app_dir=self.app_dir,
                employee_id=self.profile["employee_id"],
                employee_name=self.profile["name"],
            )

        self._clear()

        shell = tk.Frame(self.root, bg=PALETTE["bg"])
        shell.pack(fill="both", expand=True)

        self.sidebar = SidebarNav(
            shell,
            brand_title="TRIPOLY",
            brand_sub="EMPLOYEE WORKSPACE",
            logo_photo=self._logo_40,
            items=[
                ("workboard", "◫", "Daily Workboard"),
                ("screenshots", "◩", "My Screenshots"),
                ("sessions", "◷", "Attendance Logs"),
            ],
            on_select=self._switch_page,
        )
        self.sidebar.pack(side="left", fill="y")

        # Sidebar footer profile + controls
        ft = self.sidebar.footer
        tk.Label(
            ft, text=self.profile["name"], bg=PALETTE["nav_surface"], fg="#FFFFFF", font=("Segoe UI", 10, "bold")
        ).pack(anchor="w")
        tk.Label(
            ft,
            text=f"{self.profile.get('role') or 'Employee'}\n{self.profile['pc_id']} • {self.identity['primary_ip']}",
            bg=PALETTE["nav_surface"],
            fg=PALETTE["nav_sub"],
            justify="left",
            font=("Segoe UI", 8),
        ).pack(anchor="w", pady=(2, 10))
        ModernButton(ft, "Startup Settings", self._toggle_startup_dialog, variant="nav", pady=5).pack(
            fill="x", pady=(0, 6)
        )
        ModernButton(ft, "Minimize to Tray", self.hide_to_tray, variant="nav", pady=5).pack(fill="x", pady=(0, 6))
        ModernButton(ft, "Logout & Exit", self.logout_and_exit, variant="danger", pady=5).pack(fill="x")

        # Right main panel
        main = tk.Frame(shell, bg=PALETTE["bg"])
        main.pack(side="left", fill="both", expand=True)

        # Crisp Top Bar
        topbar = tk.Frame(main, bg=PALETTE["card"], highlightbackground=PALETTE["border"], highlightthickness=1, padx=22, pady=12)
        topbar.pack(fill="x")
        title_col = tk.Frame(topbar, bg=PALETTE["card"])
        title_col.pack(side="left")
        self.page_title_lbl = tk.Label(
            title_col, text="Daily Workboard", bg=PALETTE["card"], fg=PALETTE["text"], font=("Segoe UI", 15, "bold")
        )
        self.page_title_lbl.pack(anchor="w")
        self.page_sub_lbl = tk.Label(
            title_col, text="", bg=PALETTE["card"], fg=PALETTE["muted"], font=("Segoe UI", 9)
        )
        self.page_sub_lbl.pack(anchor="w")

        right_bar = tk.Frame(topbar, bg=PALETTE["card"])
        right_bar.pack(side="right")
        self.toast_lbl = StatusPill(right_bar, "Session active • Closing window keeps tray running", tone="neutral")
        self.toast_lbl.pack(side="left", padx=(0, 8))
        self.sync_pill = StatusPill(right_bar, "Connecting...", tone="info")
        self.sync_pill.pack(side="left", padx=(0, 10))
        ModernButton(right_bar, "Sync Now", self._manual_sync, variant="secondary", pady=6).pack(side="left")

        # KPI Row
        kpi_row = tk.Frame(main, bg=PALETTE["bg"], padx=20, pady=12)
        kpi_row.pack(fill="x")
        for col in range(4):
            kpi_row.columnconfigure(col, weight=1, uniform="emp_kpi")

        self.card_state = MetricCard(
            kpi_row, "Session Status", "Active", "Idle threshold: 60s", accent=PALETTE["success_accent"]
        )
        self.card_active = MetricCard(
            kpi_row, "Active Time Today", "00:00:00", "0.00 hrs recorded", accent=PALETTE["primary"]
        )
        self.card_idle = MetricCard(
            kpi_row, "Idle Time Today", "00:00:00", "0.00 hrs idle", accent=PALETTE["warning_accent"]
        )
        self.card_shots = MetricCard(
            kpi_row,
            "Auto-Screenshots",
            "Every 10m",
            "Last: Not captured yet",
            accent=PALETTE["info_accent"],
            on_click=lambda: self.sidebar.select("screenshots"),
        )
        for col, card in enumerate((self.card_state, self.card_active, self.card_idle, self.card_shots)):
            card.grid(row=0, column=col, sticky="nsew", padx=(0 if col == 0 else 6, 0 if col == 3 else 6))

        # Stacked Pages Container
        self.page_host = tk.Frame(main, bg=PALETTE["bg"], padx=20)
        self.page_host.pack(fill="both", expand=True, pady=(0, 16))
        self.page_host.rowconfigure(0, weight=1)
        self.page_host.columnconfigure(0, weight=1)

        for key in ("workboard", "screenshots", "sessions"):
            p = tk.Frame(self.page_host, bg=PALETTE["bg"])
            p.grid(row=0, column=0, sticky="nsew")
            self._pages[key] = p

        self._build_workboard_page(self._pages["workboard"])
        self._build_screenshots_page(self._pages["screenshots"])
        self._build_sessions_page(self._pages["sessions"])

        self.sidebar.select("workboard", trigger_callback=True)
        self._refresh_status_labels()
        self._refresh_records_table()
        self._refresh_screenshots_tab()
        self._refresh_sessions_tab()

        if self.tick_job is None:
            self._schedule_tick()

    def _switch_page(self, key: str) -> None:
        title, sub = self.PAGE_META.get(key, ("Workspace", ""))
        self.page_title_lbl.configure(text=title)
        self.page_sub_lbl.configure(text=sub)
        if key in self._pages:
            self._pages[key].tkraise()
        if key == "screenshots":
            self._refresh_screenshots_tab()
        elif key == "sessions":
            self._refresh_sessions_tab()

    def _manual_sync(self) -> None:
        self.sync_worker.trigger_now()
        self._show_toast("Syncing with VPS...", tone="info")

    def _build_workboard_page(self, page: tk.Frame) -> None:
        top_split = tk.Frame(page, bg=PALETTE["bg"])
        top_split.pack(fill="x", pady=(0, 12))
        top_split.columnconfigure(0, weight=1)
        top_split.columnconfigure(1, weight=1)

        left_card = Card(top_split, title="Shift & Project Entry", padding=16)
        left_card.grid(row=0, column=0, sticky="nsew", padx=(0, 8))
        right_card = Card(top_split, title="Task Progress & Remarks", padding=16)
        right_card.grid(row=0, column=1, sticky="nsew", padx=(8, 0))

        self.v: dict[str, tk.StringVar] = {
            "date": tk.StringVar(value=date.today().isoformat()),
            "project": tk.StringVar(),
            "office_in": tk.StringVar(),
            "desktop_in": tk.StringVar(),
            "system_out": tk.StringVar(),
            "break_hours": tk.StringVar(value="0.5"),
            "status": tk.StringVar(value="In Progress"),
            "quality": tk.StringVar(),
            "productivity": tk.StringVar(),
        }
        self.time_ampm: dict[str, tk.StringVar] = {}

        lf = tk.Frame(left_card.body, bg=PALETTE["card"])
        lf.pack(fill="x")
        lf.columnconfigure(1, weight=1)

        tk.Label(lf, text="Work Date", bg=PALETTE["card"], font=("Segoe UI", 9, "bold")).grid(
            row=0, column=0, sticky="w", padx=(0, 12), pady=5
        )
        drow = tk.Frame(lf, bg=PALETTE["card"])
        drow.grid(row=0, column=1, sticky="ew", pady=5)
        ttk.Entry(drow, textvariable=self.v["date"], width=15).pack(side="left")
        ModernButton(drow, "Load Date", self.load_work_record, variant="secondary", padx=10, pady=5).pack(
            side="left", padx=(8, 0)
        )

        tk.Label(lf, text="Project / Client", bg=PALETTE["card"], font=("Segoe UI", 9, "bold")).grid(
            row=1, column=0, sticky="w", padx=(0, 12), pady=5
        )
        ttk.Entry(lf, textvariable=self.v["project"]).grid(row=1, column=1, sticky="ew", pady=5)

        for idx, (lbl, key) in enumerate(
            [("Office In", "office_in"), ("Desktop Start", "desktop_in"), ("System Exit", "system_out")],
            start=2,
        ):
            tk.Label(lf, text=lbl, bg=PALETTE["card"], font=("Segoe UI", 9, "bold")).grid(
                row=idx, column=0, sticky="w", padx=(0, 12), pady=5
            )
            trow = tk.Frame(lf, bg=PALETTE["card"])
            trow.grid(row=idx, column=1, sticky="ew", pady=5)
            ttk.Entry(trow, textvariable=self.v[key], width=10).pack(side="left")
            ap = tk.StringVar(value="AM")
            self.time_ampm[key] = ap
            ttk.Combobox(trow, textvariable=ap, values=["AM", "PM"], state="readonly", width=5).pack(
                side="left", padx=6
            )
            ModernButton(
                trow, "Fill Now", lambda k=key: self._fill_now_time(k), variant="ghost", padx=9, pady=4, font_size=8
            ).pack(side="left")

        tk.Label(lf, text="Lunch (Included)", bg=PALETTE["card"], font=("Segoe UI", 9, "bold")).grid(
            row=5, column=0, sticky="w", padx=(0, 12), pady=5
        )
        ttk.Entry(lf, textvariable=self.v["break_hours"], width=10, state="readonly").grid(
            row=5, column=1, sticky="w", pady=5
        )

        rf = right_card.body
        meta = tk.Frame(rf, bg=PALETTE["card"])
        meta.pack(fill="x", pady=(0, 8))
        tk.Label(meta, text="Status", bg=PALETTE["card"], font=("Segoe UI", 9, "bold")).pack(side="left")
        ttk.Combobox(
            meta,
            textvariable=self.v["status"],
            values=["Not Started", "In Progress", "Completed", "On Hold", "Blocked"],
            state="readonly",
            width=14,
        ).pack(side="left", padx=(6, 12))
        tk.Label(meta, text="Quality (1-5)", bg=PALETTE["card"], font=("Segoe UI", 9, "bold")).pack(side="left")
        ttk.Entry(meta, textvariable=self.v["quality"], width=5).pack(side="left", padx=(5, 10))
        tk.Label(meta, text="Prod (1-5)", bg=PALETTE["card"], font=("Segoe UI", 9, "bold")).pack(side="left")
        ttk.Entry(meta, textvariable=self.v["productivity"], width=5).pack(side="left", padx=5)

        tk.Label(rf, text="Daily Task / Progress", bg=PALETTE["card"], font=("Segoe UI", 9, "bold")).pack(anchor="w")
        self.task_text = tk.Text(
            rf, height=3, font=("Segoe UI", 10), relief="flat", highlightbackground=PALETTE["border"], highlightthickness=1
        )
        self.task_text.pack(fill="x", pady=(3, 8))

        tk.Label(rf, text="Remarks / Follow-up", bg=PALETTE["card"], font=("Segoe UI", 9, "bold")).pack(anchor="w")
        self.remarks_text = tk.Text(
            rf, height=2, font=("Segoe UI", 10), relief="flat", highlightbackground=PALETTE["border"], highlightthickness=1
        )
        self.remarks_text.pack(fill="x", pady=(3, 10))

        btn_bar = tk.Frame(rf, bg=PALETTE["card"])
        btn_bar.pack(fill="x")
        ModernButton(btn_bar, "Save Daily Entry", self.save_work_record, variant="primary").pack(side="right")
        ModernButton(btn_bar, "Upload Screenshot", self.upload_manual_screenshot, variant="secondary").pack(
            side="right", padx=(0, 8)
        )
        ModernButton(btn_bar, "Clear", self._clear_work_form, variant="ghost").pack(side="left")

        # Saved Entries Card
        tbl_card = Card(
            page,
            title="Saved Daily Entries",
            subtitle="Double-click any row to load it into the editor above",
            padding=14,
        )
        tbl_card.pack(fill="both", expand=True)

        search_bar = tk.Frame(tbl_card.body, bg=PALETTE["card"])
        search_bar.pack(fill="x", pady=(0, 8))
        tk.Label(search_bar, text="Filter:", bg=PALETTE["card"], font=("Segoe UI", 9, "bold")).pack(side="left")
        self.work_search = tk.StringVar()
        self.work_search.trace_add("write", lambda *_: self._refresh_records_table())
        ttk.Entry(search_bar, textvariable=self.work_search, width=30).pack(side="left", padx=8)
        ModernButton(search_bar, "Export My Excel", self.export_my_excel, variant="success").pack(side="right")

        self.tree = create_scrolled_treeview(
            tbl_card.body,
            columns=[
                ("date", "Date", 100, "center"),
                ("project", "Project / Client", 210, "w"),
                ("office_in", "Office In", 90, "center"),
                ("desktop_in", "Desktop Start", 105, "center"),
                ("system_out", "System Exit", 100, "center"),
                ("hours", "Work Hrs", 85, "center"),
                ("status", "Status", 120, "center"),
                ("updated_by", "Updated By", 95, "center"),
            ],
            height=8,
        )
        self.tree.bind("<Double-1>", self._on_record_double_click)

    def _build_screenshots_page(self, page: tk.Frame) -> None:
        bar = tk.Frame(page, bg=PALETTE["bg"])
        bar.pack(fill="x", pady=(0, 10))
        tk.Label(
            bar,
            text=f"Local & VPS Folder: screenshot/{sanitize_username(self.profile.get('name', ''))}/",
            bg=PALETTE["bg"],
            fg=PALETTE["muted"],
            font=("Segoe UI", 9),
        ).pack(side="left")
        ModernButton(bar, "Upload Screenshot", self.upload_manual_screenshot, variant="primary").pack(
            side="right", padx=(6, 0)
        )
        ModernButton(bar, "Open Full Image", self._open_selected_shot_file, variant="secondary").pack(
            side="right", padx=(6, 0)
        )
        ModernButton(bar, "Refresh", self._refresh_screenshots_tab, variant="ghost").pack(side="right")

        split = tk.Frame(page, bg=PALETTE["bg"])
        split.pack(fill="both", expand=True)
        split.columnconfigure(0, weight=3)
        split.columnconfigure(1, weight=2)
        split.rowconfigure(0, weight=1)

        left_card = Card(split, title="Captured & Uploaded Screenshots", padding=12)
        left_card.grid(row=0, column=0, sticky="nsew", padx=(0, 8))
        right_card = Card(split, title="Preview", padding=14)
        right_card.grid(row=0, column=1, sticky="nsew", padx=(8, 0))

        self.my_shots_tree = create_scrolled_treeview(
            left_card.body,
            columns=[
                ("captured_at", "Captured At", 165, "center"),
                ("source", "Source", 85, "center"),
                ("project", "Project", 170, "w"),
                ("uploaded", "Sync Status", 95, "center"),
            ],
            height=14,
        )
        self.my_shots_tree.bind("<<TreeviewSelect>>", self._on_my_shot_select)

        self.my_shot_preview = tk.Label(
            right_card.body,
            text="Select a screenshot on the left to inspect",
            bg=PALETTE["card_alt"],
            fg=PALETTE["muted"],
            compound="top",
            pady=16,
        )
        self.my_shot_preview.pack(fill="both", expand=True)

    def _build_sessions_page(self, page: tk.Frame) -> None:
        bar = tk.Frame(page, bg=PALETTE["bg"])
        bar.pack(fill="x", pady=(0, 10))
        tk.Label(
            bar,
            text="Window close minimizes to System Tray. PC shutdown/restart records Logout Time automatically.",
            bg=PALETTE["bg"],
            fg=PALETTE["muted"],
            font=("Segoe UI", 9),
        ).pack(side="left")
        ModernButton(bar, "Export My Excel", self.export_my_excel, variant="success").pack(side="right", padx=(6, 0))
        ModernButton(bar, "Refresh Logs", self._refresh_sessions_tab, variant="secondary").pack(side="right")

        card = Card(page, title="Session, Login & Shutdown History", padding=12)
        card.pack(fill="both", expand=True)
        self.sess_tree = create_scrolled_treeview(
            card.body,
            columns=[
                ("date", "Date", 100, "center"),
                ("login", "Login At", 165, "center"),
                ("logout", "Logout / Shutdown At", 165, "center"),
                ("reason", "Logout Reason", 150, "center"),
                ("active", "Active (min)", 95, "center"),
                ("idle", "Idle (min)", 90, "center"),
                ("sync", "Sync", 85, "center"),
            ],
            height=15,
        )

    def _fill_now_time(self, key: str) -> None:
        now = datetime.now()
        self.v[key].set(now.strftime("%I:%M"))
        self.time_ampm[key].set(now.strftime("%p"))
        self._show_toast(f"Filled {key.replace('_', ' ').title()} with {now.strftime('%I:%M %p')}", tone="info")

    def _clear_work_form(self) -> None:
        for k in ("project", "office_in", "desktop_in", "system_out", "quality", "productivity"):
            self.v[k].set("")
        self.v["date"].set(date.today().isoformat())
        self.v["status"].set("In Progress")
        self.task_text.delete("1.0", "end")
        self.remarks_text.delete("1.0", "end")

    def _on_record_double_click(self, _=None) -> None:
        sel = self.tree.selection()
        if not sel:
            return
        day = self.tree.item(sel[0], "values")[0]
        self.v["date"].set(day)
        self.load_work_record()

    def _schedule_tick(self) -> None:
        if self.engine and not self.engine.closed:
            snap = self.engine.tick()
            policy = snap["policy"]
            is_idle = snap["state"] == "Idle"
            project = self.v["project"].get().strip() if hasattr(self, "v") and "project" in self.v else ""
            if self.screenshotter:
                try:
                    captured = self.screenshotter.maybe_capture(policy, is_idle=is_idle, project=project)
                    if captured is not None:
                        self._refresh_screenshots_tab()
                except Exception:
                    pass

            act_sec = snap["daily_active_seconds"]
            idle_sec = snap["daily_idle_seconds"]
            if hasattr(self, "card_state") and self.card_state.winfo_exists():
                state_accent = (
                    PALETTE["success_accent"]
                    if snap["state"] == "Active"
                    else (PALETTE["warning_accent"] if snap["state"] == "Idle" else PALETTE["muted"])
                )
                self.card_state.update_card(
                    snap["state"],
                    f"Idle threshold: {policy['idle_threshold_seconds']}s • Cutoff {policy['shift_cutoff_time']}",
                    accent=state_accent,
                )
                self.card_active.update_card(format_hms(act_sec), f"{act_sec / 3600.0:.2f} hrs recorded")
                self.card_idle.update_card(format_hms(idle_sec), f"{idle_sec / 3600.0:.2f} hrs idle")
                int_min = int(policy.get("screenshot_interval_minutes", 0))
                last_cap = self.screenshotter.last_capture_label if self.screenshotter else "-"
                self.card_shots.update_card(
                    f"Every {int_min}m" if int_min > 0 else "Disabled",
                    f"Last: {last_cap}",
                )

            self.tray.update_tooltip(
                f"TRIPOLY — {self.profile.get('name')} | {snap['state']} | "
                f"Active {act_sec / 3600.0:.2f}h / Idle {idle_sec / 3600.0:.2f}h"
            )
        self.tick_job = self.root.after(1000, self._schedule_tick)

    def _get_ampm_time(self, key: str) -> str:
        raw = self.v[key].get().strip()
        if not raw:
            return ""
        return normalize_time_ampm(f"{raw} {self.time_ampm[key].get()}")

    def _set_ampm_time(self, key: str, value: str) -> None:
        text = (value or "").strip()
        if not text:
            self.v[key].set("")
            return
        try:
            parts = normalize_time_ampm(text).split()
            self.v[key].set(parts[0])
            self.time_ampm[key].set(parts[1])
        except Exception:
            self.v[key].set(text)

    def _calc_hours(self, work_date: str) -> float | None:
        if self.engine and work_date == self.engine.work_date:
            return round(self.engine.daily_active_seconds / 3600.0, 2)
        act_sec, _ = self.db.get_activity_daily(self.profile["employee_id"], work_date)
        if act_sec > 0:
            return round(act_sec / 3600.0, 2)
        try:
            a = parse_time_ampm(self._get_ampm_time("desktop_in"))
            b = parse_time_ampm(self._get_ampm_time("system_out"))
            h = (b - a).total_seconds() / 3600.0
            if h < 0:
                h += 24.0
            return round(min(9.0, max(0.0, h)), 2)
        except Exception:
            return None

    def save_work_record(self) -> None:
        day = self.v["date"].get().strip()
        try:
            datetime.strptime(day, "%Y-%m-%d")
        except ValueError:
            messagebox.showerror("Date", "Enter date as YYYY-MM-DD.")
            return
        try:
            office_in = self._get_ampm_time("office_in")
            desktop_in = self._get_ampm_time("desktop_in")
            system_out = self._get_ampm_time("system_out")
        except ValueError as ex:
            messagebox.showerror("Time Format", str(ex))
            return

        existing = self.db.get_work_record(self.profile["employee_id"], day)
        record = {
            "record_id": (existing or {}).get("record_id") or str(uuid.uuid4()),
            "employee_id": self.profile["employee_id"],
            "employee_name": self.profile["name"],
            "work_date": day,
            "project": self.v["project"].get().strip(),
            "office_in": office_in,
            "desktop_in": desktop_in,
            "system_out": system_out,
            "break_hours": 0.5,
            "work_hours": self._calc_hours(day),
            "status": self.v["status"].get(),
            "quality": self.v["quality"].get().strip(),
            "productivity": self.v["productivity"].get().strip(),
            "task": self.task_text.get("1.0", "end").strip(),
            "remarks": self.remarks_text.get("1.0", "end").strip(),
            "updated_by": "employee",
        }
        self.db.upsert_work_record(record, enqueue=True)
        self.sync_worker.trigger_now()
        self._refresh_records_table()
        self._show_toast(f"Saved entry for {day} and queued for sync", tone="success")

    def load_work_record(self) -> None:
        day = self.v["date"].get().strip()
        rec = self.db.get_work_record(self.profile["employee_id"], day)
        if not rec:
            self._show_toast(f"No saved record found for {day}", tone="warning")
            return
        self.v["project"].set(rec.get("project") or "")
        self._set_ampm_time("office_in", rec.get("office_in") or "")
        self._set_ampm_time("desktop_in", rec.get("desktop_in") or "")
        self._set_ampm_time("system_out", rec.get("system_out") or "")
        self.v["status"].set(rec.get("status") or "In Progress")
        self.v["quality"].set(rec.get("quality") or "")
        self.v["productivity"].set(rec.get("productivity") or "")
        self.task_text.delete("1.0", "end")
        self.task_text.insert("1.0", rec.get("task") or "")
        self.remarks_text.delete("1.0", "end")
        self.remarks_text.insert("1.0", rec.get("remarks") or "")
        self._show_toast(f"Loaded entry for {day}", tone="info")

    def _refresh_records_table(self) -> None:
        if not hasattr(self, "tree") or not self.tree.winfo_exists():
            return
        self.tree.delete(*self.tree.get_children())
        q = self.work_search.get().strip().lower() if hasattr(self, "work_search") else ""
        idx = 0
        for r in self.db.list_work_records(self.profile["employee_id"]):
            hay = f"{r.get('work_date','')} {r.get('project','')} {r.get('status','')} {r.get('task','')}".lower()
            if q and q not in hay:
                continue
            tag = "even" if idx % 2 else "odd"
            idx += 1
            self.tree.insert(
                "",
                "end",
                tags=(tag,),
                values=(
                    r.get("work_date"),
                    r.get("project") or "-",
                    r.get("office_in") or "-",
                    r.get("desktop_in") or "-",
                    r.get("system_out") or "-",
                    r.get("work_hours") if r.get("work_hours") is not None else "-",
                    r.get("status") or "-",
                    r.get("updated_by") or "employee",
                ),
            )

    def upload_manual_screenshot(self) -> None:
        day = self.v["date"].get().strip()
        try:
            datetime.strptime(day, "%Y-%m-%d")
        except ValueError:
            messagebox.showerror("Date", "Enter valid YYYY-MM-DD date first.")
            return
        files = filedialog.askopenfilenames(
            parent=self.root,
            title="Select work screenshot(s)",
            filetypes=[("Images", "*.png *.jpg *.jpeg *.webp *.bmp")],
        )
        if not files:
            return
        folder = get_screenshot_dir(self.profile["name"], root_dir=self.app_dir)
        safe_user = sanitize_username(self.profile["name"])
        project = self.v["project"].get().strip()
        saved = 0
        for src in files:
            src_path = Path(src)
            if src_path.suffix.lower() not in (".png", ".jpg", ".jpeg", ".webp", ".bmp"):
                continue
            stamp = datetime.now().strftime("%Y-%m-%d_%H-%M-%S_%f")
            clean_name = re.sub(r"[^A-Za-z0-9._-]+", "_", src_path.name)
            dest = folder / f"{stamp}_{clean_name}"
            shutil.copy2(src_path, dest)
            self.db.insert_screenshot(
                {
                    "screenshot_id": str(uuid.uuid4()),
                    "employee_id": self.profile["employee_id"],
                    "employee_name": self.profile["name"],
                    "work_date": day,
                    "project": project,
                    "source": "manual",
                    "local_path": str(dest),
                    "rel_path": f"screenshot/{safe_user}/{dest.name}",
                    "captured_at": datetime.now().isoformat(timespec="seconds"),
                    "note": "Manual upload",
                    "uploaded": 0,
                },
                enqueue=True,
            )
            saved += 1
        self.sync_worker.trigger_now()
        self._refresh_screenshots_tab()
        self._show_toast(f"Saved {saved} screenshot(s) to screenshot/{safe_user}/", tone="success")

    def open_my_screenshots(self) -> None:
        self.show_window()
        if hasattr(self, "sidebar"):
            self.sidebar.select("screenshots")

    def _refresh_screenshots_tab(self) -> None:
        if not hasattr(self, "my_shots_tree") or not self.my_shots_tree.winfo_exists():
            return
        self.my_shots_tree.delete(*self.my_shots_tree.get_children())
        self._shots_cache = self.db.list_screenshots(self.profile["employee_id"])
        for idx, sh in enumerate(self._shots_cache):
            tag = "even" if idx % 2 else "odd"
            self.my_shots_tree.insert(
                "",
                "end",
                iid=sh["screenshot_id"],
                tags=(tag,),
                values=(
                    sh["captured_at"],
                    sh["source"],
                    sh.get("project") or "-",
                    "Synced" if sh.get("uploaded") else "Queued",
                ),
            )

    def _on_my_shot_select(self, _=None) -> None:
        sel = self.my_shots_tree.selection()
        if not sel:
            return
        shot = next((x for x in self._shots_cache if x["screenshot_id"] == sel[0]), None)
        if not shot or not os.path.isfile(shot["local_path"]):
            self.my_shot_preview.configure(image="", text="Local image file missing.")
            return
        im = Image.open(shot["local_path"])
        im.thumbnail((420, 300))
        tk_img = ImageTk.PhotoImage(im)
        self.my_shot_preview.configure(image=tk_img, text=shot["rel_path"])
        self._my_shot_thumb = tk_img

    def _open_selected_shot_file(self) -> None:
        sel = self.my_shots_tree.selection()
        if not sel:
            return
        shot = next((x for x in self._shots_cache if x["screenshot_id"] == sel[0]), None)
        if shot and os.path.isfile(shot["local_path"]):
            os.startfile(shot["local_path"])

    def _refresh_sessions_tab(self) -> None:
        if not hasattr(self, "sess_tree") or not self.sess_tree.winfo_exists():
            return
        self.sess_tree.delete(*self.sess_tree.get_children())
        for idx, s in enumerate(self.db.list_sessions(self.profile["employee_id"], limit=60)):
            tag = "even" if idx % 2 else "odd"
            self.sess_tree.insert(
                "",
                "end",
                tags=(tag,),
                values=(
                    s["work_date"],
                    s["login_at"],
                    s.get("logout_at") or "Active",
                    s.get("logout_reason") or "-",
                    round(float(s.get("active_seconds", 0.0)) / 60.0, 1),
                    round(float(s.get("idle_seconds", 0.0)) / 60.0, 1),
                    s.get("sync_status", "pending"),
                ),
            )

    def export_my_excel(self) -> None:
        emp_id = self.profile["employee_id"]
        name = self.profile["name"]
        target = export_user_excel(
            username=name,
            sessions=self.db.list_sessions(emp_id, limit=500),
            work_records=self.db.list_work_records(emp_id),
            screenshots=self.db.list_screenshots(emp_id),
            excel_dir=Path(self.settings.get("excel_output_dir") or (self.app_dir / "excel")),
        )
        self._show_toast(f"Exported {target.name}", tone="success")
        if messagebox.askyesno("Excel Exported", f"Workbook updated:\n{target}\n\nOpen it now?", parent=self.root):
            try:
                os.startfile(str(target))
            except Exception:
                pass

    def _toggle_startup_dialog(self) -> None:
        enabled = is_windows_startup_enabled()
        if enabled:
            if messagebox.askyesno(
                "Windows Startup",
                "TRIPOLY Employee starts automatically in the System Tray when Windows boots.\n\nDisable auto-start?",
                parent=self.root,
            ):
                disable_windows_startup()
                self._show_toast("Windows Startup disabled", tone="neutral")
        else:
            if messagebox.askyesno(
                "Windows Startup",
                "Enable transparent Windows Startup so TRIPOLY Employee launches in the System Tray on sign-in?",
                parent=self.root,
            ):
                ok = enable_windows_startup()
                self._show_toast(
                    "Windows Startup enabled" if ok else "Could not create Startup shortcut",
                    tone="success" if ok else "warning",
                )


def main() -> None:
    root = tk.Tk()
    EmployeeApp(root)
    root.mainloop()


if __name__ == "__main__":
    main()
