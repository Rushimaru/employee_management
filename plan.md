# TRIPOLY Employee & Admin Software — Architecture & Implementation Plan

## 1. Goals & Core Requirements

1. **No CMD / Terminal Window Dependency**
   - Eliminate the issue where closing CMD closes the application.
   - Launch via `pythonw.exe` in development and package both desktop applications as standalone Windows GUI executables (`TRIPOLY_Admin.exe` and `TRIPOLY_Employee.exe`) using **PyInstaller (`--windowed --noconsole`)**.
2. **Two Separate Windows Apps + VPS HTTPS Backend (FastAPI + MongoDB)**
   - **Employee Software (`TRIPOLY_Employee.exe`)**: Transparent desktop + System Tray client installed on employee workstations.
   - **Admin Software (`TRIPOLY_Admin.exe`)**: Separate management dashboard on the Admin workstation to approve devices, manage employees, configure idle/screenshot policies, view/add employee records, review screenshots, and export Excel reports.
   - **VPS Backend (`TRIPOLY_Server`)**: FastAPI REST API behind **Nginx/Caddy (HTTPS)** talking to **MongoDB** bound to `127.0.0.1` on the VPS (desktop `.exe` files never connect directly to MongoDB or embed DB credentials).
3. **PC ID Enrollment & Admin Approval Workflow**
   - On first launch, the employee enters their **Name** (and optional designation).
   - The app automatically fetches their **PC ID**, **Computer Name (Hostname)**, and **IPv4 Address**, and submits an **Access Request**.
   - On the Admin panel, the Admin reviews the pending request and clicks **Approve** (or **Reject / Revoke**).
   - Once approved, on every future PC startup/app launch, the Employee app automatically loads the saved **Name**, **PC ID**, and current **IPv4** without requiring daily re-entry.
4. **Admin-Configurable Idle Time & Screenshot Interval**
   - Admin can configure **Global Default** and **Per-Employee Override** policies directly in `TRIPOLY_Admin.exe`:
     - **Idle Threshold** (e.g., `60` seconds, `180` seconds, `300` seconds)
     - **Screenshot Capture Interval** (e.g., `5`, `10`, `15`, `30` minutes, or disabled)
     - **Shift Cutoff Time** & **Pause-capture-when-idle** toggle
   - Employee clients automatically fetch and apply policy updates on login and during periodic syncs (using cached local policy when offline).
5. **Transparent Background Operation & Reliable Shutdown Logout Tracking**
   - Visible **System Tray icon** showing live status (`Pending Approval`, `Active`, `Idle`, `Offline — Queued`, `Logged Out`) and clear monitoring disclosure notice on enrollment/login.
   - Closing the main window (`X`) minimizes to the System Tray instead of logging out.
   - **PC Shutdown / Restart / Logoff** is captured via Windows session notifications (`WM_QUERYENDSESSION` / `WM_ENDSESSION`) plus a periodic local heartbeat (`last_seen_at`), ensuring accurate logout timestamps even on unexpected power loss.
6. **Offline-First Local SQLite Queue + Automatic MongoDB Sync**
   - When a PC is offline, all sessions, active/idle seconds, daily work records, and screenshots are saved locally in SQLite (`sync_queue`).
   - When internet/VPS connectivity returns, a background sync worker uploads all queued records and screenshots automatically and idempotently to the VPS API → MongoDB.
7. **Structured Folder Layout for Screenshots & Excel**
   - **Screenshots:** `screenshot/<username>/` (e.g., `screenshot/Rahul_Patel/2026-11-27_14-30-00.jpg`).
   - **Per-User Excel Exports:** `excel/screenshots.<username>.xlsx` (plus master `TRIPOLY_Master_Report.xlsx`).

---

## 2. System Architecture

