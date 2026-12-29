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
  getStudioWorkDate,
  getTrustedClockOffsetMs,
  getTrustedNowMs,
  getTrustedParts,
  isClockAnchored,
  isInOvernightWindow,
  nowIsoSeconds,
  parseTimeMinutes,
  sanitizeUsername,
  setTrustedClockAnchor,
  setTrustedFloorMs,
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
let activeMetaSyncPromise = null;
let activeShotSyncPromise = null;
let metaSyncRequested = false;
let metaTrackerOverride = null;
let onlineState = true;
let lastSyncAt = '';
let lastCaptureHrNs = null;
let lastCaptureLabel = '-';
let captureInFlight = false;

let currentSession = null;
let dailyActivity = null;
let currentTrackerState = 'Idle';
let awaitingNewDayActivity = false;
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
    const trueWorkDate = getStudioWorkDate(trueStartMs, store?.getCachedPolicy?.().shift_start_time);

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
      const apiErr = new Error(data.detail || `HTTP ${res.status}`);
      apiErr.status = res.status;
      throw apiErr;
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

async function uploadScreenshotFile(shot, token, timeoutMs = 25000) {
  if (!shot?.local_path || !fs.existsSync(shot.local_path)) {
    return { skipped: true };
  }
  let buf = fs.readFileSync(shot.local_path);
  if (!buf || buf.length === 0) {
    return { skipped: true };
  }
  let uploadName = path.basename(shot.local_path);
  let uploadMime = 'image/jpeg';

  // Compress/resize oversized images (>750 KB) so reverse proxies with a 1 MB limit never fail with 413
  if (buf.length > 750 * 1024) {
    try {
      const img = nativeImage.createFromBuffer(buf);
      if (img && !img.isEmpty()) {
        const size = img.getSize();
        const resized = size.width > 1280 ? img.resize({ width: 1280 }) : img;
        let jpg = resized.toJPEG(65);
        if (jpg && jpg.length > 750 * 1024) {
          jpg = resized.toJPEG(45);
        }
        if (jpg && jpg.length > 0) {
          buf = jpg;
          uploadName = uploadName.replace(/\.[^.]+$/, '') + '.jpg';
        }
      }
    } catch {
      // Fall back to original buffer if resize fails
    }
  } else if (uploadName.toLowerCase().endsWith('.png')) {
    uploadMime = 'image/png';
  } else if (uploadName.toLowerCase().endsWith('.webp')) {
    uploadMime = 'image/webp';
  }

  const form = new FormData();
  form.append('screenshot_id', shot.screenshot_id);
  form.append('work_date', shot.work_date);
  form.append('project', shot.project || '');
  form.append('source', shot.source || 'auto');
  form.append('captured_at', shot.captured_at || '');
  form.append('note', shot.note || '');
  form.append('file', new Blob([buf], { type: uploadMime }), uploadName);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${getBaseUrl()}/api/employee/screenshots/upload`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: form,
      signal: controller.signal,
    });
    if (!res.ok) {
      const errText = await res.text();
      const upErr = new Error(errText || `HTTP ${res.status}`);
      upErr.status = res.status;
      upErr.permanent = [400, 413, 415, 422].includes(res.status);
      throw upErr;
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
    studio_work_date:
      currentSession?.work_date ||
      dailyActivity?.work_date ||
      getStudioWorkDate(getTrustedNowMs(), policy.shift_start_time),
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

function ensureSessionStarted(overrideWorkDate = null) {
  const profile = store.loadProfile();
  if (profile.approval_status !== 'approved' || !profile.employee_id) return;
  if (currentSession) return;

  awaitingNewDayActivity = false;
  store.recoverUnclosedSessions(profile.employee_id);
  const policy = store.getCachedPolicy();
  const studioDate = overrideWorkDate || getStudioWorkDate(getTrustedNowMs(), policy.shift_start_time);
  const now = nowIsoSeconds();
  dailyActivity = store.getActivityDaily(profile.employee_id, studioDate);
  sessionStartHrNs = process.hrtime.bigint();
  sessionClockCalibrated = isClockAnchored();

  currentSession = {
    session_id: crypto.randomUUID(),
    employee_id: profile.employee_id,
    employee_name: profile.name,
    work_date: studioDate,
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
  store.upsertSession(currentSession, { enqueueSync: false, persist: true });
  runMetadataSync().catch(() => {});
}

async function encodeCompactScreenshot(nativeImg) {
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isLoading()) {
    try {
      const pngBuf = nativeImg.toPNG();
      const b64 = pngBuf.toString('base64');
      const webpB64 = await Promise.race([
        mainWindow.webContents.executeJavaScript(`
          (async () => {
            const raw = atob('${b64}');
            const bytes = new Uint8Array(raw.length);
            for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
            const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
            const canvas = new OffscreenCanvas(bmp.width, bmp.height);
            const ctx = canvas.getContext('2d');
            ctx.drawImage(bmp, 0, 0);
            bmp.close();
            const out = await canvas.convertToBlob({ type: 'image/webp', quality: 0.66 });
            const arr = new Uint8Array(await out.arrayBuffer());
            let bin = '';
            const chunk = 0x8000;
            for (let i = 0; i < arr.length; i += chunk) {
              bin += String.fromCharCode.apply(null, arr.subarray(i, i + chunk));
            }
            return btoa(bin);
          })()
        `),
        new Promise((_, reject) => setTimeout(() => reject(new Error('webp_timeout')), 3000)),
      ]);
      const outBuf = Buffer.from(webpB64, 'base64');
      if (outBuf && outBuf.length > 0) {
        return { buffer: outBuf, ext: '.webp' };
      }
    } catch {
      // Fall back cleanly to JPEG below
    }
  }
  return { buffer: nativeImg.toJPEG(58), ext: '.jpg' };
}

async function captureScheduledScreenshot(policy) {
  if (captureInFlight) return;
  const intervalSec = Number(
    policy.screenshot_interval_seconds ??
      (policy.screenshot_interval_minutes ? Number(policy.screenshot_interval_minutes) * 60 : 0)
  );
  if (intervalSec <= 0) return;
  if (
    currentTrackerState === 'Lunch Break' ||
    currentTrackerState === 'Off-Shift' ||
    currentTrackerState === 'Standby'
  ) {
    return;
  }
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

  captureInFlight = true;
  try {
    const primary = screen.getPrimaryDisplay();
    const width = Math.min(1440, Math.round(primary.size.width * (primary.scaleFactor || 1)));
    const height = Math.min(810, Math.round(primary.size.height * (primary.scaleFactor || 1)));
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width: width || 1280, height: height || 720 },
    });
    if (!sources.length) return;

    const { buffer: imgBuf, ext } = await encodeCompactScreenshot(sources[0].thumbnail);
    const safeUser = sanitizeUsername(profile.name);
    const stamp = `${nowIsoSeconds().replace(/:/g, '-').replace('T', '_')}_${crypto.randomUUID().slice(0, 6)}`;
    const folder = path.join(app.getPath('userData'), 'screenshot', safeUser);
    fs.mkdirSync(folder, { recursive: true });
    const filePath = path.join(folder, `${stamp}${ext}`);
    fs.writeFileSync(filePath, imgBuf);

    const shot = {
      screenshot_id: crypto.randomUUID(),
      employee_id: profile.employee_id,
      employee_name: profile.name,
      work_date:
        currentSession?.work_date ||
        getStudioWorkDate(getTrustedNowMs(), policy.shift_start_time),
      project: activeProject,
      source: 'auto',
      local_path: filePath,
      rel_path: `screenshot/${safeUser}/${stamp}${ext}`,
      captured_at: nowIsoSeconds(),
      note: 'Scheduled capture',
      uploaded: 0,
    };
    store.insertScreenshot(shot, { enqueueSync: true });
    lastCaptureHrNs = nowHrNs;
    lastCaptureLabel = nowIsoSeconds().slice(11, 16);
    broadcastState();
    runScreenshotSync().catch(() => {});
  } catch {
    // Screen capture may fail while locked
  } finally {
    captureInFlight = false;
  }
}

function startActivityTracker() {
  awaitingNewDayActivity = false;
  ensureSessionStarted();
  if (activityTimer) clearInterval(activityTimer);
  lastCaptureHrNs = process.hrtime.bigint();

  activityTimer = setInterval(() => {
    try {
      const profile = store.loadProfile();
      if (profile.approval_status !== 'approved' || !profile.employee_id) return;

      const policy = store.getCachedPolicy();
      sampleSystemCpuPct();

      const threshold = Math.max(5, Number(policy.idle_threshold_seconds || 60));
      const idleSec = powerMonitor.getSystemIdleTime();
      const isIdle = idleSec >= threshold;

      if (!isIdle) {
        gpuSamples = [];
        lastGpuPct = null;
      }
      if (idleSec >= Math.max(5, threshold - 8)) {
        sampleNvidiaGpuPctAsync();
      }

      const autoRendering = isIdle && isAutoRenderActive(policy);
      const studioToday = getStudioWorkDate(getTrustedNowMs(), policy.shift_start_time);

      // Waiting for morning activity after a studio-day rollover while workstation sat idle
      if (awaitingNewDayActivity || !currentSession) {
        if (!isIdle || autoRendering) {
          ensureSessionStarted(studioToday);
        } else {
          currentTrackerState = 'Standby';
          if (!dailyActivity || dailyActivity.work_date !== studioToday) {
            dailyActivity = store.getActivityDaily(profile.employee_id, studioToday);
          }
          updateTrayTooltip();
          broadcastState();
          return;
        }
      }

      if (currentSession.work_date !== studioToday) {
        // Defer rollover across shift start while an overnight render is actively running
        if (!autoRendering) {
          currentSession.logout_at = nowIsoSeconds();
          currentSession.last_seen_at = currentSession.logout_at;
          currentSession.logout_reason = 'day_rollover';
          store.upsertSession(currentSession, { enqueueSync: true, persist: false });
          if (dailyActivity) {
            store.upsertActivityDaily(dailyActivity, { enqueueSync: true, persist: true });
          } else {
            store.persistNow();
          }
          currentSession = null;
          sessionStartHrNs = null;
          sessionClockCalibrated = false;

          if (isIdle) {
            awaitingNewDayActivity = true;
            dailyActivity = store.getActivityDaily(profile.employee_id, studioToday);
            currentTrackerState = 'Standby';
            updateTrayTooltip();
            broadcastState();
            runMetadataSync().catch(() => {});
            return;
          }
          ensureSessionStarted(studioToday);
        }
      }

      const inLunch = isNowInLunchWindow(policy);
      const inOvernight = isInOvernightWindow(policy);
      const now = nowIsoSeconds();
      currentSession.last_seen_at = now;

      if (autoRendering) {
        // Employee went idle while CPU/GPU render is active -> count strictly as Render Time (not Active Time)
        currentTrackerState = 'Rendering';
        currentSession.render_seconds = (currentSession.render_seconds || 0) + 1;
        dailyActivity.render_seconds = (dailyActivity.render_seconds || 0) + 1;
      } else if (isIdle && inLunch) {
        currentTrackerState = 'Lunch Break';
      } else if (isIdle && inOvernight) {
        // Outside shift hours overnight: do not log idle hours or idle captures unless rendering
        currentTrackerState = 'Off-Shift';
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
        // Persist locally for crash safety without churning sync_queue while online;
        // runSyncCycle includes live currentSession & dailyActivity directly and enqueues them if offline.
        store.upsertSession(currentSession, { enqueueSync: false, persist: false });
        store.upsertActivityDaily(dailyActivity, { enqueueSync: false, persist: true });
      }

      captureScheduledScreenshot(policy);
      updateTrayTooltip();
      broadcastState();
    } catch {
      // Never allow transient OS/FS errors to terminate the activity tracker timer
    }
  }, 1000);
}

function applyServerProfileSync(serverProfile) {
  if (!serverProfile || typeof serverProfile !== 'object') return;
  const cur = store.loadProfile();
  const nextUpdates = {};
  if (serverProfile.name && serverProfile.name !== cur.name) {
    nextUpdates.name = String(serverProfile.name).trim();
  }
  if (serverProfile.branch && serverProfile.branch !== (cur.branch || 'Ahmedabad')) {
    nextUpdates.branch = String(serverProfile.branch).trim();
  }
  if (serverProfile.role !== undefined && serverProfile.role !== cur.role) {
    nextUpdates.role = String(serverProfile.role || '').trim();
  }
  if (Object.keys(nextUpdates).length > 0) {
    store.saveProfile(nextUpdates);
    if (nextUpdates.name && currentSession) {
      currentSession.employee_name = nextUpdates.name;
    }
  }
}

function markLastSyncTimeNow() {
  const tp = getTrustedParts();
  const h12 = tp.hourNum % 12 || 12;
  const ap = tp.hourNum >= 12 ? 'PM' : 'AM';
  lastSyncAt = `${String(h12).padStart(2, '0')}:${tp.minute}:${tp.second} ${ap}`;
}

async function runMetadataSync({ timeoutMs = 10000, trackerStateOverride = null } = {}) {
  const profile = store.loadProfile();
  if (profile.approval_status !== 'approved' || !profile.device_token) return false;
  if (trackerStateOverride) {
    metaTrackerOverride = trackerStateOverride;
  }
  if (activeMetaSyncPromise) {
    metaSyncRequested = true;
    return activeMetaSyncPromise;
  }

  metaSyncRequested = false;
  activeMetaSyncPromise = (async () => {
    let lastSucceeded = false;
    try {
      for (let loopIdx = 0; loopIdx < 12; loopIdx += 1) {
        metaSyncRequested = false;
        const curProfile = store.loadProfile();
        if (curProfile.approval_status !== 'approved' || !curProfile.device_token) break;

        const syncTrackerState = metaTrackerOverride || currentTrackerState;
        const syncTimestamp = nowIsoSeconds();
        const batch = store.getQueuedBatch({
          maxSessions: 50,
          maxActivity: 50,
          maxRecords: 50,
          maxScreenshots: 0,
        });

        const liveSession = currentSession ? { ...currentSession } : null;
        const liveActivity = dailyActivity ? { ...dailyActivity } : null;

        const sendSessions = [...batch.sessions];
        if (liveSession && !sendSessions.some((s) => s.session_id === liveSession.session_id)) {
          sendSessions.push(liveSession);
        }

        const sendActivity = [...batch.activity_daily];
        if (
          liveActivity &&
          !sendActivity.some(
            (a) => a.work_date === liveActivity.work_date && a.employee_id === liveActivity.employee_id
          )
        ) {
          sendActivity.push(liveActivity);
        }

        const hasQueuedMeta =
          batch.sessions.length > 0 || batch.activity_daily.length > 0 || batch.work_records.length > 0;

        if (loopIdx === 0 || hasQueuedMeta) {
          const resp = await apiJson('/api/employee/sync', {
            method: 'POST',
            token: curProfile.device_token,
            timeoutMs,
            body: {
              ip: identity.primary_ip,
              tracker_state: syncTrackerState,
              last_seen_at: syncTimestamp,
              sessions: sendSessions,
              activity_daily: sendActivity,
              work_records: batch.work_records,
            },
          });
          if (resp.policy) {
            store.setCachedPolicy(resp.policy);
          }
          applyServerProfileSync(resp.employee_profile);
          store.flushBatchSyncAck(batch.sessions, batch.activity_daily, batch.work_records, batch.ackSeqById);
          store.reconcileServerWorkRecords({
            employeeId: curProfile.employee_id,
            deletedRecordIds: resp.deleted_record_ids || [],
            serverStates: resp.work_record_delete_states || [],
          });
          onlineState = true;
          lastSucceeded = true;
          markLastSyncTimeNow();
        }

        if (!metaSyncRequested && store.getPendingMetadataCount() === 0) {
          break;
        }
      }
    } catch (err) {
      lastSucceeded = false;
      const msg = String(err?.message || '');
      if (msg.includes('Invalid device token') || msg.includes('Device access is')) {
        store.saveProfile({ approval_status: 'disabled', device_token: '' });
      } else {
        onlineState = false;
        if (currentSession && dailyActivity) {
          try {
            store.upsertSession(currentSession, { enqueueSync: true, persist: false });
            store.upsertActivityDaily(dailyActivity, { enqueueSync: true, persist: true });
          } catch {
            // Ignore local enqueue error during offline transition
          }
        }
      }
    } finally {
      activeMetaSyncPromise = null;
      metaSyncRequested = false;
      metaTrackerOverride = null;
      broadcastState();
    }
    return lastSucceeded;
  })();

  return activeMetaSyncPromise;
}

async function runScreenshotSync({ timeoutMs = 25000 } = {}) {
  const profile = store.loadProfile();
  if (profile.approval_status !== 'approved' || !profile.device_token) return;
  if (activeShotSyncPromise) return activeShotSyncPromise;

  activeShotSyncPromise = (async () => {
    try {
      for (let loopIdx = 0; loopIdx < 12; loopIdx += 1) {
        const curProfile = store.loadProfile();
        if (curProfile.approval_status !== 'approved' || !curProfile.device_token) break;

        const batch = store.getQueuedBatch({
          maxSessions: 0,
          maxActivity: 0,
          maxRecords: 0,
          maxScreenshots: 5,
        });
        if (!batch.screenshots.length) break;

        let syncAborted = false;
        for (const shot of batch.screenshots) {
          try {
            await uploadScreenshotFile(shot, curProfile.device_token, timeoutMs);
            store.markScreenshotUploaded(shot.screenshot_id);
            onlineState = true;
            markLastSyncTimeNow();
            broadcastState();
          } catch (shotErr) {
            const msg = String(shotErr?.message || '');
            if (msg.includes('Invalid device token') || msg.includes('Device access is')) {
              store.saveProfile({ approval_status: 'disabled', device_token: '' });
              syncAborted = true;
              break;
            }
            if (shotErr?.permanent) {
              store.markScreenshotDropped(shot.screenshot_id, msg);
              broadcastState();
              continue;
            }
            onlineState = false;
            syncAborted = true;
            break;
          }
        }

        if (syncAborted || store.getPendingScreenshotCount() === 0) {
          break;
        }
      }
    } finally {
      activeShotSyncPromise = null;
      broadcastState();
    }
  })();

  return activeShotSyncPromise;
}

async function runSyncCycle({ timeoutMs = 25000, trackerStateOverride = null } = {}) {
  const isQuickClose = timeoutMs <= 3000;
  const metaPromise = runMetadataSync({
    timeoutMs: Math.min(timeoutMs, 10000),
    trackerStateOverride,
  });
  if (!isQuickClose) {
    runScreenshotSync({ timeoutMs }).catch(() => {});
  }
  return metaPromise;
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
  awaitingNewDayActivity = false;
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
    await runMetadataSync({ timeoutMs: 2000, trackerStateOverride: 'Offline' }).catch(() => {});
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

  ipcMain.handle('employee:save-work-record', async (_e, record) => {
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
    const synced = await Promise.race([
      runMetadataSync({ timeoutMs: 5000 }).catch(() => false),
      new Promise((resolve) => setTimeout(() => resolve(false), 1500)),
    ]);
    return { saved, synced: Boolean(synced), snapshot: getSnapshot() };
  });

  ipcMain.handle('employee:load-work-record', (_e, workDate, recordId = null) => {
    const profile = store.loadProfile();
    return store.getWorkRecord(profile.employee_id, workDate, recordId);
  });

  ipcMain.handle('employee:request-delete-work-record', async (_e, recordId) => {
    const profile = store.loadProfile();
    if (!profile.employee_id || !recordId) {
      return { ok: false, snapshot: getSnapshot() };
    }
    const updated = store.requestDeleteWorkRecord(profile.employee_id, String(recordId));
    let synced = false;
    if (updated) {
      synced = await Promise.race([
        runMetadataSync({ timeoutMs: 5000 }).catch(() => false),
        new Promise((resolve) => setTimeout(() => resolve(false), 1500)),
      ]);
    }
    return { ok: Boolean(updated), synced: Boolean(synced), snapshot: getSnapshot() };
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
    runScreenshotSync().catch(() => {});
    return { count: savedCount, snapshot: getSnapshot() };
  });

  ipcMain.handle('employee:sync-now', async () => {
    await runMetadataSync({ timeoutMs: 8000 });
    await Promise.race([
      runScreenshotSync().catch(() => {}),
      new Promise((resolve) => setTimeout(resolve, 3000)),
    ]);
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
