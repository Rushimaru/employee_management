import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_POLICY } from './config.js';
import {
  generateToken,
  getStudioTimeZone,
  hashPassword,
  hashToken,
  nowIsoSeconds,
  sanitizeUsername,
  signAdminJwt,
  verifyAdminJwt,
  verifyPassword,
  verifyTokenHash,
} from './security.js';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const ALLOWED_IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.bmp']);

function stripSecretFields(doc) {
  if (!doc) return doc;
  const copy = { ...doc };
  delete copy.device_token_hash;
  delete copy.pending_device_token;
  delete copy.claim_secret_hash;
  return copy;
}

export class TripolyService {
  constructor(db, storageRoot, secretKey, adminTokenTtlSeconds = 86400 * 7) {
    this.db = db;
    this.storageRoot = path.resolve(storageRoot);
    fs.mkdirSync(this.storageRoot, { recursive: true });
    this.secretKey = secretKey;
    this.adminTokenTtlSeconds = adminTokenTtlSeconds;
  }

  async init() {
    await this.db.settings.updateOne(
      { _id: 'global_policy' },
      {
        $setOnInsert: {
          ...DEFAULT_POLICY,
          updated_at: nowIsoSeconds(),
        },
      },
      { upsert: true }
    );
  }

  // ---- Admin auth ----

  async isAdminConfigured() {
    const rec = await this.db.adminAuth.findOne({ _id: 'admin' });
    return rec !== null;
  }

  async setupAdmin(password) {
    const pw = String(password || '');
    if (pw.length < 8 || pw.length > 128) {
      throw new HttpError(400, 'Password must be between 8 and 128 characters.');
    }
    if (await this.isAdminConfigured()) {
      throw new HttpError(409, 'Admin password is already configured.');
    }
    const activeSessionId = crypto.randomUUID();
    await this.db.adminAuth.insertOne({
      _id: 'admin',
      password: hashPassword(pw),
      active_session_id: activeSessionId,
      updated_at: nowIsoSeconds(),
    });
    return signAdminJwt({ sub: 'admin', sid: activeSessionId }, this.secretKey, this.adminTokenTtlSeconds);
  }

  async loginAdmin(password) {
    const rec = await this.db.adminAuth.findOne({ _id: 'admin' });
    if (!rec) {
      throw new HttpError(401, 'Admin is not configured yet.');
    }
    if (!verifyPassword(String(password || ''), rec.password)) {
      throw new HttpError(401, 'Invalid Admin password.');
    }
    const activeSessionId = crypto.randomUUID();
    await this.db.adminAuth.updateOne(
      { _id: 'admin' },
      { $set: { active_session_id: activeSessionId, updated_at: nowIsoSeconds() } }
    );
    return signAdminJwt({ sub: 'admin', sid: activeSessionId }, this.secretKey, this.adminTokenTtlSeconds);
  }

  async changeAdminPassword(newPassword) {
    const pw = String(newPassword || '');
    if (pw.length < 8 || pw.length > 128) {
      throw new HttpError(400, 'New password must be between 8 and 128 characters.');
    }
    await this.db.adminAuth.updateOne(
      { _id: 'admin' },
      { $set: { password: hashPassword(pw), updated_at: nowIsoSeconds() } },
      { upsert: true }
    );
  }

  async verifyAdminBearer(token) {
    const payload = verifyAdminJwt(token, this.secretKey);
    if (!payload) return false;
    const rec = await this.db.adminAuth.findOne(
      { _id: 'admin' },
      { projection: { _id: 0, active_session_id: 1 } }
    );
    if (rec?.active_session_id && payload.sid !== rec.active_session_id) {
      return false;
    }
    return true;
  }

  // ---- Policy ----