```text
+-----------------------------------+        HTTPS (TLS) REST API        +-----------------------------------------+
|   Employee PC(s)                  |  <------------------------------>  |   VPS Host (Linux)                      |
|   TRIPOLY_Employee.exe            |     (Device Bearer Token Auth)     |   Nginx/Caddy (HTTPS :443)              |
|                                   |                                    |        |                                |
|  - Visible System Tray + GUI      |                                    |        v                                |
|  - PC ID + IP Auto-Detection      |                                    |   FastAPI / Uvicorn (127.0.0.1:8000)    |
|  - Local SQLite + sync_queue      |                                    |        |                  |             |
|  - Dynamic Policy Cache           |                                    |        v                  v             |
|  - Activity & Idle Tracker        |                                    |   MongoDB (127.0.0.1)  VPS Disk Storage |
|  - Shutdown Logout Hook           |                                    |   (Metadata & Logs)    screenshot/      |
|  - Scheduled Screenshot Capture   |                                    |                        <username>/*.jpg |
+-----------------------------------+                                    +-----------------------------------------+
                                                                                              ^
                                                                                              | HTTPS (Admin JWT/Token)
                                                                                              v
                                                                         +-----------------------------------------+
                                                                         |   Admin PC                              |
                                                                         |   TRIPOLY_Admin.exe                     |
                                                                         |                                         |
                                                                         |  - Approve/Reject PC Requests           |
                                                                         |  - Set Idle & Screenshot Policies       |
                                                                         |  - View & Add Employee Data             |
                                                                         |  - Login/Logout/Shutdown & Idle Logs    |
                                                                         |  - Screenshot Gallery & Excel Export    |
                                                                         +-----------------------------------------+
```

### Proposed Codebase Structure

```text
Employee_Management/
├── tripoly_core/
│   ├── __init__.py
│   ├── config.py          # App paths, VPS server URL config, local device profile
│   ├── device_id.py       # Stable Windows PC ID (MachineGuid + UUID fallback), hostname, IPv4
│   ├── security.py        # PBKDF2 password hashing, HMAC/token helpers
│   ├── local_db.py        # Employee local SQLite schema, cached policy, sync_queue
│   ├── idle_tracker.py    # Win32 GetLastInputInfo active/idle tracking + shutdown hook
│   └── excel_sync.py      # Master & per-user Excel export (screenshots.<username>.xlsx)
├── server/
│   ├── main.py            # FastAPI entrypoint, health check, CORS/middleware
│   ├── config.py          # Env settings (MONGO_URI, JWT_SECRET, STORAGE_ROOT)
│   ├── db.py              # MongoDB client & unique index initialization
│   ├── auth.py            # Admin auth & per-device token verification
│   ├── models.py          # Pydantic schemas (enrollment, policy, sessions, records, sync)
│   ├── routes_employee.py # /enroll, /status, /policy, /sync, /screenshots/upload
│   ├── routes_admin.py    # /admin/requests, /admin/policy, /admin/employees, /admin/records, /admin/screenshots
│   └── requirements.txt   # fastapi, uvicorn, pymongo, python-multipart, pydantic-settings
├── employee_app/
│   ├── main.py            # Employee GUI + System Tray (pystray) + Startup registration
│   ├── api_client.py      # HTTPS client for VPS API
│   ├── sync_worker.py     # Background connectivity check, policy refresh & queue uploader
│   └── screenshotter.py   # Policy-driven transparent screenshot capture (mss/Pillow)
├── admin_app/
│   ├── main.py            # Standalone Admin GUI (approvals, policies, user data, gallery, Excel)
│   └── api_client.py      # Admin HTTPS client + local Excel/screenshot cache download
├── deploy/
│   ├── tripoly-server.service  # systemd unit for FastAPI/Uvicorn on VPS
│   ├── nginx-tripoly.conf      # HTTPS reverse proxy config
│   └── .env.example            # VPS environment variables template
├── packaging/
│   ├── build_exes.ps1     # PyInstaller build scripts (--windowed --noconsole)
│   └── installer.iss      # Optional Inno Setup script for Windows installers
├── Run_TRIPOLY_Admin.bat  # Dev launcher using pythonw.exe (no blocking CMD)
├── Run_TRIPOLY_Employee.bat
└── plan.md
```

