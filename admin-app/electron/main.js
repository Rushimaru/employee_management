const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const { exportMasterExcel, exportUserExcel } = require(
  fs.existsSync(path.join(__dirname, 'excelExport.bundle.cjs'))
    ? './excelExport.bundle.cjs'
    : './excelExport'
);

const DEFAULT_SERVER_URL = 'https://employee-api.theboxsync.com';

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
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const tmp = `${p}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(merged, null, 2), 'utf8');
  fs.renameSync(tmp, p);
  return merged;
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
  const timer = setTimeout(() => controller.abort(), 15000);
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
      const err = new Error(data.detail || `HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchImageBuffer(screenshotId) {
  const settings = loadSettings();
  const baseUrl = String(settings.server_url || DEFAULT_SERVER_URL).trim().replace(/\/+$/, '');
  const res = await fetch(`${baseUrl}/api/admin/screenshots/${encodeURIComponent(screenshotId)}/image`, {
    headers: { Authorization: `Bearer ${settings.admin_token}` },
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const contentType = res.headers.get('content-type') || 'image/jpeg';
  const buf = Buffer.from(await res.arrayBuffer());
  return { buf, contentType };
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
    const [reqRes, recRes, sessRes, shotRes, policyRes] = await Promise.all([
      apiJson('/api/admin/requests'),
      apiJson('/api/admin/records'),
      apiJson('/api/admin/sessions'),
      apiJson('/api/admin/screenshots'),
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

  ipcMain.handle('admin:save-screenshot-copy', async (_e, { screenshotId, suggestedName }) => {
    const { buf } = await fetchImageBuffer(screenshotId);
    const res = await dialog.showSaveDialog(mainWindow, {
      defaultPath: suggestedName || `${screenshotId}.jpg`,
      filters: [{ name: 'Image', extensions: ['jpg', 'png'] }],
    });
    if (res.canceled || !res.filePath) return '';
    fs.writeFileSync(res.filePath, buf);
    return res.filePath;
  });

  ipcMain.handle('admin:delete-screenshot', (_e, screenshotId) =>
    apiJson(`/api/admin/screenshots/${encodeURIComponent(screenshotId)}`, { method: 'DELETE' })
  );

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
