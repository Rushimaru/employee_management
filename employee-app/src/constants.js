export const COMPANY_EMAIL = 'info@tripolystudio.com';
export const COMPANY_PHONE = '9898371717';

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

export function todayIso() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function nowTime12h() {
  const d = new Date();
  let h = d.getHours();
  const ampm = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  const m = String(d.getMinutes()).padStart(2, '0');
  return { time: `${String(h).padStart(2, '0')}:${m}`, ampm };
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
