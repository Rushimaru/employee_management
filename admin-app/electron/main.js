const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, dialog, ipcMain, nativeImage, shell } = require('electron');
const { exportMasterExcel, exportUserExcel } = require(
  fs.existsSync(path.join(__dirname, 'excelExport.bundle.cjs'))
    ? './excelExport.bundle.cjs'
    : './excelExport'
);

const DEFAULT_SERVER_URL = 'https://employee-api.theboxsync.com';

const thumbCache = new Map();
const MAX_THUMB_CACHE = 300;

let mainWindow = null;

function getSettingsPath() {
  return path.join(app.getPath('userData'), 'admin_settings.json');
}

function loadSettings() {
  const defaultSettings = {
    server_url: DEFAULT_SERVER_URL,
    excel_output_dir: path.join(app.getPath('userData'), 'excel'),
    admin_token: '',
  };
  try {
    const p = getSettingsPath();
    if (fs.existsSync(p)) {
      return { ...defaultSettings, ...JSON.parse(fs.readFileSync(p, 'utf8')) };
    }
  } catch {
    // Fall back cleanly
  }
  return defaultSettings;
}

function saveSettings(patch) {
  const merged = { ...loadSettings(), ...patch };
  const p = getSettingsPath();
  const json = JSON.stringify(merged, null, 2);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const tmp = `${p}.tmp`;
  fs.writeFileSync(tmp, json, 'utf8');
  try {
    fs.renameSync(tmp, p);
  } catch (err) {
    if (err && (err.code === 'EPERM' || err.code === 'EBUSY' || err.code === 'EACCES')) {
      fs.writeFileSync(p, json, 'utf8');
      try {
        if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
      } catch {
        // Ignore cleanup failure
      }
    } else {
      throw err;
    }
  }
  return merged;
}

function handleAdminUnauthorized(message = 'Session expired or signed in on another device.') {
  saveSettings({ admin_token: '' });
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('admin:session-expired', { message });
  }
}

