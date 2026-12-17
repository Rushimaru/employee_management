const fs = require('node:fs');
const path = require('node:path');
const { DEFAULT_POLICY, DEFAULT_SERVER_URL, nowIsoSeconds } = require('./constants');

function readJsonSafe(filePath, fallback) {
  try {
    if (fs.existsSync(filePath)) {
      return { ...fallback, ...JSON.parse(fs.readFileSync(filePath, 'utf8')) };
    }
  } catch {
    // Corrupted JSON falls back cleanly
  }
  return structuredClone(fallback);
}

function writeJsonAtomic(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp`;
  const json = JSON.stringify(data, null, 2);
  fs.writeFileSync(tmp, json, 'utf8');
  try {
    fs.renameSync(tmp, filePath);
  } catch (err) {
    // Windows Defender / file indexing can momentarily lock filePath during renameSync
    if (err && (err.code === 'EPERM' || err.code === 'EBUSY' || err.code === 'EACCES')) {
      fs.writeFileSync(filePath, json, 'utf8');
      try {
        if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
      } catch {
        // Ignore cleanup failure
      }
    } else {
      throw err;
    }
  }
}

class LocalEmployeeStore {
  constructor(appDataDir) {
    this.baseDir = appDataDir;
    fs.mkdirSync(this.baseDir, { recursive: true });

    this.settingsPath = path.join(this.baseDir, 'client_settings.json');
    this.profilePath = path.join(this.baseDir, 'device_profile.json');
    this.storePath = path.join(this.baseDir, 'local_store.json');

    this.state = readJsonSafe(this.storePath, {
      cached_policy: { ...DEFAULT_POLICY },
      sessions: [],
      activity_daily: {},
      work_records: [],
      screenshots: [],
      sync_queue: [],
    });
    const uploadedShotIds = new Set(
      (this.state.screenshots || []).filter((s) => Number(s.uploaded || 0) !== 0).map((s) => s.screenshot_id)
    );
    const dedupedQueue = new Map();
    for (const rawQ of this.state.sync_queue || []) {
      if (!rawQ || !rawQ.entity_type || !rawQ.payload) continue;
      if (!['session', 'activity_daily', 'work_record', 'screenshot'].includes(rawQ.entity_type)) continue;
      const key =
        rawQ.key ||
        rawQ.payload.session_id ||
        rawQ.payload.record_id ||
        rawQ.payload.screenshot_id ||
        rawQ.payload.work_date;
      if (!key) continue;
      if (rawQ.entity_type === 'screenshot' && uploadedShotIds.has(key)) continue;
      const id = `${rawQ.entity_type}:${key}`;
      const normalized = { ...rawQ, id, key };
      const prev = dedupedQueue.get(id);
      if (!prev || Number(normalized.seq || 0) >= Number(prev.seq || 0)) {
        dedupedQueue.set(id, normalized);
      }
    }
    this.state.sync_queue = Array.from(dedupedQueue.values());
    this._queueSeq = this.state.sync_queue.reduce((m, q) => Math.max(m, Number(q.seq || 0)), 0);
  }

  _persist() {
    writeJsonAtomic(this.storePath, this.state);
  }

  loadSettings() {
    return readJsonSafe(this.settingsPath, {
      server_url: DEFAULT_SERVER_URL,
      auto_start: true,
      excel_output_dir: path.join(this.baseDir, 'excel'),
    });
  }

  saveSettings(settings) {
    const merged = { ...this.loadSettings(), ...settings };
    writeJsonAtomic(this.settingsPath, merged);
    return merged;
  }

  loadProfile() {
    return readJsonSafe(this.profilePath, {
      employee_id: '',
      name: '',
      branch: 'Ahmedabad',
      role: '',
      pc_id: '',
      hostname: '',
      last_ip: '',
      approval_status: 'unregistered',
      device_token: '',
      claim_secret: '',
    });
  }

  saveProfile(profile) {
    const merged = { ...this.loadProfile(), ...profile };
    writeJsonAtomic(this.profilePath, merged);
    return merged;
  }

  _normalizePolicy(policy) {
    const src = policy || {};
    let shotSec = src.screenshot_interval_seconds;
    if (shotSec === undefined || shotSec === null) {
      shotSec =
        src.screenshot_interval_minutes !== undefined && src.screenshot_interval_minutes !== null
          ? Number(src.screenshot_interval_minutes) * 60
          : DEFAULT_POLICY.screenshot_interval_seconds;
    }
    return {
      idle_threshold_seconds: Math.max(5, Number(src.idle_threshold_seconds ?? DEFAULT_POLICY.idle_threshold_seconds)),
      screenshot_interval_seconds: Math.max(0, Number(shotSec || 0)),
      pause_screenshots_when_idle: Boolean(src.pause_screenshots_when_idle ?? true),
      shift_start_time: String(src.shift_start_time || DEFAULT_POLICY.shift_start_time),
      shift_cutoff_time: String(src.shift_cutoff_time || DEFAULT_POLICY.shift_cutoff_time),
      lunch_start_time: String(src.lunch_start_time || DEFAULT_POLICY.lunch_start_time),
      lunch_end_time: String(src.lunch_end_time || DEFAULT_POLICY.lunch_end_time),
      render_cpu_threshold: Math.min(98, Math.max(0, Number(src.render_cpu_threshold ?? DEFAULT_POLICY.render_cpu_threshold))),
    };
  }

  getCachedPolicy() {
    return this._normalizePolicy(this.state.cached_policy);
  }

  setCachedPolicy(policy) {
    this.state.cached_policy = this._normalizePolicy(policy);
    this._persist();
    return this.state.cached_policy;
  }

  enqueue(entityType, payload) {
    const key = payload.session_id || payload.record_id || payload.screenshot_id || payload.work_date;
    const exists = this.state.sync_queue.find(
      (q) => q.entity_type === entityType && q.key === key
    );
    this._queueSeq += 1;
    if (exists) {
      exists.payload = payload;
      exists.seq = this._queueSeq;
      exists.updated_at = nowIsoSeconds();
    } else {
      this.state.sync_queue.push({
        id: `${entityType}:${key}`,
        entity_type: entityType,
        key,
        seq: this._queueSeq,
        payload,
        updated_at: nowIsoSeconds(),
      });
    }
  }

  getPendingQueueCount() {
    return this.state.sync_queue.length;
  }

  getPendingMetadataCount() {
    return this.state.sync_queue.filter((q) => q.entity_type !== 'screenshot').length;
  }

  getPendingScreenshotCount() {
    return this.state.sync_queue.filter((q) => q.entity_type === 'screenshot').length;
  }

  recoverUnclosedSessions(employeeId) {
    let recovered = 0;
    const recoveredDates = new Set();
    for (const sess of this.state.sessions) {
      if (sess.employee_id === employeeId && !sess.logout_at) {
        sess.logout_at = sess.last_seen_at || nowIsoSeconds();
        sess.logout_reason = 'system_close';
        sess.sync_status = 'pending';
        this.enqueue('session', sess);
        if (sess.work_date) recoveredDates.add(sess.work_date);
        recovered += 1;
      }
    }
    for (const wd of recoveredDates) {
      const actKey = `${employeeId}|${wd}`;
      if (this.state.activity_daily[actKey]) {
        this.enqueue('activity_daily', this.state.activity_daily[actKey]);
      }
    }
    if (recovered > 0) {
      this._persist();
    }
    return recovered;
  }

  upsertSession(sess, { enqueueSync = true, persist = true } = {}) {
    const idx = this.state.sessions.findIndex((s) => s.session_id === sess.session_id);
    const record = { ...sess, sync_status: enqueueSync ? 'pending' : (sess.sync_status || 'synced') };
    if (idx >= 0) {
      this.state.sessions[idx] = record;
    } else {
      this.state.sessions.unshift(record);
    }
    if (enqueueSync) {
      this.enqueue('session', record);
    }
    if (persist) {
      this._persist();
    }
    return record;
  }

  listSessions(employeeId, limit = 100) {
    return this.state.sessions
      .filter((s) => s.employee_id === employeeId)
      .slice(0, limit);
  }

  getActivityDaily(employeeId, workDate) {
    const key = `${employeeId}|${workDate}`;
    return this.state.activity_daily[key] || {
      employee_id: employeeId,
      work_date: workDate,
      active_seconds: 0,
      idle_seconds: 0,
      render_seconds: 0,
      updated_at: nowIsoSeconds(),
    };
  }

  upsertActivityDaily(act, { enqueueSync = true, persist = true } = {}) {
    const key = `${act.employee_id}|${act.work_date}`;
    const record = { ...act, updated_at: act.updated_at || nowIsoSeconds() };
    this.state.activity_daily[key] = record;
    if (enqueueSync) {
      this.enqueue('activity_daily', record);
    }
    if (persist) {
      this._persist();
    }
    return record;
  }

  getWorkRecord(employeeId, workDate, recordId = null) {
    if (recordId) {
      return (
        this.state.work_records.find((r) => r.employee_id === employeeId && r.record_id === recordId) ||
        null
      );
    }
    return (
      this.state.work_records.find((r) => r.employee_id === employeeId && r.work_date === workDate) ||
      null
    );
  }

  upsertWorkRecord(rec, { enqueueSync = true } = {}) {
    const idx = this.state.work_records.findIndex(
      (r) => r.employee_id === rec.employee_id && r.record_id === rec.record_id
    );
    const record = { ...rec, updated_at: rec.updated_at || nowIsoSeconds() };
    if (idx >= 0) {
      this.state.work_records[idx] = record;
    } else {
      this.state.work_records.unshift(record);
    }
    this.state.work_records.sort((a, b) => String(b.work_date).localeCompare(String(a.work_date)));
    if (enqueueSync) {
      this.enqueue('work_record', record);
    }
    this._persist();
    return record;
  }

  listWorkRecords(employeeId) {
    return this.state.work_records.filter((r) => r.employee_id === employeeId);
  }

  requestDeleteWorkRecord(employeeId, recordId) {
    const idx = this.state.work_records.findIndex(
      (r) => r.employee_id === employeeId && r.record_id === recordId
    );
    if (idx < 0) return null;
    const now = nowIsoSeconds();
    const updated = {
      ...this.state.work_records[idx],
      delete_status: 'pending_delete',
      delete_requested_at: now,
      updated_at: now,
    };
    this.state.work_records[idx] = updated;
    this.enqueue('work_record', updated);
    this._persist();
    return updated;
  }

  reconcileServerWorkRecords({ employeeId, deletedRecordIds = [], serverStates = [] }) {
    let changed = false;
    const delSet = new Set((deletedRecordIds || []).filter(Boolean));
    if (delSet.size > 0) {
      const prevLen = this.state.work_records.length;
      this.state.work_records = this.state.work_records.filter(
        (r) => !(r.employee_id === employeeId && delSet.has(r.record_id))
      );
      if (this.state.work_records.length !== prevLen) changed = true;

      const prevQ = this.state.sync_queue.length;
      this.state.sync_queue = this.state.sync_queue.filter(
        (q) => !(q.entity_type === 'work_record' && (delSet.has(q.key) || delSet.has(q.payload?.record_id)))
      );
      if (this.state.sync_queue.length !== prevQ) changed = true;
    }

    if (Array.isArray(serverStates) && serverStates.length > 0) {
      const queuedIds = new Set(
        this.state.sync_queue
          .filter((q) => q.entity_type === 'work_record')
          .map((q) => q.key)
      );
      const stateById = new Map(serverStates.map((s) => [s.record_id, s]));
      for (const rec of this.state.work_records) {
        if (rec.employee_id !== employeeId) continue;
        if (queuedIds.has(rec.record_id)) continue;
        const srv = stateById.get(rec.record_id);
        if (!srv) continue;
        if ((rec.delete_status || '') !== (srv.delete_status || '')) {
          rec.delete_status = srv.delete_status || '';
          if (srv.delete_rejected_at) rec.delete_rejected_at = srv.delete_rejected_at;
          changed = true;
        }
      }
    }

    if (changed) {
      this._persist();
    }
    return changed;
  }

  insertScreenshot(shot, { enqueueSync = true } = {}) {
    const idx = this.state.screenshots.findIndex((s) => s.screenshot_id === shot.screenshot_id);
    if (idx >= 0) {
      this.state.screenshots[idx] = shot;
    } else {
      this.state.screenshots.unshift(shot);
    }
    if (enqueueSync) {
      this.enqueue('screenshot', shot);
    }
    this._persist();
    return shot;
  }

  markScreenshotUploaded(screenshotId) {
    const shot = this.state.screenshots.find((s) => s.screenshot_id === screenshotId);
    if (shot) {
      shot.uploaded = 1;
      delete shot.upload_error;
    }
    this.state.sync_queue = this.state.sync_queue.filter(
      (q) => !(q.entity_type === 'screenshot' && q.key === screenshotId)
    );
    this._persist();
  }

  markScreenshotDropped(screenshotId, reason = '') {
    const shot = this.state.screenshots.find((s) => s.screenshot_id === screenshotId);
    if (shot) {
      shot.uploaded = -1;
      shot.upload_error = String(reason || 'Upload rejected');
    }
    this.state.sync_queue = this.state.sync_queue.filter(
      (q) => !(q.entity_type === 'screenshot' && q.key === screenshotId)
    );
    this._persist();
  }

  listScreenshots(employeeId, limit = 150) {
    return this.state.screenshots
      .filter((s) => s.employee_id === employeeId)
      .slice(0, limit);
  }

  flushBatchSyncAck(syncedSessions, syncedActivity, syncedRecords, ackSeqById = null) {
    const sessIds = new Set(syncedSessions.map((s) => s.session_id).filter(Boolean));
    const actKeys = new Set();
    for (const a of syncedActivity) {
      if (a.work_date) actKeys.add(a.work_date);
      if (a.employee_id && a.work_date) actKeys.add(`${a.employee_id}|${a.work_date}`);
    }
    const recIds = new Set(syncedRecords.map((r) => r.record_id).filter(Boolean));

    for (const s of this.state.sessions) {
      if (sessIds.has(s.session_id)) {
        s.sync_status = 'synced';
      }
    }

    const beforeLen = this.state.sync_queue.length;
    this.state.sync_queue = this.state.sync_queue.filter((q) => {
      const qId = q.id || `${q.entity_type}:${q.key}`;
      const ackSeq = ackSeqById && qId in ackSeqById ? ackSeqById[qId] : null;
      if (ackSeq === null) {
        return true;
      }
      if (Number(q.seq || 0) > Number(ackSeq || 0)) {
        return true;
      }
      if (q.entity_type === 'session' && (sessIds.has(q.key) || sessIds.has(q.payload?.session_id))) return false;
      if (
        q.entity_type === 'activity_daily' &&
        (actKeys.has(q.key) ||
          actKeys.has(q.payload?.work_date) ||
          actKeys.has(`${q.payload?.employee_id}|${q.key}`))
      ) {
        return false;
      }
      if (q.entity_type === 'work_record' && (recIds.has(q.key) || recIds.has(q.payload?.record_id))) return false;
      return true;
    });
    if (this.state.sync_queue.length !== beforeLen || sessIds.size > 0) {
      this._persist();
    }
  }

  getQueuedBatch({
    maxSessions = 20,
    maxActivity = 15,
    maxRecords = 15,
    maxScreenshots = 5,
  } = {}) {
    const ackSeqById = {};
    const sessions = [];
    const activity_daily = [];
    const work_records = [];
    const screenshots = [];
    for (const q of this.state.sync_queue) {
      const qId = q.id || `${q.entity_type}:${q.key}`;
      if (q.entity_type === 'session' && sessions.length < maxSessions) {
        ackSeqById[qId] = q.seq || 0;
        sessions.push(q.payload);
      } else if (q.entity_type === 'activity_daily' && activity_daily.length < maxActivity) {
        ackSeqById[qId] = q.seq || 0;
        activity_daily.push(q.payload);
      } else if (q.entity_type === 'work_record' && work_records.length < maxRecords) {
        ackSeqById[qId] = q.seq || 0;
        work_records.push(q.payload);
      } else if (q.entity_type === 'screenshot' && screenshots.length < maxScreenshots) {
        ackSeqById[qId] = q.seq || 0;
        screenshots.push(q.payload);
      }
    }
    return { sessions, activity_daily, work_records, screenshots, ackSeqById };
  }

  persistNow() {
    this._persist();
  }
}

module.exports = { LocalEmployeeStore };