  _normalizePolicy(raw, base = DEFAULT_POLICY) {
    const src = raw || {};
    const idleRaw = src.idle_threshold_seconds ?? base.idle_threshold_seconds ?? 60;
    let shotSecRaw = src.screenshot_interval_seconds;
    if (shotSecRaw === undefined || shotSecRaw === null) {
      if (src.screenshot_interval_minutes !== undefined && src.screenshot_interval_minutes !== null) {
        shotSecRaw = Number(src.screenshot_interval_minutes) * 60;
      } else {
        shotSecRaw = base.screenshot_interval_seconds ?? 600;
      }
    }
    return {
      idle_threshold_seconds: Math.min(86400, Math.max(5, Number.parseInt(idleRaw, 10) || 60)),
      screenshot_interval_seconds: Math.min(86400, Math.max(0, Number.parseInt(shotSecRaw, 10) || 0)),
      pause_screenshots_when_idle: Boolean(src.pause_screenshots_when_idle ?? base.pause_screenshots_when_idle ?? true),
      shift_start_time: String(src.shift_start_time || base.shift_start_time || '09:30').slice(0, 10),
      shift_cutoff_time: String(src.shift_cutoff_time || base.shift_cutoff_time || '19:00').slice(0, 10),
      lunch_start_time: String(src.lunch_start_time || base.lunch_start_time || '13:30').slice(0, 10),
      lunch_end_time: String(src.lunch_end_time || base.lunch_end_time || '14:30').slice(0, 10),
      render_cpu_threshold: Math.min(98, Math.max(0, Number.parseInt(src.render_cpu_threshold ?? base.render_cpu_threshold ?? 60, 10) || 0)),
    };
  }

  async getGlobalPolicy() {
    const doc = await this.db.settings.findOne({ _id: 'global_policy' }, { projection: { _id: 0 } });
    return this._normalizePolicy(doc, DEFAULT_POLICY);
  }

  async updateGlobalPolicy(policy) {
    const clean = {
      ...this._normalizePolicy(policy, DEFAULT_POLICY),
      updated_at: nowIsoSeconds(),
    };
    await this.db.settings.updateOne(
      { _id: 'global_policy' },
      { $set: clean, $unset: { screenshot_interval_minutes: '' } },
      { upsert: true }
    );
    return clean;
  }

  async getEffectivePolicy(employee) {
    const base = await this.getGlobalPolicy();
    if (employee && employee.policy_override && typeof employee.policy_override === 'object') {
      return this._normalizePolicy(employee.policy_override, base);
    }
    return base;
  }

  // ---- Employee enrollment & device auth ----

  async enrollEmployee({ name, branch = 'Ahmedabad', role = '', pc_id, hostname = '', ip = '' }) {
    const cleanName = String(name || '').trim();
    const cleanBranch = String(branch || 'Ahmedabad').trim() || 'Ahmedabad';
    const cleanPc = String(pc_id || '').trim().toUpperCase();
    if (!cleanName || cleanName.length > 120) {
      throw new HttpError(400, 'Valid employee name is required.');
    }
    if (cleanPc.length < 4 || cleanPc.length > 64) {
      throw new HttpError(400, 'Valid PC ID is required.');
    }

    const existing = await this.db.employees.findOne({ pc_id: cleanPc }, { projection: { _id: 0 } });
    if (existing) {
      const claimSecret = generateToken(24);
      const updates = {
        hostname: String(hostname || ''),
        last_ip: String(ip || ''),
        claim_secret_hash: hashToken(claimSecret),
        updated_at: nowIsoSeconds(),
      };
      if (existing.approval_status === 'rejected' || existing.approval_status === 'pending') {
        updates.name = cleanName;
        updates.branch = cleanBranch;
        updates.role = String(role || '');
        updates.approval_status = 'pending';
      }
      await this.db.employees.updateOne({ pc_id: cleanPc }, { $set: updates });
      const refreshed = await this.db.employees.findOne({ pc_id: cleanPc }, { projection: { _id: 0 } });
      return {
        employee_id: refreshed.employee_id,
        name: refreshed.name,
        branch: refreshed.branch || 'Ahmedabad',
        role: refreshed.role || '',
        pc_id: cleanPc,
        approval_status: refreshed.approval_status,
        claim_secret: claimSecret,
      };
    }

    const nameConflict = await this.db.employees.findOne({ name: cleanName }, { projection: { _id: 0 } });
    if (nameConflict && nameConflict.pc_id !== cleanPc) {
      throw new HttpError(
        409,
        `Employee '${cleanName}' is already registered on another PC (${nameConflict.pc_id}).`
      );
    }

    const employeeId = crypto.randomUUID();
    const claimSecret = generateToken(24);
    const now = nowIsoSeconds();
    const doc = {
      employee_id: employeeId,
      name: cleanName,
      branch: cleanBranch,
      role: String(role || ''),
      pc_id: cleanPc,
      hostname: String(hostname || ''),
      last_ip: String(ip || ''),
      approval_status: 'pending',
      device_token_hash: '',
      pending_device_token: '',
      claim_secret_hash: hashToken(claimSecret),
      policy_override: null,
      last_seen_at: now,
      last_seen_ms: 0,
      system_status: 'Offline',
      created_at: now,
      approved_at: null,
      updated_at: now,
    };
    await this.db.employees.insertOne(doc);
    return {
      employee_id: employeeId,
      name: cleanName,
      branch: cleanBranch,
      role: doc.role,
      pc_id: cleanPc,
      approval_status: 'pending',
      claim_secret: claimSecret,
    };
  }