async function apiJson(endpoint, { method = 'GET', body = null, serverUrl = null, useAuth = true } = {}) {
  const settings = loadSettings();
  const baseUrl = String(serverUrl || settings.server_url || DEFAULT_SERVER_URL).trim().replace(/\/+$/, '');
  const headers = {};
  if (useAuth && settings.admin_token) {
    headers.Authorization = `Bearer ${settings.admin_token}`;
  }
  if (body !== null) {
    headers['Content-Type'] = 'application/json';
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45000);
  try {
    const res = await fetch(`${baseUrl}${endpoint}`, {
      method,
      headers,
      body: body !== null ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    const text = await res.text();
    let data = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { detail: text };
    }
    if (!res.ok) {
      const detail = data.detail || `HTTP ${res.status}`;
      if (useAuth && res.status === 401) {
        handleAdminUnauthorized(detail);
      }
      const err = new Error(detail);
      err.status = res.status;
      throw err;
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchImageBuffer(screenshotId, timeoutMs = 25000) {
  const settings = loadSettings();
  const baseUrl = String(settings.server_url || DEFAULT_SERVER_URL).trim().replace(/\/+$/, '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${baseUrl}/api/admin/screenshots/${encodeURIComponent(screenshotId)}/image`, {
      headers: { Authorization: `Bearer ${settings.admin_token}` },
      signal: controller.signal,
    });
    if (!res.ok) {
      if (res.status === 401) {
        handleAdminUnauthorized('Session expired or signed in on another device.');
      }
      throw new Error(`HTTP ${res.status}`);
    }
    const contentType = res.headers.get('content-type') || 'image/jpeg';
    const buf = Buffer.from(await res.arrayBuffer());
    return { buf, contentType };
  } finally {
    clearTimeout(timer);
  }
}

function sanitizeFolderSegment(value, fallback = 'Unknown') {
  const cleaned = String(value || '')
    .replace(/[/\\:*?"<>|\x00-\x1f]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '');
  return cleaned || fallback;
}

function formatDateDmyFolder(workDate) {
  const m = String(workDate || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) {
    return `${m[3]}-${m[2]}-${m[1]}`;
  }
  return sanitizeFolderSegment(workDate, 'Unknown-Date');
}

function studioTodayIso() {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    const map = {};
    for (const p of parts) {
      if (p.type !== 'literal') map[p.type] = p.value;
    }
    if (map.year && map.month && map.day) {
      return `${map.year}-${map.month}-${map.day}`;
    }
  } catch {
    // Fallback to local date
  }
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function createWindow() {
  const assetsDir = path.join(__dirname, '..', 'assets');
  const iconPath = fs.existsSync(path.join(assetsDir, 'tripoly_brand_v2.ico'))
    ? path.join(assetsDir, 'tripoly_brand_v2.ico')
    : path.join(assetsDir, 'tripoly_logo_72_v2.png');

  mainWindow = new BrowserWindow({
    width: 1340,
    height: 850,
    minWidth: 1080,
    minHeight: 700,
    icon: iconPath,
    title: 'TRIPOLY Studio — Admin Console',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  if (process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
}

function registerIpcHandlers() {
  ipcMain.handle('admin:get-settings', () => loadSettings());

  ipcMain.handle('admin:save-settings', (_e, patch) => saveSettings(patch));

  ipcMain.handle('admin:check-health', async (_e, serverUrl) => {
    saveSettings({ server_url: String(serverUrl || '').trim().replace(/\/+$/, '') });
    return apiJson('/health', { serverUrl, useAuth: false });
  });

  ipcMain.handle('admin:setup', async (_e, { serverUrl, password }) => {
    const cleanUrl = String(serverUrl || '').trim().replace(/\/+$/, '');
    saveSettings({ server_url: cleanUrl });
    const res = await apiJson('/api/admin/setup', {
      method: 'POST',
      serverUrl: cleanUrl,
      useAuth: false,
      body: { password },
    });
    saveSettings({ admin_token: res.token });
    return { ok: true };
  });

  ipcMain.handle('admin:login', async (_e, { serverUrl, password }) => {
    const cleanUrl = String(serverUrl || '').trim().replace(/\/+$/, '');
    saveSettings({ server_url: cleanUrl });
    const res = await apiJson('/api/admin/login', {
      method: 'POST',
      serverUrl: cleanUrl,
      useAuth: false,
      body: { password },
    });
    saveSettings({ admin_token: res.token });
    return { ok: true };
  });

  ipcMain.handle('admin:logout', () => {
    saveSettings({ admin_token: '' });
    return { ok: true };
  });

  ipcMain.handle('admin:change-password', async (_e, newPassword) => {
    return apiJson('/api/admin/change-password', {
      method: 'POST',
      body: { new_password: newPassword },
    });
  });

  ipcMain.handle('admin:fetch-dashboard', async () => {
    const today = studioTodayIso();
    const fetchScreenshotsSafe = async () => {
      try {
        return await apiJson('/api/admin/screenshots');
      } catch (err) {
        if (err?.status === 500 || err?.name === 'AbortError') {
          return apiJson(`/api/admin/screenshots?work_date=${encodeURIComponent(today)}`);
        }
        throw err;
      }
    };
    const fetchSessionsSafe = async () => {
      try {
        return await apiJson('/api/admin/sessions');
      } catch (err) {
        if (err?.status === 500 || err?.name === 'AbortError') {
          return apiJson(`/api/admin/sessions?work_date=${encodeURIComponent(today)}`);
        }
        throw err;
      }
    };
    const [reqRes, recRes, sessRes, shotRes, policyRes] = await Promise.all([
      apiJson('/api/admin/requests'),
      apiJson('/api/admin/records'),
      fetchSessionsSafe(),
      fetchScreenshotsSafe(),
      apiJson('/api/admin/policy'),
    ]);
    return {
      employees: reqRes.employees || [],
      records: recRes.records || [],
      sessions: sessRes.sessions || [],
      screenshots: shotRes.screenshots || [],
      policy: policyRes,
    };
  });

  ipcMain.handle('admin:approve', (_e, employeeId) =>
    apiJson(`/api/admin/requests/${encodeURIComponent(employeeId)}/approve`, {
      method: 'POST',
      body: {},
    })
  );

  ipcMain.handle('admin:reject', (_e, { employeeId, mode }) =>
    apiJson(`/api/admin/requests/${encodeURIComponent(employeeId)}/reject?mode=${encodeURIComponent(mode || 'rejected')}`, {
      method: 'POST',
    })
  );

  ipcMain.handle('admin:update-employee', (_e, { employeeId, payload }) =>
    apiJson(`/api/admin/employees/${encodeURIComponent(employeeId)}`, {
      method: 'PUT',
      body: payload,
    })
  );

  ipcMain.handle('admin:upsert-record', (_e, { employeeId, payload }) =>
    apiJson(`/api/admin/records/${encodeURIComponent(employeeId)}`, {
      method: 'POST',
      body: payload,
    })
  );

  ipcMain.handle('admin:approve-record-delete', (_e, recordId) =>
    apiJson(`/api/admin/records/${encodeURIComponent(recordId)}/approve-delete`, {
      method: 'POST',
      body: {},
    })
  );

  ipcMain.handle('admin:reject-record-delete', (_e, recordId) =>
    apiJson(`/api/admin/records/${encodeURIComponent(recordId)}/reject-delete`, {
      method: 'POST',
      body: {},
    })
  );

  ipcMain.handle('admin:save-policy', (_e, policy) =>
    apiJson('/api/admin/policy', {
      method: 'PUT',
      body: policy,
    })
  );

  ipcMain.handle('admin:list-sessions', async (_e, { workDate = '', employeeId = '' } = {}) => {
    const qs = new URLSearchParams();
    if (workDate) qs.set('work_date', workDate);
    if (employeeId) qs.set('employee_id', employeeId);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    const res = await apiJson(`/api/admin/sessions${suffix}`);
    return res.sessions || [];
  });

  ipcMain.handle('admin:list-screenshots', async (_e, { workDate = '', employeeId = '' } = {}) => {
    const qs = new URLSearchParams();
    if (workDate) qs.set('work_date', workDate);
    if (employeeId) qs.set('employee_id', employeeId);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    const res = await apiJson(`/api/admin/screenshots${suffix}`);
    return res.screenshots || [];
  });

  ipcMain.handle('admin:fetch-screenshot', async (_e, screenshotId) => {
    const { buf, contentType } = await fetchImageBuffer(screenshotId);
    return `data:${contentType};base64,${buf.toString('base64')}`;
  });

  ipcMain.handle('admin:fetch-screenshot-thumb', async (_e, screenshotId) => {
    if (thumbCache.has(screenshotId)) {
      const cached = thumbCache.get(screenshotId);
      thumbCache.delete(screenshotId);
      thumbCache.set(screenshotId, cached);
      return cached;
    }
    const { buf, contentType } = await fetchImageBuffer(screenshotId, 15000);
    let dataUrl = '';
    if (!String(contentType || '').toLowerCase().includes('webp')) {
      try {
        const img = nativeImage.createFromBuffer(buf);
        if (img && !img.isEmpty()) {
          const sz = img.getSize();
          const resized = sz.width > 360 ? img.resize({ width: 360 }) : img;
          const jpg = resized.toJPEG(62);
          if (jpg && jpg.length > 0) {
            dataUrl = `data:image/jpeg;base64,${jpg.toString('base64')}`;
          }
        }
      } catch {
        // Fall back to original buffer if resize fails
      }
    }
    if (!dataUrl) {
      dataUrl = `data:${contentType};base64,${buf.toString('base64')}`;
    }
    thumbCache.set(screenshotId, dataUrl);
    if (thumbCache.size > MAX_THUMB_CACHE) {
      const oldestKey = thumbCache.keys().next().value;
      thumbCache.delete(oldestKey);
    }
    return dataUrl;
  });

  ipcMain.handle('admin:save-screenshot-copy', async (_e, { screenshotId, suggestedName }) => {
    const { buf } = await fetchImageBuffer(screenshotId);
    const res = await dialog.showSaveDialog(mainWindow, {
      defaultPath: suggestedName || `${screenshotId}.webp`,
      filters: [{ name: 'Image', extensions: ['webp', 'jpg', 'png'] }],
    });
    if (res.canceled || !res.filePath) return '';
    fs.writeFileSync(res.filePath, buf);
    return res.filePath;
  });

  ipcMain.handle('admin:delete-screenshot', (_e, screenshotId) =>
    apiJson(`/api/admin/screenshots/${encodeURIComponent(screenshotId)}`, { method: 'DELETE' })
  );

  ipcMain.handle('admin:fetch-storage-stats', async () => {
    try {
      return await apiJson('/api/admin/screenshots/storage-stats');
    } catch (err) {
      if (err?.status === 404) return null;
      throw err;
    }
  });

  ipcMain.handle('admin:bulk-delete-screenshots', async (_e, payload = {}) => {
    const { fallbackIds = [], ...apiPayload } = payload || {};
    try {
      return await apiJson('/api/admin/screenshots/bulk-delete', {
        method: 'POST',
        body: apiPayload,
      });
    } catch (err) {
      if (err?.status !== 404 || !Array.isArray(fallbackIds) || fallbackIds.length === 0) {
        throw err;
      }
      // Graceful fallback if VPS has not pulled bulk-delete route yet
      let deletedCount = 0;
      let cursor = 0;
      const workerCount = Math.min(5, fallbackIds.length);
      await Promise.all(
        Array.from({ length: workerCount }, async () => {
          while (true) {
            const idx = cursor;
            cursor += 1;
            if (idx >= fallbackIds.length) break;
            const id = fallbackIds[idx];
            try {
              await apiJson(`/api/admin/screenshots/${encodeURIComponent(id)}`, { method: 'DELETE' });
              deletedCount += 1;
            } catch {
              // Ignore individual already-deleted 404
            }
          }
        })
      );
      return { ok: true, deleted_count: deletedCount, freed_bytes: 0 };
    }
  });

  ipcMain.handle('admin:choose-screenshot-archive-dir', async () => {
    const settings = loadSettings();
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Select Folder to Save Employee Screenshots',
      defaultPath: settings.screenshot_archive_dir || settings.excel_output_dir,
      properties: ['openDirectory', 'createDirectory'],
    });
    if (res.canceled || !res.filePaths.length) return '';
    saveSettings({ screenshot_archive_dir: res.filePaths[0] });
    return res.filePaths[0];
  });

  ipcMain.handle('admin:download-screenshots-folder', async (_e, { targetDir, screenshots = [] } = {}) => {
    if (!targetDir) {
      throw new Error('Target download folder is required.');
    }
    const list = Array.isArray(screenshots) ? screenshots : [];
    fs.mkdirSync(targetDir, { recursive: true });

    const reservedPaths = new Set();
    let cursor = 0;
    let done = 0;
    let downloadedBytes = 0;
    const succeededIds = [];
    const failures = [];

    const reserveUniqueDest = (dir, baseName) => {
      const ext = path.extname(baseName) || '.jpg';
      const stem = path.basename(baseName, ext) || 'screenshot';
      let candidate = path.join(dir, `${stem}${ext}`);
      let suffix = 2;
      while (reservedPaths.has(candidate.toLowerCase()) || fs.existsSync(candidate)) {
        candidate = path.join(dir, `${stem}_${suffix}${ext}`);
        suffix += 1;
      }
      reservedPaths.add(candidate.toLowerCase());
      return candidate;
    };

    const workerCount = Math.min(5, Math.max(1, list.length));
    const workers = Array.from({ length: workerCount }, async () => {
      while (true) {
        const idx = cursor;
        cursor += 1;
        if (idx >= list.length) break;
        const sh = list[idx];
        const empFolder = sanitizeFolderSegment(sh.employee_name || sh.employee_id, 'Unknown_Employee');
        const dateFolder = formatDateDmyFolder(sh.work_date);
        const rawBase = path.basename(String(sh.rel_path || `${sh.screenshot_id}.jpg`));
        const cleanBase = sanitizeFolderSegment(rawBase, `${sh.screenshot_id}.jpg`);
        const destDir = path.join(targetDir, empFolder, dateFolder);

        try {
          const { buf } = await fetchImageBuffer(sh.screenshot_id, 30000);
          if (!buf || buf.length === 0) {
            throw new Error('Empty image buffer');
          }
          fs.mkdirSync(destDir, { recursive: true });
          const destPath = reserveUniqueDest(destDir, cleanBase);
          fs.writeFileSync(destPath, buf);
          downloadedBytes += buf.length;
          succeededIds.push(sh.screenshot_id);
        } catch (err) {
          failures.push({
            screenshot_id: sh.screenshot_id,
            error: err?.message || 'Download failed',
          });
        } finally {
          done += 1;
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('admin:download-progress', {
              done,
              total: list.length,
              downloaded: succeededIds.length,
              failed: failures.length,
              downloadedBytes,
              currentLabel: `${empFolder}/${dateFolder}/${cleanBase}`,
            });
          }
        }
      }
    });

    await Promise.all(workers);
    return {
      ok: failures.length === 0,
      targetDir,
      total: list.length,
      downloaded: succeededIds.length,
      failed: failures.length,
      downloadedBytes,
      succeededIds,
      failures,
    };
  });

  ipcMain.handle('admin:choose-excel-dir', async () => {
    const settings = loadSettings();
    const res = await dialog.showOpenDialog(mainWindow, {
      defaultPath: settings.excel_output_dir,
      properties: ['openDirectory', 'createDirectory'],
    });
    if (res.canceled || !res.filePaths.length) return settings.excel_output_dir;
    saveSettings({ excel_output_dir: res.filePaths[0] });
    return res.filePaths[0];
  });

  ipcMain.handle('admin:open-excel-dir', async () => {
    const dir = loadSettings().excel_output_dir || path.join(app.getPath('userData'), 'excel');
    fs.mkdirSync(dir, { recursive: true });
    await shell.openPath(dir);
    return dir;
  });

  ipcMain.handle('admin:generate-excel', async () => {
    const bundle = await apiJson('/api/admin/export-bundle');
    const dir = loadSettings().excel_output_dir || path.join(app.getPath('userData'), 'excel');
    return exportMasterExcel(bundle, dir);
  });

  ipcMain.handle('admin:generate-employee-excel', async (_e, { employeeId, employeeName } = {}) => {
    const qs = employeeId ? `?employee_id=${encodeURIComponent(employeeId)}` : '';
    const bundle = await apiJson(`/api/admin/export-bundle${qs}`);
    const dir = loadSettings().excel_output_dir || path.join(app.getPath('userData'), 'excel');
    const emp = (bundle.employees || []).find((e) => e.employee_id === employeeId);
    const username = emp?.name || employeeName || 'employee';
    const filePath = await exportUserExcel({
      username,
      sessions: bundle.sessions || [],
      workRecords: bundle.work_records || [],
      screenshots: bundle.screenshots || [],
      excelDir: dir,
    });
    return { filePath };
  });

  ipcMain.handle('admin:open-path', (_e, targetPath) => {
    if (targetPath && fs.existsSync(targetPath)) {
      return shell.openPath(targetPath);
    }
    return '';
  });

  ipcMain.handle('admin:print-report', async (_e, htmlContent) => {
    const target = path.join(app.getPath('userData'), 'TRIPOLY_Admin_Report_Print.html');
    fs.writeFileSync(target, htmlContent, 'utf8');
    await shell.openPath(target);
    return target;
  });

  ipcMain.handle('admin:open-external', (_e, url) => shell.openExternal(url));
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    registerIpcHandlers();
    createWindow();
  });

  app.on('window-all-closed', () => {
    app.quit();
  });
}
