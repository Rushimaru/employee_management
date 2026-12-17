const DEFAULT_SERVER_URL = 'https://employee-api.theboxsync.com';

const COMPANY_EMAIL = 'info@tripolystudio.com';
const COMPANY_PHONE = '9898371717';

const BRANCHES = ['Ahmedabad', 'Surat', 'Gurgaon', 'Bangalore'];

const DESIGNATIONS = [
  '3D Visualizer – Exterior',
  '3D Visualizer – Interior',
  '3D Visualizer – Walkthrough',
  '3D Visualization Artist',
  'Architectural Visualization Artist',
  '3D Modeler',
  '3D Modeler – Architectural',
  'BIM Modeler',
  'BIM Coordinator',
  'BIM Architect',
  'BIM Technician / Revit Technician',
  'BIM Manager',
  'CAD Draftsman',
  'Video Editor',
  'Motion Graphics Artist',
  'Graphics Designer',
  'Graphic Designer – Branding',
  'Architect',
  'Interior Designer',
  'Landscape Designer',
  'Project Coordinator',
  'Project Manager – Visualization',
  'Quality Control / Render Reviewer',
  'IT Support Executive',
  'IT Administrator',
  'IT Systems & Network Administrator',
  'Software Developer',
  'Web / Application Developer',
  'Technical Support Engineer',
  'Marketing Executive',
  'Business Development Executive',
  'Admin / Operations Executive',
  'Studio Manager',
];

const DEFAULT_POLICY = {
  idle_threshold_seconds: 60,
  screenshot_interval_seconds: 600,
  pause_screenshots_when_idle: true,
  shift_start_time: '09:30',
  shift_cutoff_time: '19:00',
  lunch_start_time: '13:30',
  lunch_end_time: '14:30',
  render_cpu_threshold: 60,
};

const DEFAULT_STUDIO_TIMEZONE = 'Asia/Kolkata';

let studioTimeZone = DEFAULT_STUDIO_TIMEZONE;
let anchorServerMs = null;
let anchorHrNs = null;
let floorTrustedMs = 0;
let floorHrNs = null;

function setTrustedFloorMs(ms) {
  const num = Number(ms || 0);
  if (Number.isFinite(num) && num > 1700000000000 && num > floorTrustedMs) {
    floorTrustedMs = num;
    floorHrNs = process.hrtime.bigint();
  }
}

function setTrustedClockAnchor(serverMs, timeZone = '') {
  const num = Number(serverMs || 0);
  if (Number.isFinite(num) && num > 1700000000000) {
    anchorServerMs = num;
    anchorHrNs = process.hrtime.bigint();
    if (num > floorTrustedMs) {
      floorTrustedMs = num;
      floorHrNs = anchorHrNs;
    }
  }
  if (timeZone && typeof timeZone === 'string') {
    studioTimeZone = timeZone;
  }
}

function isClockAnchored() {
  return anchorServerMs !== null && anchorHrNs !== null;
}

function getStudioTimeZone() {
  return studioTimeZone;
}

function getTrustedNowMs() {
  if (anchorServerMs !== null && anchorHrNs !== null) {
    const elapsedMs = Math.max(0, Number(process.hrtime.bigint() - anchorHrNs) / 1e6);
    return anchorServerMs + elapsedMs;
  }
  if (floorTrustedMs > 0 && floorHrNs !== null) {
    const elapsedMs = Math.max(0, Number(process.hrtime.bigint() - floorHrNs) / 1e6);
    return Math.max(Date.now(), floorTrustedMs + elapsedMs);
  }
  return Date.now();
}

function getTrustedClockOffsetMs() {
  return Math.round(getTrustedNowMs() - Date.now());
}

function getTrustedParts(ms = getTrustedNowMs()) {
  const d = new Date(ms);
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: studioTimeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(d);
    const map = {};
    for (const p of parts) {
      if (p.type !== 'literal') map[p.type] = p.value;
    }
    if (map.year && map.month && map.day && map.hour && map.minute && map.second) {
      return {
        year: map.year,
        month: map.month,
        day: map.day,
        hour: map.hour,
        minute: map.minute,
        second: map.second,
        hourNum: Number(map.hour),
        minuteNum: Number(map.minute),
      };
    }
  } catch {
    // Fallback to local clock formatting if timezone fails
  }
  const p = (n) => String(n).padStart(2, '0');
  return {
    year: String(d.getFullYear()),
    month: p(d.getMonth() + 1),
    day: p(d.getDate()),
    hour: p(d.getHours()),
    minute: p(d.getMinutes()),
    second: p(d.getSeconds()),
    hourNum: d.getHours(),
    minuteNum: d.getMinutes(),
  };
}

function sanitizeUsername(username) {
  const cleaned = String(username || '')
    .trim()
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/^[._]+|[._]+$/g, '');
  return cleaned || 'unknown_user';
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

function nowIsoSeconds(ms = getTrustedNowMs()) {
  const t = getTrustedParts(ms);
  return `${t.year}-${t.month}-${t.day}T${t.hour}:${t.minute}:${t.second}`;
}

function todayDateStr(ms = getTrustedNowMs()) {
  const t = getTrustedParts(ms);
  return `${t.year}-${t.month}-${t.day}`;
}

function getStudioWorkDate(ms = getTrustedNowMs(), shiftStartTime = DEFAULT_POLICY.shift_start_time) {
  const t = getTrustedParts(ms);
  const startM =
    parseTimeMinutes(shiftStartTime) ?? parseTimeMinutes(DEFAULT_POLICY.shift_start_time) ?? 570;
  const curM = t.hourNum * 60 + t.minuteNum;
  if (curM < startM) {
    const prev = new Date(Date.UTC(Number(t.year), Number(t.month) - 1, Number(t.day) - 1));
    return `${prev.getUTCFullYear()}-${String(prev.getUTCMonth() + 1).padStart(2, '0')}-${String(prev.getUTCDate()).padStart(2, '0')}`;
  }
  return `${t.year}-${t.month}-${t.day}`;
}

function isInOvernightWindow(policy = DEFAULT_POLICY, ms = getTrustedNowMs()) {
  const startM =
    parseTimeMinutes(policy?.shift_start_time) ?? parseTimeMinutes(DEFAULT_POLICY.shift_start_time) ?? 570;
  const cutoffM =
    parseTimeMinutes(policy?.shift_cutoff_time) ?? parseTimeMinutes(DEFAULT_POLICY.shift_cutoff_time) ?? 1140;
  if (startM === cutoffM) return false;
  const t = getTrustedParts(ms);
  const curM = t.hourNum * 60 + t.minuteNum;
  if (startM < cutoffM) {
    return curM >= cutoffM || curM < startM;
  }
  return curM >= cutoffM && curM < startM;
}

function formatDurationHms(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds || 0)));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  return `${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m ${String(rem).padStart(2, '0')}s`;
}

module.exports = {
  DEFAULT_SERVER_URL,
  DEFAULT_STUDIO_TIMEZONE,
  COMPANY_EMAIL,
  COMPANY_PHONE,
  BRANCHES,
  DESIGNATIONS,
  DEFAULT_POLICY,
  setTrustedFloorMs,
  setTrustedClockAnchor,
  isClockAnchored,
  getStudioTimeZone,
  getTrustedNowMs,
  getTrustedClockOffsetMs,
  getTrustedParts,
  parseTimeMinutes,
  sanitizeUsername,
  nowIsoSeconds,
  todayDateStr,
  getStudioWorkDate,
  isInOvernightWindow,
  formatDurationHms,
};