  async checkEnrollmentStatus(pcId, claimSecret = '') {
    const cleanPc = String(pcId || '').trim().toUpperCase();
    const emp = await this.db.employees.findOne({ pc_id: cleanPc }, { projection: { _id: 0 } });
    if (!emp) {
      return { approval_status: 'unregistered' };
    }

    const result = {
      employee_id: emp.employee_id,
      name: emp.name,
      branch: emp.branch || 'Ahmedabad',
      role: emp.role || '',
      pc_id: emp.pc_id,
      approval_status: emp.approval_status || 'pending',
      policy: await this.getEffectivePolicy(emp),
    };

    if (
      emp.approval_status === 'approved' &&
      emp.pending_device_token &&
      claimSecret &&
      verifyTokenHash(claimSecret, emp.claim_secret_hash || '')
    ) {
      result.device_token = emp.pending_device_token;
      await this.db.employees.updateOne(
        { employee_id: emp.employee_id },
        { $set: { pending_device_token: '' } }
      );
    }
    return result;
  }

  async authenticateDevice(token) {
    if (!token) {
      throw new HttpError(401, 'Missing device token.');
    }
    const emp = await this.db.employees.findOne(
      { device_token_hash: hashToken(token) },
      { projection: { _id: 0 } }
    );
    if (!emp) {
      throw new HttpError(401, 'Invalid device token.');
    }
    if (emp.approval_status !== 'approved') {
      throw new HttpError(401, `Device access is ${emp.approval_status}.`);
    }
    return emp;
  }

  // ---- Admin employee & request management ----

  async listEmployees(statusFilter = null) {
    const query = statusFilter ? { approval_status: statusFilter } : {};
    const docs = await this.db.employees.find(query, { projection: { _id: 0 } }).sort({ name: 1 }).toArray();
    const nowMs = Date.now();
    return docs.map((doc) => {
      const clean = stripSecretFields(doc);
      const seenMs = Number(clean.last_seen_ms || 0);
      const isFresh = seenMs > 0 && nowMs - seenMs <= 120000;
      const rawStatus = clean.system_status || 'Offline';
      clean.system_status =
        clean.approval_status === 'approved' && isFresh && rawStatus !== 'Offline'
          ? rawStatus
          : 'Offline';
      return clean;
    });
  }

  async approveEmployee(employeeId, { role = null, policy_override = null } = {}) {
    const emp = await this.db.employees.findOne({ employee_id: employeeId }, { projection: { _id: 0 } });
    if (!emp) {
      throw new HttpError(404, 'Employee not found.');
    }
    const deviceToken = generateToken(32);
    const now = nowIsoSeconds();
    const updates = {
      approval_status: 'approved',
      device_token_hash: hashToken(deviceToken),
      pending_device_token: deviceToken,
      approved_at: now,
      updated_at: now,
    };
    if (role !== null && role !== undefined) {
      updates.role = String(role).trim();
    }
    if (policy_override !== null && policy_override !== undefined) {
      updates.policy_override = policy_override;
    }
    await this.db.employees.updateOne({ employee_id: employeeId }, { $set: updates });
    const updated = await this.db.employees.findOne({ employee_id: employeeId }, { projection: { _id: 0 } });
    if (!updated) {
      throw new HttpError(404, 'Employee not found.');
    }
    return stripSecretFields(updated);
  }

