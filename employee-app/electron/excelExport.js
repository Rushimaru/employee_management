const fs = require('node:fs');
const path = require('node:path');
const ExcelJS = require('exceljs');
const { sanitizeUsername } = require('./constants');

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
    'Active Hours',
    'Idle Hours',
  ]);
  for (const s of sessions || []) {
    wsSess.addRow([
      s.work_date || '',
      s.employee_name || username,
      s.pc_id || '',
      s.ip || '',
      s.login_at || '',
      s.logout_at || 'Active / Open',
      s.logout_reason || '-',
      Number((Number(s.active_seconds || 0) / 3600).toFixed(2)),
      Number((Number(s.idle_seconds || 0) / 3600).toFixed(2)),
    ]);
  }

  const wsWork = wb.addWorksheet('Daily Work');
  wsWork.addRow([
    'Date',
    'Project / Client',
    'Office In',
    'Desktop Start',
    'System Exit',
    'Lunch Hours',
    'Work Hours',
    'Status',
    'Quality',
    'Productivity',
    'Task / Progress',
    'Remarks',
    'Updated By',
  ]);
  for (const r of workRecords || []) {
    wsWork.addRow([
      r.work_date || '',
      r.project || '',
      r.office_in || '',
      r.desktop_in || '',
      r.system_out || '',
      r.break_hours ?? 0.5,
      r.work_hours ?? '',
      r.status || '',
      r.quality || '',
      r.productivity || '',
      r.task || '',
      r.remarks || '',
      r.updated_by || 'employee',
    ]);
  }

  const wsShots = wb.addWorksheet('Screenshots');
  wsShots.addRow(['Date', 'Captured At', 'Project / Client', 'Source', 'Screenshot Path', 'Note']);
  for (const sh of screenshots || []) {
    wsShots.addRow([
      sh.work_date || '',
      sh.captured_at || '',
      sh.project || '',
      sh.source || 'auto',
      sh.rel_path || sh.local_path || '',
      sh.note || '',
    ]);
  }

  wb.worksheets.forEach(styleSheet);
  await wb.xlsx.writeFile(target);
  return target;
}

module.exports = { exportUserExcel };
