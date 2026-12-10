const fs = require('node:fs');
const path = require('node:path');
const ExcelJS = require('exceljs');

function sanitizeUsername(username) {
  const cleaned = String(username || '')
    .trim()
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/^[._]+|[._]+$/g, '');
  return cleaned || 'unknown_user';
}

function formatDateDmy(val) {
  const s = String(val || '').trim();
  if (!s) return '';
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : s;
}

function formatDateTimeDmy(val) {
  const s = String(val || '').trim();
  if (!s) return '';
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (m) {
    let h = Number(m[4]);
    const ampm = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
    const sec = m[6] ? `:${m[6]}` : '';
    return `${m[3]}/${m[2]}/${m[1]} ${String(h).padStart(2, '0')}:${m[5]}${sec} ${ampm}`;
  }
  return formatDateDmy(s);
}

function formatDurationHms(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds || 0)));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  return `${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m ${String(rem).padStart(2, '0')}s`;
}

function styleSheet(ws) {
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  const headerRow = ws.getRow(1);
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF263B5A' } };
  });
  ws.columns.forEach((col) => {
    let maxLen = 12;
    col.eachCell({ includeEmpty: true }, (cell) => {
      const len = String(cell.value ?? '').length;
      if (len + 2 > maxLen) maxLen = len + 2;
    });
    col.width = Math.min(55, maxLen);
  });
}

async function exportUserExcel({ username, sessions, workRecords, screenshots, excelDir }) {
  fs.mkdirSync(excelDir, { recursive: true });
  const target = path.join(excelDir, `screenshots.${sanitizeUsername(username)}.xlsx`);
  const wb = new ExcelJS.Workbook();

  const wsSess = wb.addWorksheet('Sessions (Login-Logout)');
  wsSess.addRow([
    'Date',
    'Employee',
    'PC ID',
    'IP Address',
    'Login At',
    'Logout At',
    'Logout Reason',
    'Active Time',
    'Render Time',
    'Idle Time',
  ]);
  for (const s of sessions || []) {
    wsSess.addRow([
      formatDateDmy(s.work_date),
      s.employee_name || username,
      s.pc_id || '',
      s.ip || '',
      formatDateTimeDmy(s.login_at),
      s.logout_at ? formatDateTimeDmy(s.logout_at) : 'Active / Open',
      s.logout_reason || '-',
      formatDurationHms(s.active_seconds),
      formatDurationHms(s.render_seconds),
      formatDurationHms(s.idle_seconds),
    ]);
  }

  const wsWork = wb.addWorksheet('Daily Work');
  wsWork.addRow([
    'Date',
    'Project / Client',
    'Project Start',
    'Completed At',
    'Office In',
    'Desktop Start',
    'System Exit',
    'Lunch Time',
    'Work Hours',
    'Status',
    'Task / Progress',
    'Remarks',
    'Updated By',
  ]);
  for (const r of workRecords || []) {
    wsWork.addRow([
      formatDateDmy(r.work_date),
      r.project || (Array.isArray(r.projects) ? r.projects.join(', ') : ''),
      r.started_at ? formatDateTimeDmy(r.started_at) : '',
      r.completed_at ? formatDateTimeDmy(r.completed_at) : '',
      r.office_in || '',
      r.desktop_in || '',
      r.system_out || '',
      r.lunch_time || '1:30 PM to 2:30 PM',
      r.work_hours ?? '',
      r.status || '',
      r.task || '',
      r.remarks || '',
      r.updated_by || 'employee',
    ]);
  }

  const wsShots = wb.addWorksheet('Screenshots');
  wsShots.addRow(['Date', 'Captured At', 'Project / Client', 'Source', 'Screenshot Path', 'Note']);
  for (const sh of screenshots || []) {
    wsShots.addRow([
      formatDateDmy(sh.work_date),
      formatDateTimeDmy(sh.captured_at),
      sh.project || '',
      sh.source || 'auto',
      sh.rel_path || '',
      sh.note || '',
    ]);
  }

  wb.worksheets.forEach(styleSheet);
  await wb.xlsx.writeFile(target);
  return target;
}