  async rejectEmployee(employeeId, reason = 'rejected') {
    const emp = await this.db.employees.findOne({ employee_id: employeeId }, { projection: { _id: 0 } });
    if (!emp) {
      throw new HttpError(404, 'Employee not found.');
    }
    const status = reason === 'disabled' ? 'disabled' : 'rejected';
    await this.db.employees.updateOne(
      { employee_id: employeeId },
      {
        $set: {
          approval_status: status,
          device_token_hash: '',
          pending_device_token: '',
          system_status: 'Offline',
          updated_at: nowIsoSeconds(),
        },
      }
    );
    const updated = await this.db.employees.findOne({ employee_id: employeeId }, { projection: { _id: 0 } });
    if (!updated) {
      throw new HttpError(404, 'Employee not found.');
    }
    return stripSecretFields(updated);
  }

  async updateEmployee(employeeId, updatesIn = {}) {
    const emp = await this.db.employees.findOne({ employee_id: employeeId }, { projection: { _id: 0 } });
    if (!emp) {
      throw new HttpError(404, 'Employee not found.');
    }
    const updates = { updated_at: nowIsoSeconds() };
    if (updatesIn.name !== undefined) {
      const cleanName = String(updatesIn.name || '').trim();
      if (!cleanName) {
        throw new HttpError(400, 'Employee name is required.');
      }
      updates.name = cleanName;
    }
    if (updatesIn.branch !== undefined && updatesIn.branch !== null) {
      updates.branch = String(updatesIn.branch).trim() || 'Ahmedabad';
    }
    if (updatesIn.role !== undefined && updatesIn.role !== null) {
      updates.role = String(updatesIn.role).trim();
    }
    if (updatesIn.pc_id !== undefined) {
      const cleanPcId = String(updatesIn.pc_id || '').trim().toUpperCase();
      if (!cleanPcId) {
        throw new HttpError(400, 'PC ID is required.');
      }
      if (cleanPcId !== emp.pc_id) {
        const conflict = await this.db.employees.findOne(
          { pc_id: cleanPcId, employee_id: { $ne: employeeId } },
          { projection: { _id: 0, employee_id: 1, name: 1 } }
        );
        if (conflict) {
          throw new HttpError(409, `PC ID ${cleanPcId} is already assigned to ${conflict.name || conflict.employee_id}.`);
        }
      }
      updates.pc_id = cleanPcId;
    }
    if (['pending', 'approved', 'rejected', 'disabled'].includes(updatesIn.approval_status)) {
      updates.approval_status = updatesIn.approval_status;
    }
    if (updatesIn.clear_policy_override) {
      updates.policy_override = null;
    } else if (updatesIn.policy_override !== undefined && updatesIn.policy_override !== null) {
      updates.policy_override = this._normalizePolicy(updatesIn.policy_override, DEFAULT_POLICY);
    }

    await this.db.employees.updateOne({ employee_id: employeeId }, { $set: updates });
    if (updates.name && updates.name !== emp.name) {
      await Promise.all([
        this.db.sessions.updateMany({ employee_id: employeeId }, { $set: { employee_name: updates.name } }),
        this.db.workRecords.updateMany({ employee_id: employeeId }, { $set: { employee_name: updates.name } }),
        this.db.activityDaily.updateMany({ employee_id: employeeId }, { $set: { employee_name: updates.name } }),
        this.db.workScreenshots.updateMany({ employee_id: employeeId }, { $set: { employee_name: updates.name } }),
      ]);
    }
    const updated = await this.db.employees.findOne({ employee_id: employeeId }, { projection: { _id: 0 } });
    if (!updated) {
      throw new HttpError(404, 'Employee not found.');
    }
    return stripSecretFields(updated);
  }

  // ---- Sync ingestion ----