---

## 3. Detailed Feature Specifications

### Phase 1: PC ID Enrollment, Approval & Dynamic Policy Sync

1. **How `PC ID` is Computed (`tripoly_core/device_id.py`)**
   - Read Windows `HKLM\SOFTWARE\Microsoft\Cryptography\MachineGuid` (stable across reboots and DHCP IP changes).
   - Format into a readable identifier (e.g., `PC-<12-char-uppercase-hex>`) and persist the enrollment profile in `%LOCALAPPDATA%\TRIPOLY\device_profile.json`.
   - Capture `hostname` (`socket.gethostname()`) and current `ipv4` (`local_ipv4()`).
2. **First-Time Employee Onboarding**
   - Employee opens `TRIPOLY_Employee.exe`, enters their **Name** (and optional designation), sees their auto-filled **PC ID**, **Hostname**, and **IP**, reads the clear **Monitoring & Activity Notice**, and clicks **Request Access**.
   - Request is stored locally (`status = 'pending'`) and sent to `POST /api/employee/enroll` (or queued if offline).
3. **Admin Approval & Policy Assignment (`TRIPOLY_Admin.exe`)**
   - Admin opens **Pending Access Requests** (`Employee Name | PC ID | Hostname | IP | Requested At`).
   - Clicking **Approve** creates/updates the employee in MongoDB, issues a secure `device_token` (stored hashed in MongoDB), and applies default or custom **idle threshold** and **screenshot interval** settings.
4. **Daily Auto-Recognition on Startup**
   - On every startup, `TRIPOLY_Employee.exe` loads the saved **Name**, **PC ID**, and `device_token`, fetches the current **IPv4**, validates approval & fetches the latest **policy** via `GET /api/employee/policy` (falling back to cached policy in SQLite if offline).

---

### Phase 2: MongoDB Collections & Local SQLite Offline Queue

#### Central MongoDB Collections (on VPS)

1. **`settings`** (`_id: "global_policy"`)
   - `idle_threshold_seconds` (default `60`)
   - `screenshot_interval_minutes` (default `10`, `0` = disabled)
   - `pause_screenshots_when_idle` (default `true`)
   - `shift_cutoff_time` (e.g., `"19:00"`)
   - `updated_at`
2. **`employees`** (Unique index on `name`, `pc_id`)
   - `employee_id` (UUID), `name`, `role`, `pc_id`, `hostname`, `last_ip`, `approval_status` (`pending` | `approved` | `rejected` | `disabled`), `device_token_hash`, `policy_override` (`null` or `{idle_threshold_seconds, screenshot_interval_minutes}`), `created_at`, `approved_at`.
3. **`sessions`** (Unique index on `session_id`)
   - `session_id` (UUID), `employee_id`, `employee_name`, `pc_id`, `ip`, `work_date`, `login_at`, `last_seen_at`, `logout_at`, `logout_reason` (`shutdown` | `logoff` | `manual_logout` | `recovered_power_loss`), `active_seconds`, `idle_seconds`.
4. **`activity_daily`** (Unique compound index on `(employee_id, work_date)`)
   - `employee_id`, `employee_name`, `work_date`, `active_seconds`, `idle_seconds`, `updated_at`.
5. **`work_records`** (Unique index on `record_id` and `(employee_id, work_date)`)
   - `record_id` (UUID), `employee_id`, `employee_name`, `work_date`, `project`, `office_in`, `desktop_in`, `system_out`, `break_hours`, `work_hours`, `status`, `quality`, `productivity`, `task`, `remarks`, `updated_by` (`employee` | `admin`), `updated_at`.
