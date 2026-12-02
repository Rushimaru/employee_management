# TRIPOLY Employee & Admin Management (100% JavaScript)

Full-stack JavaScript architecture:
- **`server/`** — Node.js + Express + MongoDB REST API (managed by `pm2` behind Nginx HTTPS)
- **`employee-app/`** — Electron + React desktop client for Employee workstations (`.exe`)
- **`admin-app/`** — Electron + React desktop console for Admin management (`.exe`)

---

## 1. VPS Backend (`server/`)

- **Start / Restart with PM2:**
  ```bash
  cd /var/www/employee_management/server
  npm install
  pm2 start src/index.js --name employee-api --cwd /var/www/employee_management/server
  pm2 save
  ```
- **Run API Tests:**
  ```bash
  cd /var/www/employee_management/server
  npm test
  ```
- **Environment:** Reads `.env` from `server/.env`, repo root `.env`, or `/opt/tripoly/.env`.

---

## 2. Windows Desktop Apps (`employee-app/` & `admin-app/`)

On your Windows PC (Node.js 18+ required):

### Employee App
```powershell
cd employee-app
npm install
npm run dev      # Run Vite + Electron in development
npm run dist     # Build Windows installer & portable .exe into employee-app/dist-electron/
```

### Admin App
```powershell
cd admin-app
npm install
npm run dev      # Run Vite + Electron in development
npm run dist     # Build Windows installer & portable .exe into admin-app/dist-electron/
```

Both apps default to `https://employee-api.theboxsync.com`.