  async syncEmployeeBatch(emp, payload = {}) {
    const empId = emp.employee_id;
    const empName = emp.name;

    const syncNow = nowIsoSeconds();
    const empUpdates = {
      last_seen_at: String(payload.last_seen_at || syncNow),
      last_seen_ms: Date.now(),
      updated_at: syncNow,
    };
    if (payload.ip) {
      empUpdates.last_ip = String(payload.ip);
    }
    if (payload.tracker_state) {
      empUpdates.system_status = String(payload.tracker_state);
    }
    await this.db.employees.updateOne({ employee_id: empId }, { $set: empUpdates });

    const sessions = Array.isArray(payload.sessions) ? payload.sessions : [];
    for (let i = 0; i < sessions.length; i += 10) {
      await Promise.all(
        sessions.slice(i, i + 10).map((sess) => {
          const doc = {
            ...sess,
            employee_id: empId,
            employee_name: empName,
            updated_at: nowIsoSeconds(),
          };
          delete doc._id;
          return this.db.sessions.updateOne({ session_id: doc.session_id }, { $set: doc }, { upsert: true });
        })
      );
    }

    const activityDaily = Array.isArray(payload.activity_daily) ? payload.activity_daily : [];
    for (let i = 0; i < activityDaily.length; i += 10) {
      await Promise.all(
        activityDaily.slice(i, i + 10).map((act) => {
          const doc = {
            employee_id: empId,
            employee_name: empName,
            work_date: act.work_date,
            active_seconds: Number(act.active_seconds || 0),
            idle_seconds: Number(act.idle_seconds || 0),
            render_seconds: Number(act.render_seconds || 0),
            updated_at: act.updated_at || nowIsoSeconds(),
          };
          return this.db.activityDaily.updateOne(
            { employee_id: empId, work_date: doc.work_date },
            { $set: doc },
            { upsert: true }
          );
        })
      );
    }

    const workRecords = Array.isArray(payload.work_records) ? payload.work_records : [];
    if (workRecords.length > 0) {
      const existingList = await this.db.workRecords
        .find({ employee_id: empId }, { projection: { _id: 0 } })
        .toArray();
      const existingById = new Map(existingList.map((r) => [r.record_id, r]));
      const upsertDocs = [];

      for (const rec of workRecords) {
        const recordId = rec.record_id || crypto.randomUUID();
        const existing = existingById.get(recordId);
        if (existing?.is_deleted) {
          continue;
        }
        const projectsList = Array.isArray(rec.projects)
          ? rec.projects.map((p) => String(p).trim()).filter(Boolean)
          : [];
        const startedAt = rec.started_at || existing?.started_at || rec.updated_at || nowIsoSeconds();
        const completedAt =
          rec.completed_at !== undefined
            ? rec.completed_at
            : rec.status === 'Completed'
            ? existing?.completed_at || rec.updated_at || nowIsoSeconds()
            : '';

        let deleteStatus = '';
        let deleteRequestedAt = existing?.delete_requested_at || '';
        if (rec.delete_status === 'pending_delete') {
          const reqAt = String(rec.delete_requested_at || '');
          const rejAt = String(existing?.delete_rejected_at || '');
          if (rejAt && (!reqAt || reqAt <= rejAt)) {
            deleteStatus = '';
          } else {
            deleteStatus = 'pending_delete';
            deleteRequestedAt = reqAt || existing?.delete_requested_at || nowIsoSeconds();
          }
        }

        const doc = {
          ...rec,
          record_id: recordId,
          employee_id: empId,
          employee_name: empName,
          projects: projectsList,
          project: rec.project || projectsList.join(', '),
          started_at: startedAt,
          completed_at: completedAt,
          lunch_time: rec.lunch_time || '1:30 PM to 2:30 PM',
          break_hours: Number(rec.break_hours ?? 1) || 1,
          delete_status: deleteStatus,
          delete_requested_at: deleteRequestedAt,
          delete_rejected_at: existing?.delete_rejected_at || '',
          is_deleted: false,
          updated_at: rec.updated_at || nowIsoSeconds(),
        };
        delete doc._id;
        upsertDocs.push(doc);
      }

      for (let i = 0; i < upsertDocs.length; i += 10) {
        await Promise.all(
          upsertDocs.slice(i, i + 10).map((doc) =>
            this.db.workRecords.updateOne({ record_id: doc.record_id }, { $set: doc }, { upsert: true })
          )
        );
      }
    }

    const [deletedDocs, activeWorkRecords] = await Promise.all([
      this.db.workRecords
        .find({ employee_id: empId, is_deleted: true }, { projection: { _id: 0, record_id: 1 } })
        .toArray(),
      this.listWorkRecords({ employeeId: empId }),
    ]);

    return {
      ok: true,
      synced_sessions: sessions.length,
      synced_activity: activityDaily.length,
      synced_records: workRecords.length,
      deleted_record_ids: deletedDocs.map((d) => d.record_id),
      work_record_delete_states: activeWorkRecords.map((r) => ({
        record_id: r.record_id,
        delete_status: r.delete_status || '',
        delete_rejected_at: r.delete_rejected_at || '',
        updated_at: r.updated_at || '',
      })),
      server_now_ms: Date.now(),
      studio_timezone: getStudioTimeZone(),
      employee_profile: {
        employee_id: emp.employee_id,
        name: emp.name,
        branch: emp.branch || 'Ahmedabad',
        role: emp.role || '',
        approval_status: emp.approval_status,
      },
      policy: await this.getEffectivePolicy(emp),
    };
  }

