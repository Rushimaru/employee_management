export const COMPANY_EMAIL = 'info@tripolystudio.com';
export const COMPANY_PHONE = '9898371717';

export const BRANCHES = ['Ahmedabad', 'Surat', 'Gurgaon', 'Bangalore'];

export const DESIGNATIONS = [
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

export function formatHms(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds || 0)));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export function formatDurationHms(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds || 0)));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  return `${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m ${String(rem).padStart(2, '0')}s`;
}

let trustedOffsetMs = 0;
let trustedTimeZone = 'Asia/Kolkata';

export function setTrustedClock({ offsetMs = 0, timeZone = '' } = {}) {
  if (Number.isFinite(Number(offsetMs))) {
    trustedOffsetMs = Number(offsetMs);
  }
  if (timeZone && typeof timeZone === 'string') {
    trustedTimeZone = timeZone;
  }
}

function getTrustedParts(ms = Date.now() + trustedOffsetMs) {
  const d = new Date(ms);
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: trustedTimeZone,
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
        hourNum: Number(map.hour),
        hour: map.hour,
        minute: map.minute,
        second: map.second,
      };
    }
  } catch {
    // Fallback to local clock formatting
  }
  const p = (n) => String(n).padStart(2, '0');
  return {
    year: String(d.getFullYear()),
    month: p(d.getMonth() + 1),
    day: p(d.getDate()),
    hourNum: d.getHours(),
    hour: p(d.getHours()),
    minute: p(d.getMinutes()),
    second: p(d.getSeconds()),
  };
}

export function todayIso() {
  const t = getTrustedParts();
  return `${t.year}-${t.month}-${t.day}`;
}

export function nowTime12h() {
  const t = getTrustedParts();
  let h = t.hourNum;
  const ampm = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return { time: `${String(h).padStart(2, '0')}:${t.minute}`, ampm };
}

export function splitTime12h(str) {
  const raw = String(str || '').trim().toUpperCase();
  if (!raw) return { time: '', ampm: 'AM' };
  const match = raw.match(/^(\d{1,2}:\d{2})\s*(AM|PM)$/i);
  if (match) return { time: match[1], ampm: match[2].toUpperCase() };
  return { time: raw, ampm: 'AM' };
}

export function sanitizeUsername(username) {
  const cleaned = String(username || '')
    .trim()
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/^[._]+|[._]+$/g, '');
  return cleaned || 'unknown_user';
}

export function formatDateDmy(val) {
  const s = String(val || '').trim();
  if (!s) return '-';
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  return s;
}

export function formatDateTimeDmy(val) {
  const s = String(val || '').trim();
  if (!s) return '-';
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

export function nowIsoSeconds() {
  const t = getTrustedParts();
  return `${t.year}-${t.month}-${t.day}T${t.hour}:${t.minute}:${t.second}`;
}

export function combineDateAnd12hToIso(dateIso, time12, ampm) {
  const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test(String(dateIso || '').trim())
    ? String(dateIso).trim()
    : todayIso();
  const m = String(time12 || '').trim().match(/^(\d{1,2}):(\d{2})(?:\s*(AM|PM))?$/i);
  if (!m) return '';
  let h = Number(m[1]);
  const min = Number(m[2]);
  const ap = (m[3] || ampm || 'AM').toUpperCase();
  if (h < 1 || h > 12 || min < 0 || min > 59) return '';
  if (ap === 'PM' && h < 12) h += 12;
  if (ap === 'AM' && h === 12) h = 0;
  return `${cleanDate}T${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}:00`;
}

export function splitIsoTo12h(isoStr) {
  const m = String(isoStr || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
  if (!m) return { date: '', time: '', ampm: 'AM' };
  let h = Number(m[4]);
  const ampm = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return {
    date: `${m[1]}-${m[2]}-${m[3]}`,
    time: `${String(h).padStart(2, '0')}:${m[5]}`,
    ampm,
  };
}
