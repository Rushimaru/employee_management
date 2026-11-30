"""Standalone TRIPOLY Admin Control Center GUI Application."""

from __future__ import annotations

import html
import io
import os
import tkinter as tk
import urllib.parse
import webbrowser
from datetime import date, datetime, timedelta
from pathlib import Path
from tkinter import filedialog, messagebox, simpledialog, ttk
from typing import Any

from PIL import Image, ImageTk

from tripoly_core.config import (
    ADDITIONAL_ADMIN_EMAIL,
    ADMIN_EMAIL,
    ADMIN_PHONE,
    COMPANY_EMAIL,
    COMPANY_PHONE,
    DESIGNATIONS,
    REPORT_EMAILS,
    get_app_data_dir,
    load_admin_settings,
    save_admin_settings,
)
from tripoly_core.excel_sync import export_master_excel, normalize_time_ampm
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
    load_logo_photo,
)

from .api_client import AdminApiClient, AdminApiError


class AdminApp:
    """Commercial Admin dashboard for PC ID approvals, dynamic policies, data entry, and exports."""

    PAGE_META = {
        "approvals": ("PC Access Approvals", "Verify auto-detected workstation PC IDs and approve employee access"),
        "employees": ("Employees & Work Data", "Manage team roster, per-user policies, and add/edit daily records"),
        "policy": ("Tracking & Screenshot Policy", "Configure global idle thresholds and screenshot intervals"),
        "sessions": ("Attendance & Shutdown Logs", "Audit login times, PC shutdown logouts, and active vs. idle hours"),
        "screenshots": ("Screenshots Gallery", "Inspect captured workstation evidence stored under screenshot/<username>/"),
        "reports": ("Excel & Daily Reports", "Generate screenshots.<username>.xlsx, master workbooks, and share reports"),
    }

    def __init__(self, root: tk.Tk) -> None:
        self.root = root
        self.root.title("TRIPOLY Studio — Admin Control Center")
        self.root.geometry("1320x840")
        self.root.minsize(1060, 700)
        self.app_dir = get_app_data_dir()
        apply_tripoly_theme(self.root, self.app_dir)
        self._logo_40 = load_logo_photo(40, self.app_dir)
        self._logo_72 = load_logo_photo(72, self.app_dir)

        self.settings = load_admin_settings(self.app_dir)
        self.api = AdminApiClient(
            self.settings.get("server_url", ""),
            self.settings.get("admin_token", ""),
        )
        self.employees_cache: list[dict[str, Any]] = []
        self.records_cache: list[dict[str, Any]] = []
        self.sessions_cache: list[dict[str, Any]] = []
        self.shots_cache: list[dict[str, Any]] = []
        self._admin_preview_thumb: ImageTk.PhotoImage | None = None
        self._toast_job: str | None = None
        self._pages: dict[str, tk.Frame] = {}

        if self.settings.get("admin_token"):
            try:
                self.api.get_policy()
                self._render_dashboard()
                return
            except AdminApiError:
                self.settings["admin_token"] = ""
                save_admin_settings(self.settings, self.app_dir)

        self._render_login()

    def _clear(self) -> None:
        for w in self.root.winfo_children():
            w.destroy()
        self._pages.clear()

    def _show_toast(self, text: str, tone: str = "info") -> None:
        if not hasattr(self, "toast_pill") or not self.toast_pill.winfo_exists():
            return
        self.toast_pill.set_status(text, tone=tone)
        if self._toast_job:
            try:
                self.root.after_cancel(self._toast_job)
            except Exception:
                pass
        self._toast_job = self.root.after(
            4000,
            lambda: self.toast_pill.set_status("VPS Connected", tone="success")
            if hasattr(self, "toast_pill") and self.toast_pill.winfo_exists()
            else None,
        )

    # ---- Split-Screen Admin Login ----

    def _render_login(self) -> None:
        self._clear()
        shell = tk.Frame(self.root, bg=PALETTE["bg"])
        shell.pack(fill="both", expand=True)

        left = tk.Frame(shell, bg=PALETTE["nav_bg"], width=380, padx=36, pady=36)
        left.pack(side="left", fill="y")
        left.pack_propagate(False)

        tk.Label(left, image=self._logo_72, bg=PALETTE["nav_bg"]).pack(anchor="w", pady=(18, 18))
        tk.Label(
            left, text="TRIPOLY STUDIO", bg=PALETTE["nav_bg"], fg="#FFFFFF", font=("Segoe UI", 21, "bold")
        ).pack(anchor="w")
        tk.Label(
            left, text="ADMIN CONTROL CENTER", bg=PALETTE["nav_bg"], fg="#60A5FA", font=("Segoe UI", 10, "bold")
        ).pack(anchor="w", pady=(2, 24))

        tk.Frame(left, bg="#1E293B", height=1).pack(fill="x", pady=(0, 22))
        for item in [
            "PC ID enrollment & one-click workstation approval",
            "Global & per-employee idle and screenshot policies",
            "Live login, PC shutdown & active/idle audit logs",
            "Per-user Excel workbooks (screenshots.<user>.xlsx)",
        ]:
            tk.Label(
                left,
                text=f"✓  {item}",
                bg=PALETTE["nav_bg"],
                fg="#CBD5E1",
                font=("Segoe UI", 10),
                wraplength=300,
                justify="left",
            ).pack(anchor="w", pady=7)

        tk.Label(
            left,
            text=f"Admin Support: {ADMIN_EMAIL}  |  {ADMIN_PHONE}",
            bg=PALETTE["nav_bg"],
            fg=PALETTE["nav_sub"],
            font=("Segoe UI", 8),
        ).pack(side="bottom", anchor="w")

        right = tk.Frame(shell, bg=PALETTE["bg"], padx=50, pady=40)
        right.pack(side="left", fill="both", expand=True)

        card = Card(
            right,
            title="Administrator Sign In",
            subtitle="Connect to your VPS FastAPI + MongoDB Atlas server",
            padding=28,
        )
        card.pack(expand=True, fill="x", padx=30)
        body = card.body

        self.login_url = tk.StringVar(value=self.settings.get("server_url", "https://your-vps-domain.com"))
        self.login_pw = tk.StringVar()
        self.login_show_pw = tk.BooleanVar(value=False)

        form = tk.Frame(body, bg=PALETTE["card"])
        form.pack(fill="x", pady=(4, 12))
        form.columnconfigure(1, weight=1)

        tk.Label(form, text="VPS Server URL", bg=PALETTE["card"], font=("Segoe UI", 9, "bold")).grid(
            row=0, column=0, sticky="w", padx=(0, 16), pady=8
        )
        url_row = tk.Frame(form, bg=PALETTE["card"])
        url_row.grid(row=0, column=1, sticky="ew", pady=8)
        ttk.Entry(url_row, textvariable=self.login_url, width=38).pack(side="left", fill="x", expand=True)
        ModernButton(url_row, "Test Connection", self._test_vps_connection, variant="ghost", padx=10, pady=6).pack(
            side="left", padx=(8, 0)
        )

        tk.Label(form, text="Admin Password", bg=PALETTE["card"], font=("Segoe UI", 9, "bold")).grid(
            row=1, column=0, sticky="w", padx=(0, 16), pady=8
        )
        pw_entry = ttk.Entry(form, textvariable=self.login_pw, show="*")
        pw_entry.grid(row=1, column=1, sticky="ew", pady=8)
        pw_entry.bind("<Return>", lambda _: self._do_login())

        ttk.Checkbutton(
            form,
            text="Show password",
            variable=self.login_show_pw,
            command=lambda: pw_entry.configure(show="" if self.login_show_pw.get() else "*"),
        ).grid(row=2, column=1, sticky="w", pady=(0, 8))

        self.login_status = StatusPill(body, "Enter VPS URL and password to connect", tone="neutral")
        self.login_status.pack(anchor="w", pady=(4, 16))

        btn_row = tk.Frame(body, bg=PALETTE["card"])
        btn_row.pack(fill="x")
        ModernButton(btn_row, "Connect & Sign In →", self._do_login, variant="primary", padx=18, pady=9).pack(
            side="right"
        )
        tk.Label(
            btn_row, text=f"{COMPANY_EMAIL}  •  {COMPANY_PHONE}", bg=PALETTE["card"], fg=PALETTE["muted"], font=("Segoe UI", 8)
        ).pack(side="left")

    def _test_vps_connection(self) -> None:
        url = self.login_url.get().strip().rstrip("/")
        if not url.startswith(("http://", "https://")):
            self.login_status.set_status("Invalid URL (use http:// or https://)", tone="danger")
            return
        self.api.set_base_url(url)
        try:
            health = self.api.health()
            if health.get("admin_configured"):
                self.login_status.set_status("VPS Online • Admin Ready", tone="success")
            else:
                self.login_status.set_status("VPS Online • First-time Setup Required", tone="info")
        except AdminApiError as ex:
            self.login_status.set_status(f"Unreachable: {ex}", tone="danger")

    def _do_login(self) -> None:
        url = self.login_url.get().strip().rstrip("/")
        pw = self.login_pw.get()
        if not url.startswith(("http://", "https://")):
            messagebox.showerror("Invalid URL", "Enter a valid http:// or https:// VPS URL.")
            return
        self.api.set_base_url(url)
        self.settings["server_url"] = url
        save_admin_settings(self.settings, self.app_dir)

        try:
            health = self.api.health()
        except AdminApiError as ex:
            messagebox.showerror("Connection Failed", f"Cannot reach VPS server:\n{ex}")
            return

        if not health.get("admin_configured"):
            if len(pw) < 8:
                pw = simpledialog.askstring(
                    "First-Time VPS Admin Setup",
                    "Server has no Admin password yet.\nCreate an Admin password (min 8 characters):",
                    show="*",
                    parent=self.root,
                ) or ""
            if len(pw) < 8:
                messagebox.showerror("Password Too Short", "Admin password must be at least 8 characters.")
                return
            try:
                res = self.api.setup_admin(pw)
                self._save_token_and_open(res["token"])
                messagebox.showinfo("Setup Complete", "Admin password created on VPS.")
                return
            except AdminApiError as ex:
                messagebox.showerror("Setup Failed", str(ex))
                return

        if not pw:
            messagebox.showerror("Required", "Enter Admin password.")
            return
        try:
            res = self.api.login_admin(pw)
            self._save_token_and_open(res["token"])
        except AdminApiError as ex:
            messagebox.showerror("Login Denied", str(ex))

    def _save_token_and_open(self, token: str) -> None:
        self.api.set_token(token)
        self.settings["admin_token"] = token
        save_admin_settings(self.settings, self.app_dir)
        self._render_dashboard()

    def _logout(self) -> None:
        self.settings["admin_token"] = ""
        save_admin_settings(self.settings, self.app_dir)
        self.api.set_token("")
        self._render_login()

    # ---- Main Admin Console (Sidebar + Topbar + KPI Strip + Pages) ----

    def _render_dashboard(self) -> None:
        self._clear()

        shell = tk.Frame(self.root, bg=PALETTE["bg"])
        shell.pack(fill="both", expand=True)

        self.sidebar = SidebarNav(
            shell,
            brand_title="TRIPOLY",
            brand_sub="ADMIN CONSOLE",
            logo_photo=self._logo_40,
            items=[
                ("approvals", "✓", "PC Approvals"),
                ("employees", "◫", "Team & Work Data"),
                ("policy", "⚙", "Tracking Policy"),
                ("sessions", "◷", "Attendance Logs"),
                ("screenshots", "◩", "Screenshots"),
                ("reports", "▤", "Excel & Reports"),
            ],
            on_select=self._switch_page,
            width=244,
        )
        self.sidebar.pack(side="left", fill="y")

        ft = self.sidebar.footer
        tk.Label(ft, text="CONNECTED SERVER", bg=PALETTE["nav_surface"], fg=PALETTE["nav_sub"], font=("Segoe UI", 7, "bold")).pack(
            anchor="w"
        )
        tk.Label(
            ft,
            text=self.settings.get("server_url", ""),
            bg=PALETTE["nav_surface"],
            fg="#E2E8F0",
            font=("Segoe UI", 8),
            wraplength=205,
            justify="left",
        ).pack(anchor="w", pady=(2, 10))
        ModernButton(ft, "Change Password", self._change_password, variant="nav", pady=5).pack(fill="x", pady=(0, 6))
        ModernButton(ft, "Logout", self._logout, variant="danger", pady=5).pack(fill="x")

        main = tk.Frame(shell, bg=PALETTE["bg"])
        main.pack(side="left", fill="both", expand=True)

        # Top Bar
        topbar = tk.Frame(
            main, bg=PALETTE["card"], highlightbackground=PALETTE["border"], highlightthickness=1, padx=22, pady=12
        )
        topbar.pack(fill="x")
        tleft = tk.Frame(topbar, bg=PALETTE["card"])
        tleft.pack(side="left")
        self.page_title_lbl = tk.Label(
            tleft, text="PC Access Approvals", bg=PALETTE["card"], fg=PALETTE["text"], font=("Segoe UI", 15, "bold")
        )
        self.page_title_lbl.pack(anchor="w")
        self.page_sub_lbl = tk.Label(
            tleft, text="", bg=PALETTE["card"], fg=PALETTE["muted"], font=("Segoe UI", 9)
        )
        self.page_sub_lbl.pack(anchor="w")

        tright = tk.Frame(topbar, bg=PALETTE["card"])
        tright.pack(side="right")
        self.toast_pill = StatusPill(tright, "VPS Connected", tone="success")
        self.toast_pill.pack(side="left", padx=(0, 10))
        ModernButton(tright, "Refresh All", self.refresh_all, variant="primary", pady=6).pack(side="left")

        # KPI Row
        kpi_row = tk.Frame(main, bg=PALETTE["bg"], padx=20, pady=12)
        kpi_row.pack(fill="x")
        for col in range(4):
            kpi_row.columnconfigure(col, weight=1, uniform="admin_kpi")

        self.kpi_pending = MetricCard(
            kpi_row,
            "Pending PC Approvals",
            "0",
            "Click to review requests",
            accent=PALETTE["warning_accent"],
            on_click=lambda: self.sidebar.select("approvals"),
        )
        self.kpi_team = MetricCard(
            kpi_row,
            "Approved Team",
            "0",
            "Click to manage employees",
            accent=PALETTE["success_accent"],
            on_click=lambda: self.sidebar.select("employees"),
        )
        self.kpi_hours = MetricCard(
            kpi_row,
            "Team Active / Idle Today",
            "0.0h / 0.0h",
            "Click for attendance logs",
            accent=PALETTE["primary"],
            on_click=lambda: self.sidebar.select("sessions"),
        )
        self.kpi_shots = MetricCard(
            kpi_row,
            "Screenshots Today",
            "0",
            "Click to inspect gallery",
            accent=PALETTE["info_accent"],
            on_click=lambda: self.sidebar.select("screenshots"),
        )
        for col, c in enumerate((self.kpi_pending, self.kpi_team, self.kpi_hours, self.kpi_shots)):
            c.grid(row=0, column=col, sticky="nsew", padx=(0 if col == 0 else 6, 0 if col == 3 else 6))

        # Stacked Page Host
        self.page_host = tk.Frame(main, bg=PALETTE["bg"], padx=20)
        self.page_host.pack(fill="both", expand=True, pady=(0, 16))
        self.page_host.rowconfigure(0, weight=1)
        self.page_host.columnconfigure(0, weight=1)

        for key in ("approvals", "employees", "policy", "sessions", "screenshots", "reports"):
            p = tk.Frame(self.page_host, bg=PALETTE["bg"])
            p.grid(row=0, column=0, sticky="nsew")
            self._pages[key] = p

        self._build_requests_page(self._pages["approvals"])
        self._build_employees_page(self._pages["employees"])
        self._build_policy_page(self._pages["policy"])
        self._build_sessions_page(self._pages["sessions"])
        self._build_screenshots_page(self._pages["screenshots"])
        self._build_reports_page(self._pages["reports"])

        self.sidebar.select("approvals", trigger_callback=True)
        self.refresh_all()

    def _switch_page(self, key: str) -> None:
        title, sub = self.PAGE_META.get(key, ("Admin", ""))
        self.page_title_lbl.configure(text=title)
        self.page_sub_lbl.configure(text=sub)
        if key in self._pages:
            self._pages[key].tkraise()

    def refresh_all(self) -> None:
        try:
            self.employees_cache = self.api.list_employees()
            self.records_cache = self.api.list_records()
            self._populate_requests()
            self._populate_employees()
            self._load_policy_fields()
            self._populate_sessions()
            self._populate_screenshots()
            self._refresh_report_employee_dropdown()
            self._update_kpis()
            self._show_toast("Dashboard synced with MongoDB", tone="success")
        except AdminApiError as ex:
            if ex.status_code == 401:
                messagebox.showwarning("Session Expired", "Please log in again.")
                self._logout()
            else:
                messagebox.showerror("Sync Error", str(ex))

    def _update_kpis(self) -> None:
        pending_cnt = sum(1 for e in self.employees_cache if e.get("approval_status") == "pending")
        approved_cnt = sum(1 for e in self.employees_cache if e.get("approval_status") == "approved")
        today_str = date.today().isoformat()
        today_sess = self.api.list_sessions(work_date=today_str)
        today_shots = self.api.list_screenshots(work_date=today_str)
        act_h = sum(float(s.get("active_seconds", 0.0)) for s in today_sess) / 3600.0
        idle_h = sum(float(s.get("idle_seconds", 0.0)) for s in today_sess) / 3600.0

        self.sidebar.set_badge("approvals", pending_cnt)
        self.kpi_pending.update_card(
            str(pending_cnt),
            "Action needed" if pending_cnt else "All requests reviewed",
            accent=PALETTE["warning_accent"] if pending_cnt else PALETTE["success_accent"],
        )
        self.kpi_team.update_card(str(approved_cnt), f"{len(self.employees_cache)} total registered PCs")
        self.kpi_hours.update_card(f"{act_h:.1f}h / {idle_h:.1f}h", f"{len(today_sess)} session(s) today")
        self.kpi_shots.update_card(str(len(today_shots)), f"Date: {today_str}")

    # ---- Page 1: PC Approvals ----

    def _build_requests_page(self, page: tk.Frame) -> None:
        bar = tk.Frame(page, bg=PALETTE["bg"])
        bar.pack(fill="x", pady=(0, 10))

        self.req_search = tk.StringVar()
        self.req_filter = tk.StringVar(value="All")
        self.req_search.trace_add("write", lambda *_: self._populate_requests())

        tk.Label(bar, text="Search:", bg=PALETTE["bg"], font=("Segoe UI", 9, "bold")).pack(side="left")
        ttk.Entry(bar, textvariable=self.req_search, width=26).pack(side="left", padx=(6, 12))
        tk.Label(bar, text="Status:", bg=PALETTE["bg"], font=("Segoe UI", 9, "bold")).pack(side="left")
        cb = ttk.Combobox(
            bar,
            textvariable=self.req_filter,
            values=["All", "Pending", "Approved", "Rejected", "Disabled"],
            state="readonly",
            width=13,
        )
        cb.pack(side="left", padx=6)
        cb.bind("<<ComboboxSelected>>", lambda *_: self._populate_requests())

        ModernButton(bar, "Approve Selected PC", self._approve_selected, variant="success").pack(
            side="right", padx=(6, 0)
        )
        ModernButton(
            bar, "Disable", lambda: self._reject_selected("disabled"), variant="secondary"
        ).pack(side="right", padx=(6, 0))
        ModernButton(
            bar, "Reject", lambda: self._reject_selected("rejected"), variant="danger"
        ).pack(side="right")

        card = Card(page, title="Workstation Enrollment & Approval Queue", padding=12)
        card.pack(fill="both", expand=True)
        self.req_tree = create_scrolled_treeview(
            card.body,
            columns=[
                ("name", "Employee Name", 175, "w"),
                ("role", "Designation", 215, "w"),
                ("pc_id", "Auto-Fetched PC ID", 150, "center"),
                ("hostname", "Hostname", 145, "center"),
                ("last_ip", "IP Address", 125, "center"),
                ("status", "Status", 105, "center"),
                ("created_at", "Requested At", 160, "center"),
            ],
            height=15,
        )

    def _populate_requests(self) -> None:
        self.req_tree.delete(*self.req_tree.get_children())
        q = self.req_search.get().strip().lower() if hasattr(self, "req_search") else ""
        filt = self.req_filter.get().lower() if hasattr(self, "req_filter") else "all"

        ordered = sorted(
            self.employees_cache,
            key=lambda e: (0 if e.get("approval_status") == "pending" else 1, e.get("name", "")),
        )
        for e in ordered:
            st = (e.get("approval_status") or "").lower()
            if filt != "all" and st != filt:
                continue
            hay = f"{e.get('name','')} {e.get('pc_id','')} {e.get('hostname','')} {e.get('last_ip','')}".lower()
            if q and q not in hay:
                continue
            tag = st if st in ("pending", "approved", "rejected", "disabled") else "odd"
            self.req_tree.insert(
                "",
                "end",
                iid=e["employee_id"],
                tags=(tag,),
                values=(
                    e.get("name", ""),
                    e.get("role", ""),
                    e.get("pc_id", ""),
                    e.get("hostname", ""),
                    e.get("last_ip", ""),
                    st.upper(),
                    e.get("created_at", ""),
                ),
            )

    def _approve_selected(self) -> None:
        sel = self.req_tree.selection()
        if not sel:
            messagebox.showinfo("Select", "Select a device request first.")
            return
        try:
            self.api.approve_employee(sel[0])
            self.refresh_all()
            self._show_toast("Employee PC approved", tone="success")
        except AdminApiError as ex:
            messagebox.showerror("Error", str(ex))

    def _reject_selected(self, mode: str) -> None:
        sel = self.req_tree.selection()
        if not sel:
            return
        try:
            self.api.reject_employee(sel[0], mode=mode)
            self.refresh_all()
            self._show_toast(f"Access marked as {mode}", tone="warning")
        except AdminApiError as ex:
            messagebox.showerror("Error", str(ex))

    # ---- Page 2: Employees & Add/Edit User Data ----

    def _build_employees_page(self, page: tk.Frame) -> None:
        bar = tk.Frame(page, bg=PALETTE["bg"])
        bar.pack(fill="x", pady=(0, 10))
        tk.Label(bar, text="Search:", bg=PALETTE["bg"], font=("Segoe UI", 9, "bold")).pack(side="left")
        self.emp_search = tk.StringVar()
        self.emp_search.trace_add("write", lambda *_: self._populate_employees())
        ttk.Entry(bar, textvariable=self.emp_search, width=28).pack(side="left", padx=8)

        ModernButton(
            bar, "Add / Edit Work Data for Selected User", self._add_edit_user_data_dialog, variant="primary"
        ).pack(side="right", padx=(6, 0))
        ModernButton(bar, "Edit Profile / Policy Override", self._edit_employee_dialog, variant="secondary").pack(
            side="right"
        )

        emp_card = Card(page, title="Team Directory (Double-click row to edit)", padding=12)
        emp_card.pack(fill="both", expand=True, pady=(0, 10))
        self.emp_tree = create_scrolled_treeview(
            emp_card.body,
            columns=[
                ("name", "Employee Name", 175, "w"),
                ("role", "Designation", 215, "w"),
                ("pc_id", "PC ID", 145, "center"),
                ("last_ip", "Last IP", 125, "center"),
                ("status", "Status", 95, "center"),
                ("idle_ov", "Idle Override (s)", 125, "center"),
                ("shot_ov", "Screenshot Int (m)", 135, "center"),
            ],
            height=7,
        )
        self.emp_tree.bind("<Double-1>", lambda _e: self._edit_employee_dialog())

        rec_card = Card(page, title="Recent Daily Work Records (Double-click row to edit)", padding=12)
        rec_card.pack(fill="both", expand=True)
        self.admin_rec_tree = create_scrolled_treeview(
            rec_card.body,
            columns=[
                ("emp", "Employee", 160, "w"),
                ("date", "Date", 95, "center"),
                ("project", "Project / Client", 200, "w"),
                ("hours", "Hours", 75, "center"),
                ("status", "Status", 110, "center"),
                ("quality", "Quality", 70, "center"),
                ("prod", "Productivity", 90, "center"),
                ("updated_by", "Updated By", 95, "center"),
            ],
            height=7,
        )
        self.admin_rec_tree.bind("<Double-1>", self._on_admin_record_double_click)

    def _populate_employees(self) -> None:
        self.emp_tree.delete(*self.emp_tree.get_children())
        q = self.emp_search.get().strip().lower() if hasattr(self, "emp_search") else ""
        idx = 0
        for e in self.employees_cache:
            hay = f"{e.get('name','')} {e.get('role','')} {e.get('pc_id','')}".lower()
            if q and q not in hay:
                continue
            ov = e.get("policy_override") or {}
            tag = "even" if idx % 2 else "odd"
            idx += 1
            self.emp_tree.insert(
                "",
                "end",
                iid=e["employee_id"],
                tags=(tag,),
                values=(
                    e.get("name", ""),
                    e.get("role", ""),
                    e.get("pc_id", ""),
                    e.get("last_ip", ""),
                    e.get("approval_status", ""),
                    ov.get("idle_threshold_seconds", "Global"),
                    ov.get("screenshot_interval_minutes", "Global"),
                ),
            )
        self.admin_rec_tree.delete(*self.admin_rec_tree.get_children())
        for idx2, r in enumerate(self.records_cache[:120]):
            tag = "even" if idx2 % 2 else "odd"
            self.admin_rec_tree.insert(
                "",
                "end",
                iid=f"{r.get('employee_id')}|{r.get('work_date')}",
                tags=(tag,),
                values=(
                    r.get("employee_name", ""),
                    r.get("work_date", ""),
                    r.get("project", "") or "-",
                    r.get("work_hours") if r.get("work_hours") is not None else "-",
                    r.get("status", "") or "-",
                    r.get("quality", "") or "-",
                    r.get("productivity", "") or "-",
                    r.get("updated_by", "employee"),
                ),
            )

    def _on_admin_record_double_click(self, _=None) -> None:
        sel = self.admin_rec_tree.selection()
        if not sel or "|" not in sel[0]:
            return
        emp_id, work_date = sel[0].split("|", 1)
        existing = next(
            (r for r in self.records_cache if r.get("employee_id") == emp_id and r.get("work_date") == work_date),
            None,
        )
        self._open_work_data_dialog(emp_id, initial_record=existing)

    def _edit_employee_dialog(self) -> None:
        sel = self.emp_tree.selection()
        if not sel:
            messagebox.showinfo("Select", "Select an employee first.")
            return
        emp_id = sel[0]
        emp = next((e for e in self.employees_cache if e["employee_id"] == emp_id), None)
        if not emp:
            return

        d = tk.Toplevel(self.root)
        d.title(f"Edit Employee — {emp['name']}")
        d.geometry("520x400")
        d.configure(bg=PALETTE["bg"])
        apply_window_icon(d, self.app_dir)
        d.transient(self.root)
        d.grab_set()

        card = Card(d, title=f"Edit {emp['name']}", subtitle="Update role, PC binding, or custom policy", padding=18)
        card.pack(fill="both", expand=True, padx=14, pady=14)
        body = card.body

        ov = emp.get("policy_override") or {}
        v_name = tk.StringVar(value=emp.get("name", ""))
        v_role = tk.StringVar(value=emp.get("role", ""))
        v_pc = tk.StringVar(value=emp.get("pc_id", ""))
        v_use_ov = tk.BooleanVar(value=bool(emp.get("policy_override")))
        v_idle = tk.StringVar(value=str(ov.get("idle_threshold_seconds", 60)))
        v_shot = tk.StringVar(value=str(ov.get("screenshot_interval_minutes", 10)))

        form = tk.Frame(body, bg=PALETTE["card"])
        form.pack(fill="x")
        form.columnconfigure(1, weight=1)

        for r, (lbl, widget) in enumerate(
            [
                ("Name", ttk.Entry(form, textvariable=v_name, width=36)),
                ("Designation", ttk.Combobox(form, textvariable=v_role, values=DESIGNATIONS, width=34)),
                ("PC ID", ttk.Entry(form, textvariable=v_pc, width=36)),
            ]
        ):
            tk.Label(form, text=lbl, bg=PALETTE["card"], font=("Segoe UI", 9, "bold")).grid(
                row=r, column=0, sticky="w", padx=(0, 12), pady=6
            )
            widget.grid(row=r, column=1, sticky="ew", pady=6)

        ttk.Checkbutton(form, text="Use Custom Per-Employee Policy Override", variable=v_use_ov).grid(
            row=3, column=0, columnspan=2, sticky="w", pady=(10, 6)
        )
        tk.Label(form, text="Idle Threshold (seconds)", bg=PALETTE["card"]).grid(row=4, column=0, sticky="w", pady=5)
        ttk.Entry(form, textvariable=v_idle, width=16).grid(row=4, column=1, sticky="w", pady=5)
        tk.Label(form, text="Screenshot Interval (min, 0=off)", bg=PALETTE["card"]).grid(
            row=5, column=0, sticky="w", pady=5
        )
        ttk.Entry(form, textvariable=v_shot, width=16).grid(row=5, column=1, sticky="w", pady=5)

        def save() -> None:
            payload: dict[str, Any] = {
                "name": v_name.get().strip(),
                "role": v_role.get().strip(),
                "pc_id": v_pc.get().strip().upper(),
            }
            if v_use_ov.get():
                try:
                    payload["policy_override"] = {
                        "idle_threshold_seconds": max(5, int(v_idle.get())),
                        "screenshot_interval_minutes": max(0, int(v_shot.get())),
                        "pause_screenshots_when_idle": True,
                        "shift_cutoff_time": "19:00",
                    }
                except ValueError:
                    messagebox.showerror("Invalid Number", "Idle and screenshot values must be whole numbers.", parent=d)
                    return
            else:
                payload["clear_policy_override"] = True
            try:
                self.api.update_employee(emp_id, payload)
                d.destroy()
                self.refresh_all()
                self._show_toast("Employee profile updated", tone="success")
            except AdminApiError as ex:
                messagebox.showerror("Update Failed", str(ex), parent=d)

        ModernButton(body, "Save Changes", save, variant="primary").pack(side="right", pady=(12, 0))

    def _add_edit_user_data_dialog(self) -> None:
        sel = self.emp_tree.selection()
        if not sel:
            messagebox.showinfo("Select", "Select an employee first.")
            return
        self._open_work_data_dialog(sel[0])

    def _open_work_data_dialog(self, emp_id: str, initial_record: dict[str, Any] | None = None) -> None:
        emp = next((e for e in self.employees_cache if e["employee_id"] == emp_id), None)
        if not emp:
            return

        d = tk.Toplevel(self.root)
        d.title(f"Add / Edit Work Data — {emp['name']}")
        d.geometry("600x590")
        d.configure(bg=PALETTE["bg"])
        apply_window_icon(d, self.app_dir)
        d.transient(self.root)
        d.grab_set()

        card = Card(d, title=f"Daily Work Data — {emp['name']}", subtitle="Saved with Admin attribution", padding=18)
        card.pack(fill="both", expand=True, padx=14, pady=14)
        body = card.body

        form = tk.Frame(body, bg=PALETTE["card"])
        form.pack(fill="x")
        form.columnconfigure(1, weight=1)

        rec = initial_record or {}
        vars_map = {
            "work_date": tk.StringVar(value=rec.get("work_date") or date.today().isoformat()),
            "project": tk.StringVar(value=rec.get("project") or ""),
            "office_in": tk.StringVar(value=rec.get("office_in") or ""),
            "desktop_in": tk.StringVar(value=rec.get("desktop_in") or ""),
            "system_out": tk.StringVar(value=rec.get("system_out") or ""),
            "work_hours": tk.StringVar(value="" if rec.get("work_hours") is None else str(rec.get("work_hours"))),
            "status": tk.StringVar(value=rec.get("status") or "Completed"),
            "quality": tk.StringVar(value=rec.get("quality") or ""),
            "productivity": tk.StringVar(value=rec.get("productivity") or ""),
        }
        labels = [
            ("Date (YYYY-MM-DD)", "work_date"),
            ("Project / Client", "project"),
            ("Office In (e.g. 09:30 AM)", "office_in"),
            ("Desktop Start (e.g. 09:35 AM)", "desktop_in"),
            ("System Exit (e.g. 06:30 PM)", "system_out"),
            ("Work Hours (e.g. 8.5)", "work_hours"),
            ("Status", "status"),
            ("Quality (1-5)", "quality"),
            ("Productivity (1-5)", "productivity"),
        ]
        for row_idx, (lbl, key) in enumerate(labels):
            tk.Label(form, text=lbl, bg=PALETTE["card"], font=("Segoe UI", 9, "bold")).grid(
                row=row_idx, column=0, sticky="w", padx=(0, 12), pady=5
            )
            if key == "status":
                ttk.Combobox(
                    form,
                    textvariable=vars_map[key],
                    values=["Not Started", "In Progress", "Completed", "On Hold", "Blocked"],
                    state="readonly",
                    width=36,
                ).grid(row=row_idx, column=1, sticky="ew", pady=5)
            else:
                ttk.Entry(form, textvariable=vars_map[key], width=39).grid(row=row_idx, column=1, sticky="ew", pady=5)

        tk.Label(form, text="Task / Progress", bg=PALETTE["card"], font=("Segoe UI", 9, "bold")).grid(
            row=9, column=0, sticky="nw", pady=5
        )
        txt_task = tk.Text(
            form, height=3, width=38, font=("Segoe UI", 10), relief="flat", highlightbackground=PALETTE["border"], highlightthickness=1
        )
        txt_task.grid(row=9, column=1, sticky="ew", pady=5)
        txt_task.insert("1.0", rec.get("task") or "")

        tk.Label(form, text="Admin Remarks", bg=PALETTE["card"], font=("Segoe UI", 9, "bold")).grid(
            row=10, column=0, sticky="nw", pady=5
        )
        txt_rem = tk.Text(
            form, height=2, width=38, font=("Segoe UI", 10), relief="flat", highlightbackground=PALETTE["border"], highlightthickness=1
        )
        txt_rem.grid(row=10, column=1, sticky="ew", pady=5)
        txt_rem.insert("1.0", rec.get("remarks") or "")

        def save() -> None:
            day = vars_map["work_date"].get().strip()
            try:
                datetime.strptime(day, "%Y-%m-%d")
            except ValueError:
                messagebox.showerror("Date", "Enter valid YYYY-MM-DD date.", parent=d)
                return
            wh_raw = vars_map["work_hours"].get().strip()
            try:
                work_hours = float(wh_raw) if wh_raw else None
            except ValueError:
                messagebox.showerror("Work Hours", "Enter a valid number for Work Hours.", parent=d)
                return
            try:
                payload = {
                    "work_date": day,
                    "project": vars_map["project"].get().strip(),
                    "office_in": normalize_time_ampm(vars_map["office_in"].get()),
                    "desktop_in": normalize_time_ampm(vars_map["desktop_in"].get()),
                    "system_out": normalize_time_ampm(vars_map["system_out"].get()),
                    "break_hours": 0.5,
                    "work_hours": work_hours,
                    "status": vars_map["status"].get(),
                    "quality": vars_map["quality"].get().strip(),
                    "productivity": vars_map["productivity"].get().strip(),
                    "task": txt_task.get("1.0", "end").strip(),
                    "remarks": txt_rem.get("1.0", "end").strip(),
                    "updated_by": "admin",
                }
                self.api.upsert_record(emp_id, payload)
                d.destroy()
                self.refresh_all()
                self._show_toast(f"Saved work data for {emp['name']}", tone="success")
            except Exception as ex:
                messagebox.showerror("Save Error", str(ex), parent=d)

        ModernButton(body, "Save User Data", save, variant="primary").pack(side="right", pady=(12, 0))

    # ---- Page 3: Global Policy ----

    def _build_policy_page(self, page: tk.Frame) -> None:
        card = Card(
            page,
            title="Global Idle & Screenshot Policy",
            subtitle="Changes save to MongoDB Atlas and propagate to all Employee workstations on next sync",
            padding=22,
        )
        card.pack(fill="x")
        body = card.body

        self.pol_idle = tk.StringVar(value="60")
        self.pol_shot = tk.StringVar(value="10")
        self.pol_pause_idle = tk.BooleanVar(value=True)
        self.pol_cutoff = tk.StringVar(value="19:00")

        presets = tk.Frame(body, bg=PALETTE["card"])
        presets.pack(fill="x", pady=(0, 16))
        tk.Label(presets, text="Quick Presets:", bg=PALETTE["card"], font=("Segoe UI", 9, "bold")).pack(
            side="left", padx=(0, 10)
        )
        for label, idle_s, shot_m in [
            ("Strict (30s / 5m)", "30", "5"),
            ("Standard (60s / 10m)", "60", "10"),
            ("Relaxed (180s / 15m)", "180", "15"),
            ("No Screenshots (60s / 0m)", "60", "0"),
        ]:
            ModernButton(
                presets,
                label,
                lambda i=idle_s, s=shot_m: self._apply_policy_preset(i, s),
                variant="secondary",
                padx=11,
                pady=5,
            ).pack(side="left", padx=(0, 8))

        form = tk.Frame(body, bg=PALETTE["card"])
        form.pack(fill="x")
        for idx, (lbl, var) in enumerate(
            [
                ("Idle Threshold (seconds of no input before Idle Time)", self.pol_idle),
                ("Screenshot Capture Interval (minutes, 0 = disabled)", self.pol_shot),
                ("Daily Shift Cutoff Time (24-hr HH:MM, e.g. 19:00)", self.pol_cutoff),
            ]
        ):
            tk.Label(form, text=lbl, bg=PALETTE["card"], font=("Segoe UI", 9, "bold")).grid(
                row=idx, column=0, sticky="w", padx=(0, 20), pady=8
            )
            ttk.Entry(form, textvariable=var, width=18).grid(row=idx, column=1, sticky="w", pady=8)

        ttk.Checkbutton(
            body, text="Pause scheduled screenshots while workstation is Idle", variable=self.pol_pause_idle
        ).pack(anchor="w", pady=(10, 16))

        foot = tk.Frame(body, bg=PALETTE["card"])
        foot.pack(fill="x")
        self.policy_preview = StatusPill(foot, "Policy summary", tone="info")
        self.policy_preview.pack(side="left")
        ModernButton(foot, "Save & Push Policy", self._save_policy, variant="primary").pack(side="right")

    def _apply_policy_preset(self, idle_s: str, shot_m: str) -> None:
        self.pol_idle.set(idle_s)
        self.pol_shot.set(shot_m)
        self._update_policy_preview()

    def _update_policy_preview(self) -> None:
        shot_txt = (
            f"screenshots every {self.pol_shot.get()} min"
            if self.pol_shot.get().strip() not in ("", "0")
            else "screenshots disabled"
        )
        self.policy_preview.set_status(
            f"Idle after {self.pol_idle.get()}s • {shot_txt} • Cutoff {self.pol_cutoff.get()}",
            tone="info",
        )

    def _load_policy_fields(self) -> None:
        pol = self.api.get_policy()
        self.pol_idle.set(str(pol.get("idle_threshold_seconds", 60)))
        self.pol_shot.set(str(pol.get("screenshot_interval_minutes", 10)))
        self.pol_pause_idle.set(bool(pol.get("pause_screenshots_when_idle", True)))
        self.pol_cutoff.set(str(pol.get("shift_cutoff_time", "19:00")))
        self._update_policy_preview()

    def _save_policy(self) -> None:
        try:
            idle_sec = int(self.pol_idle.get().strip())
            shot_min = int(self.pol_shot.get().strip())
        except ValueError:
            messagebox.showerror("Invalid Input", "Idle seconds and screenshot minutes must be whole numbers.")
            return
        if idle_sec < 5 or shot_min < 0:
            messagebox.showerror("Invalid Range", "Idle threshold must be >= 5s and screenshot interval >= 0.")
            return
        try:
            self.api.save_policy(
                {
                    "idle_threshold_seconds": idle_sec,
                    "screenshot_interval_minutes": shot_min,
                    "pause_screenshots_when_idle": self.pol_pause_idle.get(),
                    "shift_cutoff_time": self.pol_cutoff.get().strip() or "19:00",
                }
            )
            self._update_policy_preview()
            self._show_toast("Global policy saved & pushed", tone="success")
        except AdminApiError as ex:
            messagebox.showerror("Save Error", str(ex))

    # ---- Page 4: Attendance & Shutdown Logs ----

    def _build_sessions_page(self, page: tk.Frame) -> None:
        top = tk.Frame(page, bg=PALETTE["bg"])
        top.pack(fill="x", pady=(0, 10))
        self.sess_date = tk.StringVar(value=date.today().isoformat())
        tk.Label(top, text="Date:", bg=PALETTE["bg"], font=("Segoe UI", 9, "bold")).pack(side="left")
        ttk.Entry(top, textvariable=self.sess_date, width=13).pack(side="left", padx=6)
        ModernButton(top, "Today", lambda: self._set_sess_date(date.today().isoformat()), variant="ghost", pady=5).pack(
            side="left", padx=2
        )
        ModernButton(
            top,
            "Yesterday",
            lambda: self._set_sess_date((date.today() - timedelta(days=1)).isoformat()),
            variant="ghost",
            pady=5,
        ).pack(side="left", padx=2)
        ModernButton(top, "All Dates", lambda: self._set_sess_date(""), variant="ghost", pady=5).pack(side="left", padx=2)
        ModernButton(top, "Load", self._populate_sessions, variant="primary", pady=5).pack(side="left", padx=8)

        self.sess_summary = StatusPill(top, "0 sessions", tone="info")
        self.sess_summary.pack(side="right")

        card = Card(page, title="Workstation Sessions (Login, PC Shutdown Logout, Active & Idle Time)", padding=12)
        card.pack(fill="both", expand=True)
        self.sess_tree = create_scrolled_treeview(
            card.body,
            columns=[
                ("emp", "Employee", 155, "w"),
                ("date", "Date", 95, "center"),
                ("pc_id", "PC ID", 130, "center"),
                ("ip", "IP", 115, "center"),
                ("login", "Login At", 155, "center"),
                ("logout", "Shutdown / Logout At", 160, "center"),
                ("reason", "Logout Reason", 145, "center"),
                ("active", "Active (hrs)", 90, "center"),
                ("idle", "Idle (hrs)", 90, "center"),
            ],
            height=15,
        )

    def _set_sess_date(self, val: str) -> None:
        self.sess_date.set(val)
        self._populate_sessions()

    def _populate_sessions(self) -> None:
        self.sess_tree.delete(*self.sess_tree.get_children())
        day = self.sess_date.get().strip() or None
        self.sessions_cache = self.api.list_sessions(work_date=day)
        total_act = 0.0
        total_idle = 0.0
        for idx, s in enumerate(self.sessions_cache):
            a = float(s.get("active_seconds", 0.0))
            i = float(s.get("idle_seconds", 0.0))
            total_act += a
            total_idle += i
            tag = "even" if idx % 2 else "odd"
            self.sess_tree.insert(
                "",
                "end",
                tags=(tag,),
                values=(
                    s.get("employee_name", ""),
                    s.get("work_date", ""),
                    s.get("pc_id", ""),
                    s.get("ip", ""),
                    s.get("login_at", ""),
                    s.get("logout_at") or "Active",
                    s.get("logout_reason") or "-",
                    round(a / 3600.0, 2),
                    round(i / 3600.0, 2),
                ),
            )
        if hasattr(self, "sess_summary"):
            self.sess_summary.set_status(
                f"{len(self.sessions_cache)} sessions • Active: {total_act/3600:.2f}h • Idle: {total_idle/3600:.2f}h",
                tone="info",
            )

    # ---- Page 5: Screenshots Split Gallery ----

    def _build_screenshots_page(self, page: tk.Frame) -> None:
        top = tk.Frame(page, bg=PALETTE["bg"])
        top.pack(fill="x", pady=(0, 10))
        self.shot_date = tk.StringVar(value=date.today().isoformat())
        tk.Label(top, text="Date (blank = all):", bg=PALETTE["bg"], font=("Segoe UI", 9, "bold")).pack(side="left")
        ttk.Entry(top, textvariable=self.shot_date, width=13).pack(side="left", padx=6)
        ModernButton(top, "Load Screenshots", self._populate_screenshots, variant="primary", pady=5).pack(
            side="left", padx=4
        )
        ModernButton(top, "Delete Selected", self._delete_selected_screenshot, variant="danger", pady=5).pack(
            side="right", padx=(6, 0)
        )
        ModernButton(top, "Save Copy", self._save_selected_screenshot_copy, variant="secondary", pady=5).pack(
            side="right"
        )

        split = tk.Frame(page, bg=PALETTE["bg"])
        split.pack(fill="both", expand=True)
        split.columnconfigure(0, weight=3)
        split.columnconfigure(1, weight=2)
        split.rowconfigure(0, weight=1)

        left_card = Card(split, title="Screenshot Register (screenshot/<username>/)", padding=12)
        left_card.grid(row=0, column=0, sticky="nsew", padx=(0, 8))
        right_card = Card(split, title="Live VPS Preview", padding=14)
        right_card.grid(row=0, column=1, sticky="nsew", padx=(8, 0))

        self.shot_tree = create_scrolled_treeview(
            left_card.body,
            columns=[
                ("emp", "Employee", 130, "w"),
                ("date", "Date", 90, "center"),
                ("time", "Captured At", 145, "center"),
                ("source", "Source", 70, "center"),
                ("project", "Project", 130, "w"),
                ("path", "VPS Path", 240, "w"),
            ],
            height=15,
        )
        self.shot_tree.bind("<<TreeviewSelect>>", self._preview_selected_screenshot)

        self.shot_preview = tk.Label(
            right_card.body,
            text="Select a row to load preview from VPS",
            bg=PALETTE["card_alt"],
            fg=PALETTE["muted"],
            compound="top",
            pady=16,
        )
        self.shot_preview.pack(fill="both", expand=True)

    def _populate_screenshots(self) -> None:
        self.shot_tree.delete(*self.shot_tree.get_children())
        day = self.shot_date.get().strip() or None
        self.shots_cache = self.api.list_screenshots(work_date=day)
        for idx, sh in enumerate(self.shots_cache):
            tag = "even" if idx % 2 else "odd"
            self.shot_tree.insert(
                "",
                "end",
                iid=sh["screenshot_id"],
                tags=(tag,),
                values=(
                    sh.get("employee_name", ""),
                    sh.get("work_date", ""),
                    sh.get("captured_at", ""),
                    sh.get("source", "auto"),
                    sh.get("project") or "-",
                    sh.get("rel_path", ""),
                ),
            )

    def _preview_selected_screenshot(self, _=None) -> None:
        sel = self.shot_tree.selection()
        if not sel:
            return
        sid = sel[0]
        try:
            raw = self.api.fetch_screenshot_bytes(sid)
            im = Image.open(io.BytesIO(raw))
            im.thumbnail((460, 320))
            tk_img = ImageTk.PhotoImage(im)
            sh = next((x for x in self.shots_cache if x["screenshot_id"] == sid), {})
            self.shot_preview.configure(image=tk_img, text=sh.get("rel_path", ""))
            self._admin_preview_thumb = tk_img
        except Exception as ex:
            self.shot_preview.configure(image="", text=f"Preview unavailable: {ex}")

    def _save_selected_screenshot_copy(self) -> None:
        sel = self.shot_tree.selection()
        if not sel:
            return
        sid = sel[0]
        sh = next((x for x in self.shots_cache if x["screenshot_id"] == sid), {})
        default_name = Path(sh.get("rel_path", f"{sid}.jpg")).name
        dest = filedialog.asksaveasfilename(
            parent=self.root, initialfile=default_name, defaultextension=".jpg", filetypes=[("Image", "*.jpg *.png")]
        )
        if not dest:
            return
        try:
            Path(dest).write_bytes(self.api.fetch_screenshot_bytes(sid))
            self._show_toast(f"Saved copy: {Path(dest).name}", tone="success")
        except Exception as ex:
            messagebox.showerror("Save Error", str(ex))

    def _delete_selected_screenshot(self) -> None:
        sel = self.shot_tree.selection()
        if not sel:
            return
        if not messagebox.askyesno("Confirm Delete", "Delete this screenshot from VPS and MongoDB?"):
            return
        try:
            self.api.delete_screenshot(sel[0])
            self.shot_preview.configure(image="", text="Deleted.")
            self._populate_screenshots()
            self._update_kpis()
            self._show_toast("Screenshot deleted", tone="warning")
        except AdminApiError as ex:
            messagebox.showerror("Delete Error", str(ex))

    # ---- Page 6: Excel & Reports ----

    def _build_reports_page(self, page: tk.Frame) -> None:
        ex_card = Card(
            page,
            title="Excel Workbook Exports",
            subtitle="Generates master workbook plus per-user screenshots.<username>.xlsx",
            padding=14,
        )
        ex_card.pack(fill="x", pady=(0, 10))
        row = tk.Frame(ex_card.body, bg=PALETTE["card"])
        row.pack(fill="x")

        self.rep_excel_dir = tk.StringVar(value=self.settings.get("excel_output_dir", str(self.app_dir / "excel")))
        tk.Label(row, text="Output Folder:", bg=PALETTE["card"], font=("Segoe UI", 9, "bold")).pack(side="left")
        ttk.Entry(row, textvariable=self.rep_excel_dir, width=48).pack(side="left", padx=8, fill="x", expand=True)
        ModernButton(row, "Browse", self._choose_excel_dir, variant="ghost", pady=5).pack(side="left", padx=4)
        ModernButton(row, "Generate All Excel Files", self._generate_all_excel, variant="success", pady=6).pack(
            side="left", padx=4
        )
        ModernButton(row, "Open Folder", self._open_excel_folder, variant="secondary", pady=5).pack(side="left", padx=4)

        rep_card = Card(page, title="Daily Report Generator", padding=14)
        rep_card.pack(fill="both", expand=True)
        fbar = tk.Frame(rep_card.body, bg=PALETTE["card"])
        fbar.pack(fill="x", pady=(0, 8))

        self.rep_date = tk.StringVar(value=date.today().isoformat())
        self.rep_emp = tk.StringVar(value="All Employees")
        tk.Label(fbar, text="Date:", bg=PALETTE["card"], font=("Segoe UI", 9, "bold")).pack(side="left")
        ttk.Entry(fbar, textvariable=self.rep_date, width=13).pack(side="left", padx=6)
        tk.Label(fbar, text="Employee:", bg=PALETTE["card"], font=("Segoe UI", 9, "bold")).pack(side="left")
        self.rep_emp_box = ttk.Combobox(fbar, textvariable=self.rep_emp, state="readonly", width=26)
        self.rep_emp_box.pack(side="left", padx=6)
        ModernButton(fbar, "Generate Report", self._refresh_text_report, variant="primary", pady=5).pack(
            side="left", padx=6
        )

        ModernButton(fbar, "Email", self._share_email, variant="ghost", pady=5).pack(side="right", padx=3)
        ModernButton(fbar, "WhatsApp", self._share_whatsapp, variant="ghost", pady=5).pack(side="right", padx=3)
        ModernButton(fbar, "Print A4", self._print_report, variant="ghost", pady=5).pack(side="right", padx=3)
        ModernButton(fbar, "Copy", self._copy_report, variant="secondary", pady=5).pack(side="right", padx=3)

        self.rep_text = tk.Text(
            rep_card.body,
            wrap="word",
            font=("Consolas", 10),
            relief="flat",
            highlightbackground=PALETTE["border"],
            highlightthickness=1,
        )
        self.rep_text.pack(fill="both", expand=True)

    def _refresh_report_employee_dropdown(self) -> None:
        names = ["All Employees"] + sorted(e["name"] for e in self.employees_cache if e.get("name"))
        self.rep_emp_box.configure(values=names)

    def _choose_excel_dir(self) -> None:
        chosen = filedialog.askdirectory(parent=self.root, initialdir=self.rep_excel_dir.get())
        if chosen:
            self.rep_excel_dir.set(chosen)
            self.settings["excel_output_dir"] = chosen
            save_admin_settings(self.settings, self.app_dir)

    def _open_excel_folder(self) -> None:
        out_dir = Path(self.rep_excel_dir.get().strip() or (self.app_dir / "excel"))
        out_dir.mkdir(parents=True, exist_ok=True)
        try:
            os.startfile(str(out_dir))
        except Exception as ex:
            messagebox.showerror("Open Folder", str(ex))

    def _generate_all_excel(self) -> None:
        try:
            bundle = self.api.export_bundle()
            out_dir = Path(self.rep_excel_dir.get().strip() or (self.app_dir / "excel"))
            master_path, per_user = export_master_excel(bundle, excel_dir=out_dir)
            self._show_toast(f"Generated Master + {len(per_user)} user workbook(s)", tone="success")
            if messagebox.askyesno(
                "Excel Exported",
                f"Master workbook:\n{master_path}\n\nGenerated {len(per_user)} per-user workbook(s) "
                "(screenshots.<username>.xlsx).\n\nOpen Master Excel now?",
                parent=self.root,
            ):
                os.startfile(str(master_path))
        except Exception as ex:
            messagebox.showerror("Export Failed", str(ex))

    def _refresh_text_report(self) -> None:
        day = self.rep_date.get().strip()
        selected = self.rep_emp.get().strip()
        emp = next((e for e in self.employees_cache if e.get("name") == selected), None)
        emp_id = emp["employee_id"] if emp else None

        sessions = self.api.list_sessions(work_date=day, employee_id=emp_id)
        records = self.api.list_records(work_date=day, employee_id=emp_id)
        shots = self.api.list_screenshots(work_date=day, employee_id=emp_id)

        lines = [
            "TRIPOLY STUDIO — DAILY ATTENDANCE, IDLE & WORK REPORT",
            f"Date: {day} | Scope: {selected}",
            "=" * 74,
        ]
        target_emps = [emp] if emp else sorted(self.employees_cache, key=lambda x: x.get("name", ""))
        for e in target_emps:
            if not e:
                continue
            eid = e["employee_id"]
            e_sess = [s for s in sessions if s.get("employee_id") == eid]
            e_rec = next((r for r in records if r.get("employee_id") == eid), None)
            e_shots = [sh for sh in shots if sh.get("employee_id") == eid]
            act_h = round(sum(float(s.get("active_seconds", 0.0)) for s in e_sess) / 3600.0, 2)
            idle_h = round(sum(float(s.get("idle_seconds", 0.0)) for s in e_sess) / 3600.0, 2)
            lines.append(f"EMPLOYEE: {e['name']} ({e.get('role') or '-'}) | PC: {e.get('pc_id')}")
            lines.append(f"Sessions: {len(e_sess)} | Active: {act_h}h | Idle: {idle_h}h | Screenshots: {len(e_shots)}")
            for s in e_sess:
                lines.append(
                    f"  - Login: {s.get('login_at')} | Logout: {s.get('logout_at') or 'Active'} ({s.get('logout_reason') or '-'})"
                )
            if e_rec:
                lines.append(
                    f"  Work: {e_rec.get('project') or '-'} | Status: {e_rec.get('status')} | Hours: {e_rec.get('work_hours')}"
                )
                lines.append(f"  Task: {e_rec.get('task') or '-'}")
            lines.append("-" * 74)
        lines.append(f"Admin: {ADMIN_EMAIL} | {ADMIN_PHONE}   Additional: {ADDITIONAL_ADMIN_EMAIL}")
        self.rep_text.delete("1.0", "end")
        self.rep_text.insert("1.0", "\n".join(lines))

    def _copy_report(self) -> None:
        txt = self.rep_text.get("1.0", "end").strip()
        if not txt:
            self._refresh_text_report()
            txt = self.rep_text.get("1.0", "end").strip()
        self.root.clipboard_clear()
        self.root.clipboard_append(txt)
        self._show_toast("Report copied to clipboard", tone="info")

    def _print_report(self) -> None:
        txt = self.rep_text.get("1.0", "end").strip()
        if not txt:
            self._refresh_text_report()
            txt = self.rep_text.get("1.0", "end").strip()
        page = (
            "<!doctype html><html><head><meta charset='utf-8'><title>TRIPOLY Report</title>"
            "<style>body{font-family:Arial,sans-serif;margin:15mm}pre{white-space:pre-wrap;font-size:10pt}</style>"
            "</head><body><h1>TRIPOLY STUDIO</h1><pre>"
            + html.escape(txt)
            + "</pre></body></html>"
        )
        target = self.app_dir / "TRIPOLY_Admin_Report_Print.html"
        target.write_text(page, encoding="utf-8")
        webbrowser.open("file:///" + str(target).replace("\\", "/"))

    def _share_whatsapp(self) -> None:
        txt = self.rep_text.get("1.0", "end").strip()
        if txt:
            webbrowser.open("https://wa.me/" + ADMIN_PHONE + "?text=" + urllib.parse.quote(txt))

    def _share_email(self) -> None:
        txt = self.rep_text.get("1.0", "end").strip()
        subj = urllib.parse.quote("TRIPOLY Daily Report - " + self.rep_date.get().strip())
        webbrowser.open("mailto:" + ";".join(REPORT_EMAILS) + "?subject=" + subj + "&body=" + urllib.parse.quote(txt))

    def _change_password(self) -> None:
        pw = simpledialog.askstring("Change Admin Password", "New password (min 8 chars):", show="*", parent=self.root)
        if not pw:
            return
        if len(pw) < 8:
            messagebox.showerror("Too Short", "Use at least 8 characters.")
            return
        try:
            self.api.change_password(pw)
            self._show_toast("Admin password updated", tone="success")
        except AdminApiError as ex:
            messagebox.showerror("Error", str(ex))


def main() -> None:
    root = tk.Tk()
    AdminApp(root)
    root.mainloop()


if __name__ == "__main__":
    main()