  async saveScreenshot({
    emp,
    screenshot_id,
    work_date,
    project = '',
    source = 'auto',
    captured_at = '',
    note = '',
    original_filename,
    file_buffer,
  }) {
    const safeUser = sanitizeUsername(emp.name);
    let ext = path.extname(original_filename || 'capture.jpg').toLowerCase();
    if (!ALLOWED_IMAGE_EXTS.has(ext)) {
      ext = '.jpg';
    }
    let safeName = path.basename(original_filename || '');
    if (!safeName || safeName.includes('/') || safeName.includes('\\')) {
      safeName = `${screenshot_id}${ext}`;
    }

    const relPath = `screenshot/${safeUser}/${safeName}`;
    const absPath = path.join(this.storageRoot, 'screenshot', safeUser, safeName);
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    fs.writeFileSync(absPath, file_buffer);

    const doc = {
      screenshot_id,
      employee_id: emp.employee_id,
      employee_name: emp.name,
      work_date,
      project: project || '',
      source: source || 'auto',
      rel_path: relPath,
      file_size: Number(file_buffer?.length || 0),
      captured_at: captured_at || nowIsoSeconds(),
      note: note || '',
    };
    await this.db.workScreenshots.updateOne({ screenshot_id }, { $set: doc }, { upsert: true });
    return doc;
  }

  // ---- Admin data views & manual add/edit ----

  async adminUpsertWorkRecord(employeeId, rec) {
    const emp = await this.db.employees.findOne({ employee_id: employeeId }, { projection: { _id: 0 } });
    if (!emp) {
      throw new HttpError(404, 'Employee not found.');
    }
    const recordId = rec.record_id || crypto.randomUUID();
    const existing = await this.db.workRecords.findOne({ record_id: recordId }, { projection: { _id: 0 } });
    const projectsList = Array.isArray(rec.projects)
      ? rec.projects.map((p) => String(p).trim()).filter(Boolean)
      : [];
    const startedAt = rec.started_at || existing?.started_at || nowIsoSeconds();
    const completedAt =
      rec.completed_at !== undefined
        ? rec.completed_at
        : rec.status === 'Completed'
        ? existing?.completed_at || nowIsoSeconds()
        : '';
    const doc = {
      record_id: recordId,
      employee_id: employeeId,
      employee_name: emp.name,
      work_date: rec.work_date,
      projects: projectsList,
      project: rec.project || projectsList.join(', '),
      started_at: startedAt,
      completed_at: completedAt,
      office_in: rec.office_in || '',
      desktop_in: rec.desktop_in || '',
      system_out: rec.system_out || '',
      lunch_time: rec.lunch_time || '1:30 PM to 2:30 PM',
      break_hours: Number(rec.break_hours ?? 1) || 1,
      work_hours: rec.work_hours ?? null,
      status: rec.status || 'In Progress',
      quality: rec.quality || '',
      productivity: rec.productivity || '',
      task: rec.task || '',
      remarks: rec.remarks || '',
      delete_status: existing?.delete_status || '',
      delete_requested_at: existing?.delete_requested_at || '',
      delete_rejected_at: existing?.delete_rejected_at || '',
      is_deleted: false,
      updated_by: 'admin',
      updated_at: nowIsoSeconds(),
    };
    await this.db.workRecords.updateOne(
      { record_id: recordId },
      { $set: doc },
      { upsert: true }
    );
    return doc;
  }

