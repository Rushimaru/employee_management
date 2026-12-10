export const COMPANY_EMAIL = 'info@tripolystudio.com';
export const COMPANY_PHONE = '9898371717';
export const ADMIN_EMAIL = 'Prachit@tripolystudio.com';
export const ADDITIONAL_ADMIN_EMAIL = 'Vishal@tripolystudio.com';
export const ADMIN_PHONE = '9898869160';
export const REPORT_EMAILS = [COMPANY_EMAIL, ADMIN_EMAIL, ADDITIONAL_ADMIN_EMAIL];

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

export function todayIso() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function yesterdayIso() {
  const d = new Date(Date.now() - 86400000);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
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
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

export function combineDateAnd12hToIso(dateIso, time12, ampm = 'AM') {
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
  if (!m) return { date: '', time: '', ampm: 'AM', full: '' };
  let h = Number(m[4]);
  const ampm = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  const hh = String(h).padStart(2, '0');
  return {
    date: `${m[1]}-${m[2]}-${m[3]}`,
    time: `${hh}:${m[5]}`,
    ampm,
    full: `${hh}:${m[5]} ${ampm}`,
  };
}
