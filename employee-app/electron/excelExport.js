const fs = require('node:fs');
const path = require('node:path');
const ExcelJS = require('exceljs');
const { formatDurationHms, sanitizeUsername } = require('./constants');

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

  wb.worksheets.forEach(styleSheet);
  await wb.xlsx.writeFile(target);
  return target;
}

module.exports = { exportUserExcel };