  async approveWorkRecordDelete(recordId) {
    const existing = await this.db.workRecords.findOne({ record_id: recordId }, { projection: { _id: 0 } });
    if (!existing) {
      throw new HttpError(404, 'Work record not found.');
    }
    const now = nowIsoSeconds();
    await this.db.workRecords.updateOne(
      { record_id: recordId },
      {
        $set: {
          is_deleted: true,
          delete_status: 'approved_deleted',
          deleted_at: now,
          updated_by: 'admin',
          updated_at: now,
        },
      }
    );
    return { ok: true, record_id: recordId };
  }

  async rejectWorkRecordDelete(recordId) {
    const existing = await this.db.workRecords.findOne(
      { record_id: recordId, is_deleted: { $ne: true } },
      { projection: { _id: 0 } }
    );
    if (!existing) {
      throw new HttpError(404, 'Work record not found.');
    }
    const now = nowIsoSeconds();
    await this.db.workRecords.updateOne(
      { record_id: recordId },
      {
        $set: {
          delete_status: '',
          delete_rejected_at: now,
          updated_by: 'admin',
          updated_at: now,
        },
      }
    );
    return this.db.workRecords.findOne({ record_id: recordId }, { projection: { _id: 0 } });
  }

  async listSessions({ workDate = null, employeeId = null } = {}) {
    const q = {};
    if (workDate) q.work_date = workDate;
    if (employeeId) q.employee_id = employeeId;
    return this.db.sessions.find(q, { projection: { _id: 0 } }).sort({ login_at: -1 }).toArray();
  }

  async listActivity({ workDate = null, employeeId = null } = {}) {
    const q = {};
    if (workDate) q.work_date = workDate;
    if (employeeId) q.employee_id = employeeId;
    return this.db.activityDaily
      .find(q, { projection: { _id: 0 } })
      .sort({ work_date: -1, employee_name: 1 })
      .toArray();
  }

  async listWorkRecords({ workDate = null, employeeId = null } = {}) {
    const q = { is_deleted: { $ne: true } };
    if (workDate) q.work_date = workDate;
    if (employeeId) q.employee_id = employeeId;
    return this.db.workRecords
      .find(q, { projection: { _id: 0 } })
      .sort({ work_date: -1, employee_name: 1 })
      .toArray();
  }

  async listScreenshots({ workDate = null, employeeId = null } = {}) {
    const q = {};
    if (workDate) q.work_date = workDate;
    if (employeeId) q.employee_id = employeeId;
    return this.db.workScreenshots
      .find(q, { projection: { _id: 0 } })
      .sort({ captured_at: -1 })
      .toArray();
  }

  _resolveSafeStoragePath(relPath) {
    if (!relPath) return null;
    const resolved = path.resolve(this.storageRoot, relPath);
    const rootWithSep = this.storageRoot.endsWith(path.sep)
      ? this.storageRoot
      : `${this.storageRoot}${path.sep}`;
    if (!resolved.startsWith(rootWithSep)) {
      return null;
    }
    return resolved;
  }

  _getFileSizeBytes(doc) {
    const recorded = Number(doc?.file_size || 0);
    if (recorded > 0) return recorded;
    const abs = this._resolveSafeStoragePath(doc?.rel_path);
    if (abs && fs.existsSync(abs)) {
      try {
        return fs.statSync(abs).size || 0;
      } catch {
        return 0;
      }
    }
    return 0;
  }

  async getScreenshotPath(screenshotId) {
    const doc = await this.db.workScreenshots.findOne(
      { screenshot_id: screenshotId },
      { projection: { _id: 0 } }
    );
    return doc?.rel_path ? this._resolveSafeStoragePath(doc.rel_path) : null;
  }

