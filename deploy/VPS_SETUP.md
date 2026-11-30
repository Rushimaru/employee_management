# TRIPOLY VPS + MongoDB Atlas Deployment Guide

Target VPS:
- **Hostname:** `srv1094134.hstgr.cloud`
- **Public IP:** `72.60.222.55`
- **Database:** MongoDB Atlas (`cluster0.josh8xq.mongodb.net`)

---

## Step 1: Configure MongoDB Atlas Network Access & Password

1. In **MongoDB Atlas** → **Security** → **Network Access** → **+ Add IP Address**:
   - Add your VPS IP: `72.60.222.55/32` (Description: `Hostinger VPS`) and click **Confirm**.
   - *(Right now only your local IP is whitelisted; without adding `72.60.222.55/32`, the VPS cannot reach MongoDB Atlas.)*
2. **Important Security Step:** In **Database Access**, edit `rushimaru96_db_user` and rotate/generate a fresh password (since the initial password was visible in screenshots). Keep the new password handy for Step 4.

---

## Step 2: Upload Project Files from Windows to VPS

Open PowerShell in `d:\Rushi\Software\Employee_Management` on your Windows PC and upload `tripoly_core/`, `server/`, and `deploy/`:

```powershell
ssh root@72.60.222.55 "mkdir -p /opt/tripoly /var/lib/tripoly_data"
scp -r tripoly_core server deploy root@72.60.222.55:/opt/tripoly/
```

---

## Step 3: Install System Packages & Python Environment on VPS

SSH into your VPS (`ssh root@72.60.222.55`) and run:

```bash
apt update && apt install -y python3 python3-venv python3-pip nginx certbot python3-certbot-nginx ufw

# Create dedicated non-root service user
id -u tripoly >/dev/null 2>&1 || useradd --system --home /opt/tripoly --shell /usr/sbin/nologin tripoly
chown -R tripoly:tripoly /opt/tripoly /var/lib/tripoly_data

# Create Python virtual environment and install FastAPI + PyMongo[srv]
python3 -m venv /opt/tripoly/venv
/opt/tripoly/venv/bin/pip install --upgrade pip
/opt/tripoly/venv/bin/pip install -r /opt/tripoly/server/requirements.txt
```

---

## Step 4: Create `/opt/tripoly/.env` (Database Connection & Secret)

On the VPS, generate a JWT secret and create `/opt/tripoly/.env`:

```bash
SECRET=$(openssl rand -hex 32)
cat <<EOF > /opt/tripoly/.env
TRIPOLY_MONGO_URI=mongodb+srv://rushimaru96_db_user:YOUR_NEW_ATLAS_PASSWORD@cluster0.josh8xq.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0
TRIPOLY_MONGO_DB=tripoly_studio
TRIPOLY_SECRET_KEY=$SECRET
TRIPOLY_SERVER_STORAGE=/var/lib/tripoly_data
EOF

chown tripoly:tripoly /opt/tripoly/.env
chmod 600 /opt/tripoly/.env
```

> If your Atlas password contains special characters (`@`, `:`, `/`, `#`, `%`), URL-encode them first.

---

## Step 5: Test Database Connection & FastAPI Before Systemd

Run a quick check on the VPS to verify MongoDB Atlas connects and FastAPI boots cleanly:

```bash
cd /opt/tripoly
sudo -u tripoly /opt/tripoly/venv/bin/python -c "from server.config import ServerConfig; from server.db import MongoDatabase; c=ServerConfig.from_env(); db=MongoDatabase(c.mongo_uri, c.mongo_db); print('MONGO_PING:', db.client.admin.command('ping'))"
```

Expected output: `MONGO_PING: {'ok': 1.0}`.

---

## Step 6: Start Backend Service (`systemd`) & Nginx Proxy

```bash
cp /opt/tripoly/deploy/tripoly-server.service /etc/systemd/system/tripoly-server.service
systemctl daemon-reload
systemctl enable --now tripoly-server
systemctl status tripoly-server --no-pager

# Configure Nginx reverse proxy
cp /opt/tripoly/deploy/nginx-tripoly.conf /etc/nginx/sites-available/tripoly
ln -sf /etc/nginx/sites-available/tripoly /etc/nginx/sites-enabled/tripoly
rm -f /etc/nginx/sites-enabled/default
nginx -t && systemctl reload nginx

# Firewall: allow SSH, HTTP, HTTPS (do NOT expose port 8000 directly)
ufw allow OpenSSH
ufw allow 'Nginx Full'
ufw --force enable
```

Verify from the VPS (and from your browser):
```bash
curl http://srv1094134.hstgr.cloud/health
```
Expected response: `{"status":"ok","admin_configured":false}`

### Enable HTTPS (TLS Certificate)
Point a domain (or use `srv1094134.hstgr.cloud` if Certbot supports it; otherwise point an A-record subdomain like `api.tripolystudio.com` → `72.60.222.55`), update `server_name` in `/etc/nginx/sites-available/tripoly`, and run:

```bash
certbot --nginx -d api.tripolystudio.com
```

---

## Step 7: Connect Desktop Apps (`Admin` & `Employee`)

1. Run `Run_TRIPOLY_Admin.bat` (or `TRIPOLY_Admin.exe`).
   - Enter VPS URL: `https://api.tripolystudio.com` (or `http://srv1094134.hstgr.cloud` before HTTPS).
   - Create your Admin password (first-time setup).
   - Configure **Idle Threshold** and **Screenshot Interval** in Tab 3.
2. Run `Run_TRIPOLY_Employee.bat` (or `TRIPOLY_Employee.exe`) on employee PCs.
   - Enter Employee Name + same VPS URL; PC ID & IP fill automatically.
   - Click **Submit Access Request**, then approve it in **Tab 1** of the Admin app.