async function exportMasterExcel(bundle, excelDir) {
  fs.mkdirSync(excelDir, { recursive: true });
  const employees = bundle.employees || [];
  const sessions = bundle.sessions || [];
  const activityDaily = bundle.activity_daily || [];
  const workRecords = bundle.work_records || [];
  const screenshots = bundle.screenshots || [];

  const masterPath = path.join(excelDir, 'TRIPOLY_Master_Report.xlsx');
  const wb = new ExcelJS.Workbook();

  const wsEmp = wb.addWorksheet('Employee Register');
  wsEmp.addRow([
    'Employee',
    'Branch',
    'Designation',
    'PC ID',
    'Hostname',
    'Last IP',
    'Approval Status',
    'Idle Threshold (s)',
    'Screenshot Interval (s)',
  ]);
  const sortedEmps = [...employees].sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
  for (const e of sortedEmps) {
    const ov = e.policy_override || {};
    const shotSec =
      ov.screenshot_interval_seconds ??
      (ov.screenshot_interval_minutes !== undefined ? Number(ov.screenshot_interval_minutes) * 60 : 'Global');
    wsEmp.addRow([
      e.name || '',
      e.branch || 'Ahmedabad',
      e.role || '',
      e.pc_id || '',
      e.hostname || '',
      e.last_ip || '',
      e.approval_status || '',
      ov.idle_threshold_seconds ?? 'Global',
      shotSec,
    ]);
  }

  const wsSess = wb.addWorksheet('Sessions (Login-Logout)');
  wsSess.addRow(['Employee', 'Date', 'PC ID', 'IP', 'Login At', 'Logout At', 'Logout Reason', 'Active Time', 'Render Time', 'Idle Time']);
  for (const s of sessions) {
    wsSess.addRow([
      s.employee_name || '',
      formatDateDmy(s.work_date),
      s.pc_id || '',
      s.ip || '',
      formatDateTimeDmy(s.login_at),
      s.logout_at ? formatDateTimeDmy(s.logout_at) : 'Active / Open',
      s.logout_reason || '-',
      formatDurationHms(s.active_seconds),
      formatDurationHms(s.render_seconds),
      formatDurationHms(s.idle_seconds),
    ]);
  }

  const wsAct = wb.addWorksheet('Activity & Idle Hours');
  wsAct.addRow(['Employee', 'Date', 'Active Time', 'Render Time', 'Idle Time', 'Active Seconds', 'Render Seconds', 'Idle Seconds']);
  for (const a of activityDaily) {
    const asec = Number(a.active_seconds || 0);
    const rsec = Number(a.render_seconds || 0);
    const isec = Number(a.idle_seconds || 0);
    wsAct.addRow([
      a.employee_name || '',
      formatDateDmy(a.work_date),
      formatDurationHms(asec),
      formatDurationHms(rsec),
      formatDurationHms(isec),
      Math.floor(asec),
      Math.floor(rsec),
      Math.floor(isec),
    ]);
  }

  const wsWork = wb.addWorksheet('Daily Work');
  wsWork.addRow([
    'Employee',
    'Date',
    'Project / Client',
    'Project Start',
    'Completed At',
    'Office In',
    'Desktop Start',
    'System Exit',
    'Lunch Time',
    'Work Hours',
    'Status',
    'Task / Progress',
    'Remarks',
    'Updated By',
  ]);
  for (const r of workRecords) {
    wsWork.addRow([
      r.employee_name || '',
      formatDateDmy(r.work_date),
      r.project || (Array.isArray(r.projects) ? r.projects.join(', ') : ''),
      r.started_at ? formatDateTimeDmy(r.started_at) : '',
      r.completed_at ? formatDateTimeDmy(r.completed_at) : '',
      r.office_in || '',
      r.desktop_in || '',
      r.system_out || '',
      r.lunch_time || '1:30 PM to 2:30 PM',
      r.work_hours ?? '',
      r.status || '',
      r.task || '',
      r.remarks || '',
      r.updated_by || 'employee',
    ]);
  }

  const wsShots = wb.addWorksheet('Work Screenshots');
  wsShots.addRow(['Employee', 'Date', 'Project / Client', 'Source', 'Captured At', 'Relative Path', 'Note']);
  for (const sh of screenshots) {
    wsShots.addRow([
      sh.employee_name || '',
      formatDateDmy(sh.work_date),
      sh.project || '',
      sh.source || 'auto',
      formatDateTimeDmy(sh.captured_at),
      sh.rel_path || '',
      sh.note || '',
    ]);
  }

  wb.worksheets.forEach(styleSheet);
  await wb.xlsx.writeFile(masterPath);

  const names = [...new Set(employees.map((e) => String(e.name || '').trim()).filter(Boolean))].sort();
  const perUserPaths = [];
  for (const name of names) {
    const out = await exportUserExcel({
      username: name,
      sessions: sessions.filter((s) => s.employee_name === name),
      workRecords: workRecords.filter((r) => r.employee_name === name),
      screenshots: screenshots.filter((sh) => sh.employee_name === name),
      excelDir,
    });
    perUserPaths.push(out);
  }

  return { masterPath, perUserPaths };
}

module.exports = { exportMasterExcel, exportUserExcel };