6. **`work_screenshots`** (Unique index on `screenshot_id`)
   - `screenshot_id` (UUID), `employee_id`, `employee_name`, `work_date`, `project`, `source` (`auto` | `manual`), `rel_path` (`screenshot/<username>/<filename>.jpg`), `captured_at`, `note`.

#### Local SQLite on Employee PCs (`local_db.py`)
- Mirrors `cached_policy`, `sessions`, `activity_daily`, `work_records`, `work_screenshots`, and `sync_queue`.
- Every write commits to SQLite first, then `sync_worker.py` pushes queued items to the VPS API using idempotent UUID upserts (`update_one(..., upsert=True)`) so offline periods sync cleanly with zero duplicates.

---

### Phase 3: Activity, Dynamic Idle Time & Shutdown Logout Tracking

1. **Transparent System Tray & Window Behavior**
   - `TRIPOLY_Employee.exe` runs a visible **System Tray icon** (`pystray`) displaying live status, policy info (e.g., idle threshold & capture interval), and pending offline queue count.
   - Clicking `X` on the window hides to the System Tray without ending the session.
   - Tray menu: `Open Workboard`, `My Hours & Screenshots`, `Sync Now`, `Logout`.
2. **Dynamic Active vs. Idle Time (`idle_tracker.py`)**
   - Reads the active policy's `idle_threshold_seconds` (global or employee override).
   - Polls Win32 `GetLastInputInfo` every 1 second:
     - When `system_idle_seconds() >= idle_threshold_seconds` (including right after PC startup if the user hasn't interacted yet), time accumulates into **`idle_seconds`**.
     - Otherwise, time accumulates into **`active_seconds`**.
   - Persists `last_seen_at`, `active_seconds`, and `idle_seconds` locally every 15 seconds and syncs periodic heartbeats to VPS when online.
3. **PC Shutdown / Restart / Logoff Capture**
   - Hooks Windows `WM_QUERYENDSESSION` and `WM_ENDSESSION` + `SetConsoleCtrlHandler` + `atexit`.
   - On Windows shutdown/logoff:
     1. Immediately writes `logout_at = now()`, `logout_reason = 'shutdown'` (or `'logoff'`) to local SQLite.
     2. Attempts a fast (1.5s timeout) `POST /api/employee/sync`; if the network already dropped, the closed session stays in `sync_queue` and uploads on next boot.
   - **Power-Loss Recovery:** On next startup, any open session (`logout_at IS NULL`) is automatically closed using its saved `last_seen_at` (`logout_reason = 'recovered_power_loss'`) and queued for sync.

---

### Phase 4: Admin-Configurable Screenshots & Structured Folders

1. **Dynamic Screenshot Capture (`screenshotter.py`)**
   - Reads `screenshot_interval_minutes` and `pause_screenshots_when_idle` from the synced policy.
   - If `screenshot_interval_minutes > 0` and the employee session is approved & active (and not idle if `pause_screenshots_when_idle` is enabled), captures screen via `mss` / `Pillow` as compressed JPEG (`quality=75`).
   - When the Admin updates the interval in `TRIPOLY_Admin.exe`, the Employee app applies the new timer automatically on its next sync cycle (no app restart needed).
2. **Folder Layout**
   - **Local cache & VPS storage:** `screenshot/<sanitized_username>/<YYYY-MM-DD_HH-MM-SS>.jpg`
   - **Excel exports (`excel_sync.py`):**
     - Per-user workbook: `excel/screenshots.<sanitized_username>.xlsx` (containing `Sessions (Login-Logout)`, `Daily Work`, and `Screenshots` sheets).
     - Master workbook: `excel/TRIPOLY_Master_Report.xlsx`.

---

### Phase 5: Separate Admin Application (`TRIPOLY_Admin.exe`)

- Dedicated GUI application connecting to the VPS HTTPS API (no employee tracking or lock screen inside Admin).
- **Views & Controls:**
  1. **Pending Approvals & Devices:** Approve/Reject `(Name, PC ID, Hostname, IP)` requests, revoke or reset PC IDs.
  2. **Tracking Policy Settings (Global & Per-Employee):**
     - Set **Global Idle Threshold** (seconds/minutes) and **Global Screenshot Interval** (minutes, or `0` to disable).
     - Optional **Per-Employee Overrides** for specific roles/employees.
     - Changes save to MongoDB `settings` / `employees` and propagate automatically to Employee clients.
  3. **Employee Directory & Daily Work Editor:** View all employees and **add or edit** employee daily work entries, remarks, quality/productivity scores, and attendance records (`updated_by = 'admin'`).
  4. **Attendance & Idle Logs:** Filter by date/employee to view `Login Time`, `Shutdown/Logout Time`, `Logout Reason`, `Active Hours`, `Idle Hours`.
  5. **Screenshot Gallery (`screenshot/<username>/`):** Fetch thumbnails and full-size images securely from VPS, print A4 reports, or delete invalid screenshots.
  6. **Excel Generator:** One-click refresh of `excel/screenshots.<username>.xlsx` and `TRIPOLY_Master_Report.xlsx` from live VPS data.

---

## 4. Packaging, VPS Setup & Eliminating the CMD Window

1. **Dev Launchers (no blocking CMD):**
   - `Run_TRIPOLY_Admin.bat` and `Run_TRIPOLY_Employee.bat` launch via `start "" pythonw.exe ...` so no terminal window stays open.
2. **Standalone Windows Executables (`packaging/build_exes.ps1`):**
   - `pyinstaller --noconsole --onefile --name TRIPOLY_Employee employee_app/main.py`
   - `pyinstaller --noconsole --onefile --name TRIPOLY_Admin admin_app/main.py`
3. **Standard Windows Startup Shortcut (Transparent):**
   - Installer/settings creates a standard Startup shortcut (`%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\TRIPOLY Employee.lnk`) + Start Menu entry so `TRIPOLY_Employee.exe` opens visibly in the System Tray on boot.
4. **VPS Deployment (`deploy/`):**
   - MongoDB bound strictly to `127.0.0.1:27017` with authentication enabled.
   - `FastAPI + Uvicorn` managed by `systemd` (`tripoly-server.service`).
   - `Nginx` or `Caddy` reverse proxy terminating TLS (HTTPS) on port `443` with `client_max_body_size` configured for screenshot uploads.

---

## 5. Verification & Testing Plan

1. **No-Console Test:** Launch `TRIPOLY_Employee.exe` and `TRIPOLY_Admin.exe` from Explorer/Start Menu; verify no CMD window opens or terminates the GUI.
2. **PC ID Enrollment & Approval Test:**
   - Start `TRIPOLY_Employee.exe` on a fresh machine, enter Name, confirm PC ID & IP auto-populate, and submit.
   - Approve in `TRIPOLY_Admin.exe`; restart Employee app and verify Name, PC ID, and IP load automatically.
3. **Dynamic Admin Policy Test:**
   - Change idle threshold (e.g., `60s` → `30s`) and screenshot interval (e.g., `15m` → `2m`) in `TRIPOLY_Admin.exe`; confirm `TRIPOLY_Employee.exe` picks up the new policy on sync without restarting.
4. **Offline Queue & MongoDB Sync Test:**
   - Disconnect Employee PC from internet; record login, idle time, work entry, and screenshots locally (`sync_queue`).
   - Reconnect internet; verify all records and `screenshot/<username>/` images upload to VPS/MongoDB once without duplicates.
5. **Shutdown Logout & Excel Export Test:**
   - Leave PC idle past threshold, then shut down/restart Windows.
   - Confirm `logout_at` and `logout_reason = 'shutdown'` plus `idle_seconds` appear in Admin and export cleanly to `excel/screenshots.<username>.xlsx`.
