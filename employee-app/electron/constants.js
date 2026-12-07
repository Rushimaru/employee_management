const DEFAULT_SERVER_URL = 'https://employee-api.theboxsync.com';

const COMPANY_EMAIL = 'info@tripolystudio.com';
const COMPANY_PHONE = '9898371717';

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
  allow_render_mode: true,
  render_cpu_threshold: 60,
};

function sanitizeUsername(username) {
  const cleaned = String(username || '')
    .trim()
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/^[._]+|[._]+$/g, '');
  return cleaned || 'unknown_user';
}

function nowIsoSeconds() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function todayDateStr() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

module.exports = {
  DEFAULT_SERVER_URL,
  COMPANY_EMAIL,
  COMPANY_PHONE,
  DESIGNATIONS,
  DEFAULT_POLICY,
  sanitizeUsername,
  nowIsoSeconds,
  todayDateStr,
};
