const { execFile } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  app,
  BrowserWindow,
  Menu,
  Tray,
  desktopCapturer,
  dialog,
  ipcMain,
  nativeImage,
  powerMonitor,
  screen,
  shell,
} = require('electron');
const {
  formatDurationHms,
  getStudioTimeZone,
  getTrustedClockOffsetMs,
  getTrustedParts,
  isClockAnchored,
  nowIsoSeconds,
  sanitizeUsername,
  setTrustedClockAnchor,
  setTrustedFloorMs,
  todayDateStr,
} = require('./constants');
const { getDeviceIdentity } = require('./deviceId');
const { exportUserExcel } = require(
  fs.existsSync(path.join(__dirname, 'excelExport.bundle.cjs'))
    ? './excelExport.bundle.cjs'
    : './excelExport'
);
const { LocalEmployeeStore } = require('./localStore');

let mainWindow = null;
let tray = null;
let store = null;
let identity = null;
let isQuitting = false;

let activeProject = '';
let activityTimer = null;
let syncTimer = null;
let pendingPollTimer = null;
let activeSyncPromise = null;
let onlineState = true;
let lastSyncAt = '';
let lastCaptureHrNs = null;
let lastCaptureLabel = '-';

let currentSession = null;
let dailyActivity = null;
let currentTrackerState = 'Idle';
let tickPersistCounter = 0;
let sessionStartHrNs = null;
let sessionClockCalibrated = false;
let lastPersistedFloorMs = 0;

let lastCpuSample = null;
let cpuSamples = [];
let lastCpuPct = 0;

const NVIDIA_SMI_PATH = [
  'C:\\Windows\\System32\\nvidia-smi.exe',
  'C:\\Program Files\\NVIDIA Corporation\\NVSMI\\nvidia-smi.exe',
].find((p) => fs.existsSync(p)) || '';
let gpuSamples = [];
let lastGpuPct = null;
let lastGpuCheckMs = 0;
let gpuCheckInFlight = false;

function readCpuTimesAggregate() {
  const cpus = os.cpus() || [];
  let idle = 0;
  let total = 0;
  for (const c of cpus) {
    const t = c.times || {};
    const cpuTotal = (t.user || 0) + (t.nice || 0) + (t.sys || 0) + (t.idle || 0) + (t.irq || 0);
    idle += t.idle || 0;
    total += cpuTotal;
  }
  return { idle, total };
}

function sampleSystemCpuPct() {
  const cur = readCpuTimesAggregate();
  if (!lastCpuSample) {
    lastCpuSample = cur;
    return lastCpuPct;
  }
  const totalDelta = cur.total - lastCpuSample.total;
  const idleDelta = cur.idle - lastCpuSample.idle;
  lastCpuSample = cur;
  if (totalDelta > 0) {
    const pct = Math.max(0, Math.min(100, Math.round(((totalDelta - idleDelta) / totalDelta) * 100)));
    cpuSamples.push(pct);
    if (cpuSamples.length > 5) cpuSamples.shift();
    lastCpuPct = Math.round(cpuSamples.reduce((a, b) => a + b, 0) / cpuSamples.length);
  }
  return lastCpuPct;
}

function sampleNvidiaGpuPctAsync() {
  if (!NVIDIA_SMI_PATH || gpuCheckInFlight) return;
  const nowMs = Date.now();
  if (nowMs - lastGpuCheckMs < 4000) return;
  lastGpuCheckMs = nowMs;
  gpuCheckInFlight = true;
  execFile(
    NVIDIA_SMI_PATH,
    ['--query-gpu=utilization.gpu', '--format=csv,noheader,nounits'],
    { timeout: 1500, windowsHide: true },
    (err, stdout) => {
      gpuCheckInFlight = false;
      if (err || !stdout) return;
      const vals = String(stdout)
        .split(/\r?\n/)
        .map((line) => Number.parseFloat(line.trim()))
        .filter((n) => Number.isFinite(n));
      if (!vals.length) return;
      const maxGpu = Math.max(0, Math.min(100, Math.round(Math.max(...vals))));
      gpuSamples.push(maxGpu);
      if (gpuSamples.length > 3) gpuSamples.shift();
      lastGpuPct = Math.round(gpuSamples.reduce((a, b) => a + b, 0) / gpuSamples.length);
    }
  );
}