  async getScreenshotStorageStats() {
    const docs = await this.db.workScreenshots
      .find(
        {},
        {
          projection: {
            _id: 0,
            screenshot_id: 1,
            work_date: 1,
            file_size: 1,
            rel_path: 1,
          },
        }
      )
      .toArray();

    let totalBytes = 0;
    const monthMap = new Map();

    for (const d of docs) {
      const sz = this._getFileSizeBytes(d);
      totalBytes += sz;
      const mKey = String(d.work_date || '').slice(0, 7) || 'unknown';
      const prev = monthMap.get(mKey) || { month: mKey, count: 0, bytes: 0 };
      prev.count += 1;
      prev.bytes += sz;
      monthMap.set(mKey, prev);
    }

    const byMonth = Array.from(monthMap.values()).sort((a, b) => b.month.localeCompare(a.month));
    return {
      storage_mode: 'vps',
      total_count: docs.length,
      total_bytes: totalBytes,
      by_month: byMonth,
    };
  }

  async deleteScreenshot(screenshotId) {
    const doc = await this.db.workScreenshots.findOne(
      { screenshot_id: screenshotId },
      { projection: { _id: 0 } }
    );
    if (!doc) {
      return false;
    }
    const filePath = this._resolveSafeStoragePath(doc.rel_path);
    if (filePath && fs.existsSync(filePath)) {
      try {
        fs.unlinkSync(filePath);
      } catch {
        // Ignore file delete errors
      }
    }
    const res = await this.db.workScreenshots.deleteOne({ screenshot_id: screenshotId });
    return (res.deletedCount || 0) > 0;
  }

  async bulkDeleteScreenshots({
    screenshotIds = null,
    month = null,
    workDate = null,
    employeeId = null,
    branch = null,
    deleteAll = false,
  } = {}) {
    const hasIds = Array.isArray(screenshotIds) && screenshotIds.length > 0;
    if (!hasIds && !month && !workDate && !employeeId && !branch && !deleteAll) {
      throw new HttpError(400, 'Specify a filter (month, date, employee, branch, or screenshot IDs) to delete.');
    }

    const q = {};
    if (hasIds) {
      q.screenshot_id = { $in: screenshotIds.map((id) => String(id)) };
    }
    if (workDate) {
      q.work_date = String(workDate).trim();
    } else if (month) {
      const mStr = String(month).trim();
      if (!/^\d{4}-\d{2}$/.test(mStr)) {
        throw new HttpError(400, 'Month must be YYYY-MM.');
      }
      q.work_date = { $regex: `^${mStr}-` };
    }
    if (employeeId) {
      q.employee_id = String(employeeId).trim();
    } else if (branch && branch !== 'all') {
      const emps = await this.listEmployees();
      const matchingIds = emps
        .filter((e) => (e.branch || 'Ahmedabad') === branch)
        .map((e) => e.employee_id);
      if (matchingIds.length === 0) {
        return { ok: true, deleted_count: 0, freed_bytes: 0 };
      }
      q.employee_id = { $in: matchingIds };
    }

    const docs = await this.db.workScreenshots.find(q, { projection: { _id: 0 } }).toArray();
    if (docs.length === 0) {
      return { ok: true, deleted_count: 0, freed_bytes: 0 };
    }

    let freedBytes = 0;
    for (const d of docs) {
      freedBytes += this._getFileSizeBytes(d);
      const abs = this._resolveSafeStoragePath(d.rel_path);
      if (abs && fs.existsSync(abs)) {
        try {
          fs.unlinkSync(abs);
        } catch {
          // Ignore individual file unlink failure
        }
      }
    }

    const idsToDelete = docs.map((d) => d.screenshot_id);
    const res = await this.db.workScreenshots.deleteMany({ screenshot_id: { $in: idsToDelete } });
    return {
      ok: true,
      deleted_count: res.deletedCount || docs.length,
      freed_bytes: freedBytes,
    };
  }

  async getExportBundle(employeeId = null) {
    const allEmployees = await this.listEmployees();
    const employees = employeeId
      ? allEmployees.filter((e) => e.employee_id === employeeId)
      : allEmployees;
    const [sessions, activity_daily, work_records, screenshots] = await Promise.all([
      this.listSessions({ employeeId }),
      this.listActivity({ employeeId }),
      this.listWorkRecords({ employeeId }),
      this.listScreenshots({ employeeId }),
    ]);
    return {
      employees,
      sessions,
      activity_daily,
      work_records,
      screenshots,
    };
  }
}