function isAutoRenderActive(policy) {
  const threshold = Math.max(20, Math.min(95, Number(policy?.render_cpu_threshold || 60)));
  const cpuRendering = lastCpuPct >= threshold;
  const gpuRendering = lastGpuPct !== null && lastGpuPct >= threshold;
  return cpuRendering || gpuRendering;
}

function parseTimeMinutes(hhmm) {
  const m = String(hhmm || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (!Number.isInteger(h) || !Number.isInteger(min) || h < 0 || h > 23 || min < 0 || min > 59) {
    return null;
  }
  return h * 60 + min;
}

function isNowInLunchWindow(policy) {
  const startM = parseTimeMinutes(policy?.lunch_start_time || '13:30');
  const endM = parseTimeMinutes(policy?.lunch_end_time || '14:30');
  if (startM === null || endM === null || startM === endM) return false;
  const { hourNum, minuteNum } = getTrustedParts();
  const curM = hourNum * 60 + minuteNum;
  if (startM < endM) {
    return curM >= startM && curM < endM;
  }
  return curM >= startM || curM < endM;
}

function applyTrustedServerTime(serverMs, serverTz = '') {
  const num = Number(serverMs || 0);
  if (!Number.isFinite(num) || num <= 1700000000000) return;

  setTrustedClockAnchor(num, serverTz);
  if (store && Math.abs(num - lastPersistedFloorMs) >= 30000) {
    lastPersistedFloorMs = num;
    store.saveSettings({ last_trusted_ms: Math.round(num) });
  }

  // If session began offline with a tampered PC clock, repair login_at & work_date monotonically
  if (currentSession && sessionStartHrNs !== null && !sessionClockCalibrated) {
    const elapsedSinceStartMs = Math.max(0, Number(process.hrtime.bigint() - sessionStartHrNs) / 1e6);
    const trueStartMs = Math.round(num - elapsedSinceStartMs);
    const trueLoginAt = nowIsoSeconds(trueStartMs);
    const trueWorkDate = todayDateStr(trueStartMs);

    if (currentSession.work_date !== trueWorkDate || currentSession.login_at !== trueLoginAt) {
      const profile = store.loadProfile();
      if (profile.employee_id && currentSession.work_date !== trueWorkDate) {
        const prevAct = dailyActivity;
        dailyActivity = store.getActivityDaily(profile.employee_id, trueWorkDate);
        if (prevAct) {
          dailyActivity.active_seconds = Number(dailyActivity.active_seconds || 0) + Number(currentSession.active_seconds || 0);
          dailyActivity.idle_seconds = Number(dailyActivity.idle_seconds || 0) + Number(currentSession.idle_seconds || 0);
          dailyActivity.render_seconds = Number(dailyActivity.render_seconds || 0) + Number(currentSession.render_seconds || 0);
          dailyActivity.updated_at = nowIsoSeconds();
          store.upsertActivityDaily(dailyActivity, { enqueueSync: true, persist: false });
        }
      }
      currentSession.work_date = trueWorkDate;
      currentSession.login_at = trueLoginAt;
      currentSession.last_seen_at = nowIsoSeconds();
      store.upsertSession(currentSession, { enqueueSync: true, persist: true });
    }
    sessionClockCalibrated = true;
  }
}

async function calibrateTrustedClockFromServer({ timeoutMs = 2500 } = {}) {
  if (!store || !getBaseUrl()) return false;
  try {
    await apiJson('/health', { timeoutMs });
    return isClockAnchored();
  } catch {
    return false;
  }
}

function getAssetPath(name) {
  return path.join(__dirname, '..', 'assets', name);
}

function getBaseUrl() {
  return String(store.loadSettings().server_url || '').trim().replace(/\/+$/, '');
}

async function apiJson(endpoint, { method = 'GET', body = null, token = '', timeoutMs = 10000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body !== null) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${getBaseUrl()}${endpoint}`, {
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
      throw new Error(data.detail || `HTTP ${res.status}`);
    }
    const hdrDate = res.headers.get('date');
    const serverMs = Number(data?.server_now_ms) || (hdrDate ? Date.parse(hdrDate) : 0);
    const serverTz = typeof data?.studio_timezone === 'string' ? data.studio_timezone : '';
    if (serverMs) {
      applyTrustedServerTime(serverMs, serverTz);
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

async function uploadScreenshotFile(shot, token) {
  if (!fs.existsSync(shot.local_path)) {
    return;
  }
  const buf = fs.readFileSync(shot.local_path);
  const form = new FormData();
  form.append('screenshot_id', shot.screenshot_id);
  form.append('work_date', shot.work_date);
  form.append('project', shot.project || '');
  form.append('source', shot.source || 'auto');
  form.append('captured_at', shot.captured_at || '');
  form.append('note', shot.note || '');
  form.append(
    'file',
    new Blob([buf], { type: 'image/jpeg' }),
    path.basename(shot.local_path)
  );

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetch(`${getBaseUrl()}/api/employee/screenshots/upload`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: form,
      signal: controller.signal,
    });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(errText || `HTTP ${res.status}`);
    }
    return res.json();
  } finally {
    clearTimeout(timer);
  }
}

function getSnapshot() {
  const profile = store.loadProfile();
  const settings = store.loadSettings();
  const policy = store.getCachedPolicy();
  const empId = profile.employee_id || '';
  return {
    identity,
    profile,
    settings,
    policy,
    online: onlineState,
    last_sync_at: lastSyncAt,
    pending_queue: store.getPendingQueueCount(),
    tracker_state: currentTrackerState,
    daily_active_seconds: dailyActivity?.active_seconds || 0,
    daily_idle_seconds: dailyActivity?.idle_seconds || 0,
    daily_render_seconds: dailyActivity?.render_seconds || 0,
    cpu_percent: lastCpuPct,
    gpu_percent: lastGpuPct,
    work_records: empId ? store.listWorkRecords(empId) : [],
    sessions: empId ? store.listSessions(empId) : [],
    auto_start_enabled: Boolean(app.getLoginItemSettings().openAtLogin),
    trusted_clock_offset_ms: getTrustedClockOffsetMs(),
    studio_timezone: getStudioTimeZone(),
    clock_tampered: Math.abs(getTrustedClockOffsetMs()) > 120000,
  };
}

function broadcastState() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('employee:state-update', getSnapshot());
  }
}

function updateTrayTooltip() {
  if (!tray) return;
  const profile = store.loadProfile();
  if (profile.approval_status !== 'approved') {
    tray.setToolTip(`TRIPOLY Employee — ${profile.approval_status || 'Setup'}`);
    return;
  }
  const actLbl = formatDurationHms(dailyActivity?.active_seconds || 0);
  const rndLbl = formatDurationHms(dailyActivity?.render_seconds || 0);
  const idleLbl = formatDurationHms(dailyActivity?.idle_seconds || 0);
  const gpuPart = lastGpuPct !== null ? ` GPU ${lastGpuPct}%` : '';
  const cpuInfo = currentTrackerState === 'Rendering' ? ` (CPU ${lastCpuPct}%${gpuPart})` : '';
  tray.setToolTip(`TRIPOLY — ${profile.name} | ${currentTrackerState}${cpuInfo} | Active ${actLbl} / Render ${rndLbl} / Idle ${idleLbl}`);
}

function ensureSessionStarted() {
  const profile = store.loadProfile();
  if (profile.approval_status !== 'approved' || !profile.employee_id) return;
  if (currentSession) return;

  store.recoverUnclosedSessions(profile.employee_id);
  const today = todayDateStr();
  const now = nowIsoSeconds();
  dailyActivity = store.getActivityDaily(profile.employee_id, today);
  sessionStartHrNs = process.hrtime.bigint();
  sessionClockCalibrated = isClockAnchored();

  currentSession = {
    session_id: crypto.randomUUID(),
    employee_id: profile.employee_id,
    employee_name: profile.name,
    work_date: today,
    pc_id: identity.pc_id,
    ip: identity.primary_ip,
    login_at: now,
    last_seen_at: now,
    logout_at: null,
    logout_reason: null,
    active_seconds: 0,
    idle_seconds: 0,
    render_seconds: 0,
  };
  store.upsertSession(currentSession, { enqueueSync: true, persist: true });
}

async function captureScheduledScreenshot(policy) {
  const intervalSec = Number(
    policy.screenshot_interval_seconds ??
      (policy.screenshot_interval_minutes ? Number(policy.screenshot_interval_minutes) * 60 : 0)
  );
  if (intervalSec <= 0) return;
  if (currentTrackerState === 'Lunch Break') return;
  if (policy.pause_screenshots_when_idle && currentTrackerState === 'Idle') return;

  const nowHrNs = process.hrtime.bigint();
  if (lastCaptureHrNs !== null) {
    const elapsedMs = Number(nowHrNs - lastCaptureHrNs) / 1e6;
    if (elapsedMs < intervalSec * 1000) {
      return;
    }
  }

  const profile = store.loadProfile();
  if (profile.approval_status !== 'approved' || !profile.employee_id) return;

  try {
    const primary = screen.getPrimaryDisplay();
    const width = Math.min(1920, Math.round(primary.size.width * (primary.scaleFactor || 1)));
    const height = Math.min(1080, Math.round(primary.size.height * (primary.scaleFactor || 1)));
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width: width || 1280, height: height || 720 },
    });
    if (!sources.length) return;

    const jpegBuf = sources[0].thumbnail.toJPEG(75);
    const safeUser = sanitizeUsername(profile.name);
    const stamp = nowIsoSeconds().replace(/:/g, '-').replace('T', '_');
    const folder = path.join(app.getPath('userData'), 'screenshot', safeUser);
    fs.mkdirSync(folder, { recursive: true });
    const filePath = path.join(folder, `${stamp}.jpg`);
    fs.writeFileSync(filePath, jpegBuf);

    const shot = {
      screenshot_id: crypto.randomUUID(),
      employee_id: profile.employee_id,
      employee_name: profile.name,
      work_date: todayDateStr(),
      project: activeProject,
      source: 'auto',
      local_path: filePath,
      rel_path: `screenshot/${safeUser}/${stamp}.jpg`,
      captured_at: nowIsoSeconds(),
      note: 'Scheduled capture',
      uploaded: 0,
    };
    store.insertScreenshot(shot, { enqueueSync: true });
    lastCaptureHrNs = nowHrNs;
    lastCaptureLabel = nowIsoSeconds().slice(11, 16);
    broadcastState();
    runSyncCycle().catch(() => {});
  } catch {
    // Screen capture may fail while locked
  }
}

function startActivityTracker() {
  ensureSessionStarted();
  if (activityTimer) clearInterval(activityTimer);
  lastCaptureHrNs = process.hrtime.bigint();

  activityTimer = setInterval(() => {
    const profile = store.loadProfile();
    if (profile.approval_status !== 'approved' || !currentSession) return;

    const today = todayDateStr();
    if (currentSession.work_date !== today) {
      currentSession.logout_at = nowIsoSeconds();
      currentSession.logout_reason = 'day_rollover';
      store.upsertSession(currentSession, { enqueueSync: true, persist: true });
      currentSession = null;
      ensureSessionStarted();
    }

    const policy = store.getCachedPolicy();
    sampleSystemCpuPct();

    const threshold = Math.max(5, Number(policy.idle_threshold_seconds || 60));
    const idleSec = powerMonitor.getSystemIdleTime();
    const isIdle = idleSec >= threshold;
    const inLunch = isNowInLunchWindow(policy);
    const now = nowIsoSeconds();
    currentSession.last_seen_at = now;

    if (!isIdle) {
      gpuSamples = [];
      lastGpuPct = null;
    }
    if (idleSec >= Math.max(5, threshold - 8)) {
      sampleNvidiaGpuPctAsync();
    }

    if (isIdle && isAutoRenderActive(policy)) {
      // Employee went idle while CPU/GPU render is active -> count strictly as Render Time (not Active Time)
      currentTrackerState = 'Rendering';
      currentSession.render_seconds = (currentSession.render_seconds || 0) + 1;
      dailyActivity.render_seconds = (dailyActivity.render_seconds || 0) + 1;
    } else if (isIdle && inLunch) {
      currentTrackerState = 'Lunch Break';
    } else if (isIdle) {
      currentTrackerState = 'Idle';
      currentSession.idle_seconds += 1;
      dailyActivity.idle_seconds += 1;
    } else {
      currentTrackerState = 'Active';
      currentSession.active_seconds += 1;
      dailyActivity.active_seconds += 1;
    }
    dailyActivity.updated_at = now;

    tickPersistCounter += 1;
    if (tickPersistCounter >= 5) {
      tickPersistCounter = 0;
      store.upsertSession(currentSession, { enqueueSync: true, persist: false });
      store.upsertActivityDaily(dailyActivity, { enqueueSync: true, persist: true });
    }

    captureScheduledScreenshot(policy);
    updateTrayTooltip();
    broadcastState();
  }, 1000);
}

async function runSyncCycle({ timeoutMs = 10000, trackerStateOverride = null } = {}) {
  const profile = store.loadProfile();
  if (profile.approval_status !== 'approved' || !profile.device_token) return;
  if (activeSyncPromise) return activeSyncPromise;

  activeSyncPromise = (async () => {
    try {
      if (currentSession && dailyActivity) {
        store.upsertSession(currentSession, { enqueueSync: true, persist: false });
        store.upsertActivityDaily(dailyActivity, { enqueueSync: true, persist: true });
      }

      const syncTrackerState = trackerStateOverride || currentTrackerState;
      const syncTimestamp = nowIsoSeconds();
      const batch = store.getQueuedBatch();
      if (batch.sessions.length || batch.activity_daily.length || batch.work_records.length) {
        const resp = await apiJson('/api/employee/sync', {
          method: 'POST',
          token: profile.device_token,
          timeoutMs,
          body: {
            ip: identity.primary_ip,
            tracker_state: syncTrackerState,
            last_seen_at: syncTimestamp,
            sessions: batch.sessions,
            activity_daily: batch.activity_daily,
            work_records: batch.work_records,
          },
        });
        if (resp.policy) {
          store.setCachedPolicy(resp.policy);
        }
        store.flushBatchSyncAck(batch.sessions, batch.activity_daily, batch.work_records, batch.ackSeqById);
        store.reconcileServerWorkRecords({
          employeeId: profile.employee_id,
          deletedRecordIds: resp.deleted_record_ids || [],
          serverStates: resp.work_record_delete_states || [],
        });
      } else {
        const resp = await apiJson('/api/employee/sync', {
          method: 'POST',
          token: profile.device_token,
          timeoutMs,
          body: {
            ip: identity.primary_ip,
            tracker_state: syncTrackerState,
            last_seen_at: syncTimestamp,
            sessions: [],
            activity_daily: [],
            work_records: [],
          },
        });
        if (resp.policy) {
          store.setCachedPolicy(resp.policy);
        }
        store.reconcileServerWorkRecords({
          employeeId: profile.employee_id,
          deletedRecordIds: resp.deleted_record_ids || [],
          serverStates: resp.work_record_delete_states || [],
        });
      }

      for (const shot of batch.screenshots) {
        await uploadScreenshotFile(shot, profile.device_token);
        store.markScreenshotUploaded(shot.screenshot_id);
      }

      onlineState = true;
      const tp = getTrustedParts();
      let h12 = tp.hourNum % 12 || 12;
      const ap = tp.hourNum >= 12 ? 'PM' : 'AM';
      lastSyncAt = `${String(h12).padStart(2, '0')}:${tp.minute}:${tp.second} ${ap}`;
    } catch (err) {
      if (String(err.message || '').includes('Invalid device token') || String(err.message || '').includes('Device access is')) {
        store.saveProfile({ approval_status: 'disabled', device_token: '' });
      } else {
        onlineState = false;
      }
    } finally {
      activeSyncPromise = null;
      broadcastState();
    }
  })();

  return activeSyncPromise;
}

async function checkEnrollmentStatusRemote() {
  const profile = store.loadProfile();
  if (!identity?.pc_id) return profile;

  const qs = new URLSearchParams({
    pc_id: identity.pc_id,
    claim_secret: profile.claim_secret || '',
  });
  const res = await apiJson(`/api/employee/status?${qs.toString()}`);
  const updates = {
    employee_id: res.employee_id || profile.employee_id || '',
    name: res.name || profile.name || '',
    branch: res.branch || profile.branch || 'Ahmedabad',
    role: res.role ?? profile.role ?? '',
    approval_status: res.approval_status || 'unregistered',
  };
  if (res.device_token) {
    updates.device_token = res.device_token;
  }
  if (res.policy) {
    store.setCachedPolicy(res.policy);
  }
  const updated = store.saveProfile(updates);
  if (updated.approval_status === 'approved' && updated.device_token) {
    if (pendingPollTimer) {
      clearInterval(pendingPollTimer);
      pendingPollTimer = null;
    }
    if (app.isPackaged) {
      app.setLoginItemSettings({ openAtLogin: true });
    }
    startActivityTracker();
    if (!syncTimer) {
      syncTimer = setInterval(() => runSyncCycle().catch(() => {}), 15000);
    }
    runSyncCycle().catch(() => {});
  }
  broadcastState();
  return updated;
}

function startPendingPolling() {
  if (pendingPollTimer) clearInterval(pendingPollTimer);
  pendingPollTimer = setInterval(() => {
    const profile = store.loadProfile();
    if (profile.approval_status === 'approved') {
      clearInterval(pendingPollTimer);
      pendingPollTimer = null;
      return;
    }
    checkEnrollmentStatusRemote().catch(() => {});
  }, 5000);
}

async function closeSessionAndFlush(reason) {
  lastCpuSample = null;
  cpuSamples = [];
  lastCpuPct = 0;
  gpuSamples = [];
  lastGpuPct = null;
  lastGpuCheckMs = 0;
  if (activityTimer) {
    clearInterval(activityTimer);
    activityTimer = null;
  }
  if (syncTimer) {
    clearInterval(syncTimer);
    syncTimer = null;
  }
  if (currentSession) {
    currentSession.logout_at = nowIsoSeconds();
    currentSession.last_seen_at = currentSession.logout_at;
    currentSession.logout_reason = reason;
    store.upsertSession(currentSession, { enqueueSync: true, persist: false });
    if (dailyActivity) {
      store.upsertActivityDaily(dailyActivity, { enqueueSync: true, persist: true });
    } else {
      store.persistNow();
    }
    await runSyncCycle({ timeoutMs: 1500, trackerStateOverride: 'Offline' }).catch(() => {});
    currentSession = null;
    sessionStartHrNs = null;
    sessionClockCalibrated = false;
  }
}

function createWindow() {
  const iconPath = fs.existsSync(getAssetPath('tripoly_brand_v2.ico'))
    ? getAssetPath('tripoly_brand_v2.ico')
    : getAssetPath('tripoly_logo_72_v2.png');

  mainWindow = new BrowserWindow({
    width: 1200,
    height: 780,
    minWidth: 980,
    minHeight: 650,
    icon: iconPath,
    title: 'TRIPOLY Studio — Employee Workstation',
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

  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });

  mainWindow.on('session-end', () => {
    isQuitting = true;
    closeSessionAndFlush('system_close').finally(() => app.quit());
  });
}

function openTrayTab(tab) {
  if (mainWindow) {
    if (!mainWindow.isVisible()) mainWindow.show();
    mainWindow.focus();
    if (tab) mainWindow.webContents.send('employee:navigate-tab', tab);
  }
}

function refreshTrayMenu() {
  if (!tray) return;
  const template = [
    { label: 'Open Workboard', click: () => openTrayTab('workboard') },
    { label: 'Sessions & Logs', click: () => openTrayTab('sessions') },
    { type: 'separator' },
    { label: 'Sync Now', click: () => runSyncCycle().catch(() => {}) },
    { type: 'separator' },
    {
      label: 'Logout & Exit',
      click: async () => {
        isQuitting = true;
        await closeSessionAndFlush('manual_logout');
        app.quit();
      },
    },
  ];
  tray.setContextMenu(Menu.buildFromTemplate(template));
}

function createTray() {
  const iconFile = fs.existsSync(getAssetPath('tripoly_tray.ico'))
    ? getAssetPath('tripoly_tray.ico')
    : getAssetPath('tripoly_logo_40_v2.png');
  const icon = nativeImage.createFromPath(iconFile);
  tray = new Tray(icon);
  refreshTrayMenu();
  tray.on('double-click', () => openTrayTab('workboard'));
  updateTrayTooltip();
}

function registerIpcHandlers() {
  ipcMain.handle('employee:get-bootstrap', () => getSnapshot());

  ipcMain.handle('employee:enroll', async (_e, { server_url, name, branch, role }) => {
    const cleanUrl = String(server_url || '').trim().replace(/\/+$/, '');
    const cleanBranch = String(branch || 'Ahmedabad').trim() || 'Ahmedabad';
    store.saveSettings({ server_url: cleanUrl });
    store.saveProfile({
      name: String(name || '').trim(),
      branch: cleanBranch,
      role: String(role || '').trim(),
      pc_id: identity.pc_id,
      hostname: identity.hostname,
      last_ip: identity.primary_ip,
      approval_status: 'pending',
    });

    const resp = await apiJson('/api/employee/enroll', {
      method: 'POST',
      body: {
        name: String(name || '').trim(),
        branch: cleanBranch,
        role: String(role || '').trim(),
        pc_id: identity.pc_id,
        hostname: identity.hostname,
        ip: identity.primary_ip,
      },
    });
    store.saveProfile({
      employee_id: resp.employee_id || '',
      approval_status: resp.approval_status || 'pending',
      claim_secret: resp.claim_secret || '',
    });
    startPendingPolling();
    return getSnapshot();
  });

  ipcMain.handle('employee:refresh-status', async () => {
    await checkEnrollmentStatusRemote();
    return getSnapshot();
  });

  ipcMain.handle('employee:reset-view', () => {
    store.saveProfile({ approval_status: 'unregistered' });
    return getSnapshot();
  });

  ipcMain.handle('employee:set-active-project', (_e, project) => {
    activeProject = String(project || '').trim();
  });

  ipcMain.handle('employee:save-work-record', (_e, record) => {
    const profile = store.loadProfile();
    const projectsList = Array.isArray(record.projects)
      ? record.projects.map((p) => String(p).trim()).filter(Boolean)
      : [];
    const saved = store.upsertWorkRecord(
      {
        ...record,
        record_id: record.record_id || crypto.randomUUID(),
        employee_id: profile.employee_id,
        employee_name: profile.name,
        projects: projectsList,
        project: record.project || projectsList.join(', '),
        lunch_time: record.lunch_time || '1:30 PM to 2:30 PM',
        break_hours: Number(record.break_hours ?? 1) || 1,
        updated_by: 'employee',
        updated_at: nowIsoSeconds(),
      },
      { enqueueSync: true }
    );
    runSyncCycle().catch(() => {});
    return { saved, snapshot: getSnapshot() };
  });

  ipcMain.handle('employee:load-work-record', (_e, workDate, recordId = null) => {
    const profile = store.loadProfile();
    return store.getWorkRecord(profile.employee_id, workDate, recordId);
  });

  ipcMain.handle('employee:request-delete-work-record', (_e, recordId) => {
    const profile = store.loadProfile();
    if (!profile.employee_id || !recordId) {
      return { ok: false, snapshot: getSnapshot() };
    }
    const updated = store.requestDeleteWorkRecord(profile.employee_id, String(recordId));
    if (updated) {
      runSyncCycle().catch(() => {});
    }
    return { ok: Boolean(updated), snapshot: getSnapshot() };
  });

  ipcMain.handle('employee:upload-manual-screenshots', async (_e, { work_date, project }) => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Select work screenshot(s)',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp'] }],
    });
    if (res.canceled || !res.filePaths.length) {
      return { count: 0, snapshot: getSnapshot() };
    }
    const profile = store.loadProfile();
    const safeUser = sanitizeUsername(profile.name);
    const folder = path.join(app.getPath('userData'), 'screenshot', safeUser);
    fs.mkdirSync(folder, { recursive: true });

    let savedCount = 0;
    for (const src of res.filePaths) {
      const cleanName = path.basename(src).replace(/[^A-Za-z0-9._-]+/g, '_');
      const stamp = `${nowIsoSeconds().replace(/:/g, '-').replace('T', '_')}_${Date.now()}`;
      const dest = path.join(folder, `${stamp}_${cleanName}`);
      fs.copyFileSync(src, dest);
      store.insertScreenshot(
        {
          screenshot_id: crypto.randomUUID(),
          employee_id: profile.employee_id,
          employee_name: profile.name,
          work_date,
          project: project || '',
          source: 'manual',
          local_path: dest,
          rel_path: `screenshot/${safeUser}/${path.basename(dest)}`,
          captured_at: nowIsoSeconds(),
          note: 'Manual upload',
          uploaded: 0,
        },
        { enqueueSync: true }
      );
      savedCount += 1;
    }
    runSyncCycle().catch(() => {});
    return { count: savedCount, snapshot: getSnapshot() };
  });

  ipcMain.handle('employee:sync-now', async () => {
    await runSyncCycle();
    return getSnapshot();
  });

  ipcMain.handle('employee:get-screenshot-preview', (_e, localPath) => {
    if (!localPath || !fs.existsSync(localPath)) return null;
    const ext = path.extname(localPath).toLowerCase().replace('.', '') || 'jpeg';
    const mime = ext === 'jpg' ? 'jpeg' : ext;
    const base64 = fs.readFileSync(localPath).toString('base64');
    return `data:image/${mime};base64,${base64}`;
  });

  ipcMain.handle('employee:open-path', (_e, targetPath) => {
    if (targetPath && fs.existsSync(targetPath)) {
      return shell.openPath(targetPath);
    }
    return '';
  });

  ipcMain.handle('employee:export-excel', async () => {
    const profile = store.loadProfile();
    const settings = store.loadSettings();
    const empId = profile.employee_id;
    const outPath = await exportUserExcel({
      username: profile.name,
      sessions: store.listSessions(empId, 500),
      workRecords: store.listWorkRecords(empId),
      screenshots: store.listScreenshots(empId, 500),
      excelDir: settings.excel_output_dir || path.join(app.getPath('userData'), 'excel'),
    });
    return outPath;
  });

  ipcMain.handle('employee:logout-quit', async () => {
    isQuitting = true;
    await closeSessionAndFlush('manual_logout');
    app.quit();
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (!mainWindow.isVisible()) mainWindow.show();
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    store = new LocalEmployeeStore(app.getPath('userData'));
    const initSettings = store.loadSettings();
    if (initSettings.last_trusted_ms) {
      setTrustedFloorMs(initSettings.last_trusted_ms);
    }
    if (initSettings.auto_start === false) {
      store.saveSettings({ auto_start: true });
    }
    if (app.isPackaged) {
      app.setLoginItemSettings({ openAtLogin: true });
    }
    identity = getDeviceIdentity();

    registerIpcHandlers();
    createWindow();
    createTray();

    await calibrateTrustedClockFromServer({ timeoutMs: 2500 });

    powerMonitor.on('shutdown', (event) => {
      event.preventDefault();
      isQuitting = true;
      closeSessionAndFlush('system_close').finally(() => app.quit());
    });

    powerMonitor.on('suspend', () => {
      if (currentSession) {
        closeSessionAndFlush('system_close').catch(() => {});
      }
    });

    powerMonitor.on('resume', async () => {
      await calibrateTrustedClockFromServer({ timeoutMs: 2500 });
      const curProfile = store.loadProfile();
      if (curProfile.approval_status === 'approved' && curProfile.device_token && !currentSession) {
        startActivityTracker();
        if (!syncTimer) {
          syncTimer = setInterval(() => runSyncCycle().catch(() => {}), 15000);
        }
        runSyncCycle().catch(() => {});
      }
    });

    const profile = store.loadProfile();
    if (profile.approval_status === 'approved' && profile.device_token) {
      startActivityTracker();
      syncTimer = setInterval(() => runSyncCycle().catch(() => {}), 15000);
      runSyncCycle().catch(() => {});
    } else if (profile.approval_status === 'pending') {
      startPendingPolling();
      checkEnrollmentStatusRemote().catch(() => {});
    }
  });

  app.on('before-quit', async (event) => {
    if (!isQuitting && currentSession) {
      event.preventDefault();
      isQuitting = true;
      await closeSessionAndFlush('system_close');
      app.quit();
    }
  });
}
