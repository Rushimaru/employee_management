import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ADDITIONAL_ADMIN_EMAIL,
  ADMIN_EMAIL,
  ADMIN_PHONE,
  BRANCHES,
  COMPANY_PHONE,
  DESIGNATIONS,
  REPORT_EMAILS,
  combineDateAnd12hToIso,
  formatDateDmy,
  formatDateTimeDmy,
  nowIsoSeconds,
  splitIsoTo12h,
  todayIso,
  yesterdayIso,
} from './constants';
import { DatePickerInput, TimePickerInput } from './components/Pickers';
import logoImg from '../assets/tripoly_logo_banner.webp';

const api = window.tripolyAdmin;

const STATUS_OPTIONS = [
  { value: 'Completed', className: 'status-completed', pillClass: 'pill-ok' },
  { value: 'In Progress', className: 'status-progress', pillClass: 'pill-blue' },
  { value: 'Not Started', className: 'status-leave', pillClass: 'pill-muted' },
  { value: 'On Hold', className: 'status-half', pillClass: 'pill-warn' },
  { value: 'Blocked', className: 'status-blocked', pillClass: 'pill-danger' },
];

const POLICY_PRESETS = [
  { name: 'Strict', desc: '30s idle • 300s shot', idle: 30, shot: 300 },
  { name: 'Standard', desc: '60s idle • 600s shot', idle: 60, shot: 600 },
  { name: 'Fast Check', desc: '15s idle • 60s shot', idle: 15, shot: 60 },
  { name: 'No Captures', desc: '60s idle • 0s shot', idle: 60, shot: 0 },
];

const PAGE_META = {
  approvals: {
    title: 'PC Approvals & Access Control',
    sub: 'Approve new workstations, inspect device metadata, and manage active access',
  },
  employees: {
    title: 'Employees & Work Logs',
    sub: 'Manage team roles, per-user policies, and multi-project daily work records',
  },
  policy: {
    title: 'Global Tracking Policy',
    sub: 'Configure idle detection and background screenshot capture in seconds',
  },
  sessions: {
    title: 'Sessions & Activity Breakdown',
    sub: 'Inspect active vs idle durations, session ratios, and shutdown events',
  },
  screenshots: {
    title: 'Screenshots Gallery',
    sub: 'Browse captures by date and employee in Grid or Table mode with full zoom',
  },
  reports: {
    title: 'Reports & Excel Exports',
    sub: 'Generate Master & per-user Excel workbooks or share formatted summaries',
  },
};

function NavIcon({ name }) {
  switch (name) {
    case 'approvals':
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
          <path d="M9 12l2 2 4-4" />
        </svg>
      );
    case 'employees':
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
      );
    case 'policy':
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.604.852.997 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </svg>
      );
    case 'sessions':
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="12" cy="12" r="10" />
          <polyline points="12 6 12 12 16 14" />
        </svg>
      );
    case 'screenshots':
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
          <circle cx="8.5" cy="8.5" r="1.5" />
          <polyline points="21 15 16 10 5 21" />
        </svg>
      );
    default:
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <polyline points="14 2 14 8 20 8" />
          <line x1="16" y1="13" x2="8" y2="13" />
          <line x1="16" y1="17" x2="8" y2="17" />
        </svg>
      );
  }
}

function getStatusPillClass(status) {
  const found = STATUS_OPTIONS.find((s) => s.value === status);
  return found ? found.pillClass : 'pill-muted';
}

function getApprovalPill(status) {
  const s = String(status || '').toLowerCase();
  if (s === 'approved') return 'pill-ok';
  if (s === 'pending') return 'pill-warn';
  if (s === 'rejected' || s === 'disabled') return 'pill-danger';
  return 'pill-muted';
}

function getProjectList(rec) {
  if (Array.isArray(rec?.projects) && rec.projects.length) return rec.projects;
  return String(rec?.project || '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
}

function normalizePolicy(raw) {
  const src = raw || {};
  let shotSec = src.screenshot_interval_seconds;
  if (shotSec === undefined || shotSec === null) {
    if (src.screenshot_interval_minutes !== undefined && src.screenshot_interval_minutes !== null) {
      shotSec = Number(src.screenshot_interval_minutes) * 60;
    } else {
      shotSec = 600;
    }
  }
  return {
    idle_threshold_seconds: Math.max(5, Number.parseInt(src.idle_threshold_seconds ?? 60, 10) || 60),
    screenshot_interval_seconds: Math.max(0, Number.parseInt(shotSec, 10) || 0),
    pause_screenshots_when_idle: Boolean(src.pause_screenshots_when_idle ?? true),
    shift_start_time: String(src.shift_start_time || '09:30'),
    shift_cutoff_time: String(src.shift_cutoff_time || '19:00'),
    lunch_start_time: String(src.lunch_start_time || '13:30'),
    lunch_end_time: String(src.lunch_end_time || '14:30'),
    render_cpu_threshold: Math.max(20, Math.min(95, Number.parseInt(src.render_cpu_threshold ?? 60, 10) || 60)),
  };
}

function getSystemStatusPill(status) {
  const s = String(status || 'Offline').trim();
  if (s === 'Active') return 'pill-ok';
  if (s === 'Rendering' || s === 'Lunch Break') return 'pill-blue';
  if (s === 'Idle') return 'pill-warn';
  return 'pill-muted';
}

function formatSessionReason(reason) {
  if (!reason) return 'Active / Running';
  if (reason === 'system_close' || reason === 'shutdown' || reason === 'recovered_power_loss') {
    return 'System Close';
  }
  if (reason === 'manual_logout') return 'Manual Logout';
  if (reason === 'day_rollover') return 'Day Rollover';
  return reason;
}

function fmtDuration(sec) {
  const s = Math.max(0, Number(sec || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = Math.floor(s % 60);
  return `${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m ${String(rem).padStart(2, '0')}s`;
}

function formatBytes(bytes) {
  const b = Math.max(0, Number(bytes || 0));
  if (b >= 1024 * 1024 * 1024) return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(2)} MB`;
  if (b >= 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${b} B`;
}

function formatMonthLabel(ym) {
  const m = String(ym || '').trim().match(/^(\d{4})-(\d{2})$/);
  if (!m) return ym || '-';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const idx = Number(m[2]) - 1;
  const monName = months[idx] || m[2];
  return `${m[2]}/${m[1]} (${monName} ${m[1]})`;
}

function PaginationBar({ page, totalPages, totalItems, pageSize, onPageChange, itemLabel = 'captures' }) {
  if (totalItems === 0) return null;
  const startItem = (page - 1) * pageSize + 1;
  const endItem = Math.min(totalItems, page * pageSize);

  const pageNums = [];
  if (totalPages <= 7) {
    for (let i = 1; i <= totalPages; i += 1) pageNums.push(i);
  } else {
    pageNums.push(1);
    const left = Math.max(2, page - 1);
    const right = Math.min(totalPages - 1, page + 1);
    if (left > 2) pageNums.push('ellipsis-left');
    for (let i = left; i <= right; i += 1) pageNums.push(i);
    if (right < totalPages - 1) pageNums.push('ellipsis-right');
    pageNums.push(totalPages);
  }

  return (
    <div className="pagination-bar">
      <div className="pagination-info">
        <span>
          Showing <strong>{startItem}–{endItem}</strong> of <strong>{totalItems}</strong> {itemLabel}
        </span>
        <span className="pagination-page-badge">
          Page {page} of {totalPages}
        </span>
      </div>
      <div className="pagination-controls">
        <button
          type="button"
          className="page-btn"
          disabled={page <= 1}
          onClick={() => onPageChange(1)}
        >
          « First
        </button>
        <button
          type="button"
          className="page-btn"
          disabled={page <= 1}
          onClick={() => onPageChange(Math.max(1, page - 1))}
        >
          ‹ Previous
        </button>
        {pageNums.map((item) =>
          typeof item === 'string' ? (
            <span key={item} className="page-ellipsis">
              …
            </span>
          ) : (
            <button
              key={item}
              type="button"
              className={`page-btn page-num ${item === page ? 'active' : ''}`}
              onClick={() => onPageChange(item)}
            >
              {item}
            </button>
          )
        )}
        <button
          type="button"
          className="page-btn"
          disabled={page >= totalPages}
          onClick={() => onPageChange(Math.min(totalPages, page + 1))}
        >
          Next ›
        </button>
        <button
          type="button"
          className="page-btn"
          disabled={page >= totalPages}
          onClick={() => onPageChange(totalPages)}
        >
          Last »
        </button>
      </div>
    </div>
  );
}

function PageLoader({ title = 'Loading data...', subtitle = 'Fetching latest records from server...', compact = false }) {
  return (
    <div className="page-loader-card" style={compact ? { padding: '36px 20px', border: 'none', boxShadow: 'none' } : undefined}>
      <span className="spinner" aria-hidden="true" />
      <div className="page-loader-title">{title}</div>
      <div className="page-loader-sub">{subtitle}</div>
    </div>
  );
}

function SplitAuthLayout({ subtitle, children }) {
  return (
    <div className="auth-shell">
      <aside className="auth-hero">
        <div>
          <span className="auth-hero-badge">{subtitle}</span>
          <div style={{ marginTop: 18, maxWidth: 270 }}>
            <div className="brand-logo-box">
              <img src={logoImg} alt="TriPoly Studio" className="brand-wordmark" />
            </div>
            <div style={{ color: '#93c5fd', fontSize: 13, marginTop: 10, fontWeight: 600 }}>
              Enterprise Workforce Control Center
            </div>
          </div>
          <p>
            Manage registered employee workstations, live idle &amp; screenshot seconds policies, multi-project daily
            work logs, and automated Excel reports.
          </p>
          <div className="auth-feature-list">
            <div className="auth-feature-item">✓ One-click PC ID approvals &amp; workstation revocation</div>
            <div className="auth-feature-item">✓ Seconds-granular global &amp; per-employee policies</div>
            <div className="auth-feature-item">✓ Multi-project daily logs with Calendar &amp; Watch pickers</div>
            <div className="auth-feature-item">✓ Cloud Screenshot Gallery &amp; Master Excel generation</div>
          </div>
        </div>
        <div style={{ fontSize: 12, color: '#94a3b8' }}>
          <div>Admin: {ADMIN_EMAIL}</div>
          <div style={{ marginTop: 3 }}>Support: {COMPANY_PHONE}</div>
        </div>
      </aside>
      <main className="auth-form-pane">{children}</main>
    </div>
  );
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [loggedIn, setLoggedIn] = useState(false);
  const [serverUrl, setServerUrl] = useState('https://employee-api.theboxsync.com');
  const [adminConfigured, setAdminConfigured] = useState(true);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [toast, setToast] = useState({ text: '', isError: false });
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [manualRefreshing, setManualRefreshing] = useState(false);
  const [sessLoading, setSessLoading] = useState(false);
  const [repLoading, setRepLoading] = useState(false);

  const [activePage, setActivePage] = useState('approvals');
  const [employees, setEmployees] = useState([]);
  const [records, setRecords] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [allSessions, setAllSessions] = useState([]);
  const [screenshots, setScreenshots] = useState([]);
  const [allScreenshots, setAllScreenshots] = useState([]);
  const [policy, setPolicy] = useState({
    idle_threshold_seconds: 60,
    screenshot_interval_seconds: 600,
    pause_screenshots_when_idle: true,
    shift_start_time: '09:30',
    shift_cutoff_time: '19:00',
    lunch_start_time: '13:30',
    lunch_end_time: '14:30',
    render_cpu_threshold: 60,
  });

  // Page 1: Approvals
  const [reqSearch, setReqSearch] = useState('');
  const [reqFilter, setReqFilter] = useState('all');
  const [reqBranch, setReqBranch] = useState('all');

  // Page 2: Employees & Work Data
  const [empSearch, setEmpSearch] = useState('');
  const [empBranch, setEmpBranch] = useState('all');
  const [selectedEmpId, setSelectedEmpId] = useState('');
  const [empDetailTab, setEmpDetailTab] = useState('work');
  const [empSubDate, setEmpSubDate] = useState(todayIso());
  const [recordStatusFilter, setRecordStatusFilter] = useState('all');
  const [recordSearch, setRecordSearch] = useState('');
  const [empWorkPage, setEmpWorkPage] = useState(1);
  const [empSessPage, setEmpSessPage] = useState(1);
  const [editEmpModal, setEditEmpModal] = useState(null);
  const [workModal, setWorkModal] = useState(null);
  const [deleteConfirmModal, setDeleteConfirmModal] = useState(null);

  // Page 4: Sessions
  const [sessBranch, setSessBranch] = useState('all');
  const [sessDate, setSessDate] = useState(todayIso());
  const [sessEmpId, setSessEmpId] = useState('');
  const [sessPage, setSessPage] = useState(1);

  // Page 5: Screenshots
  const [shotBranch, setShotBranch] = useState('all');
  const [shotDate, setShotDate] = useState(todayIso());
  const [shotEmpId, setShotEmpId] = useState('');
  const [shotViewMode, setShotViewMode] = useState('grid');
  const [selectedShotId, setSelectedShotId] = useState('');
  const [shotPreviewUrl, setShotPreviewUrl] = useState('');
  const [shotThumbs, setShotThumbs] = useState({});
  const shotThumbsRef = useRef({});
  const inFlightThumbsRef = useRef(new Set());
  const fullPreviewCacheRef = useRef(new Map());
  const [shotPage, setShotPage] = useState(1);
  const [empShotPage, setEmpShotPage] = useState(1);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [storageStats, setStorageStats] = useState(null);
  const [archiveModal, setArchiveModal] = useState(null);

  // Page 6: Reports & Excel
  const [excelDir, setExcelDir] = useState('');
  const [repBranch, setRepBranch] = useState('all');
  const [repDate, setRepDate] = useState(todayIso());
  const [repEmpName, setRepEmpName] = useState('All Employees');
  const [repText, setRepText] = useState('');

  // Password modal
  const [pwModalOpen, setPwModalOpen] = useState(false);
  const [newAdminPw, setNewAdminPw] = useState('');

  const lastFocusSyncRef = useRef(0);

  const isAdminAuthErrorMsg = useCallback((msg) => {
    const s = String(msg || '');
    return (
      s.includes('Invalid or expired Admin token') ||
      s.includes('Session expired') ||
      s.includes('signed in on another device') ||
      s.includes('Missing bearer token') ||
      s.includes('HTTP 401')
    );
  }, []);

  const redirectToLoginForSession = useCallback((reasonMsg = '') => {
    setLoggedIn(false);
    setHasLoadedOnce(false);
    setManualRefreshing(false);
    setIsRefreshing(false);
    setEditEmpModal(null);
    setWorkModal(null);
    setDeleteConfirmModal(null);
    setArchiveModal(null);
    setLightboxOpen(false);
    setPwModalOpen(false);
    setToast({ text: '', isError: false });
    setAuthError(
      reasonMsg || 'Logged out: Admin signed in on another device or session expired. Please sign in again.'
    );
  }, []);

  const showToast = useCallback(
    (msg, isError = false) => {
      if (isError && isAdminAuthErrorMsg(msg)) {
        redirectToLoginForSession('Logged out: Admin signed in on another device or session expired.');
        return;
      }
      setToast({ text: String(msg || ''), isError });
      setTimeout(() => setToast({ text: '', isError: false }), 3400);
    },
    [isAdminAuthErrorMsg, redirectToLoginForSession]
  );

  useEffect(() => {
    if (typeof api.onSessionExpired !== 'function') return undefined;
    return api.onSessionExpired((payload) => {
      redirectToLoginForSession(
        payload?.message || 'Logged out: Admin signed in on another device or session expired.'
      );
    });
  }, [redirectToLoginForSession]);

  const refreshAll = useCallback(async (showLoader = false) => {
    setIsRefreshing(true);
    if (showLoader) setManualRefreshing(true);
    try {
      const data = await api.fetchDashboardData();
      const empList = data.employees || [];
      setEmployees(empList);
      setSelectedEmpId((prev) =>
        prev && empList.some((e) => e.employee_id === prev) ? prev : ''
      );
      setRecords(data.records || []);
      const sessList = data.sessions || [];
      setSessions(sessList);
      setAllSessions(sessList);
      const shotList = data.screenshots || [];
      setScreenshots(shotList);
      setAllScreenshots(shotList);
      setSelectedShotId((prev) =>
        prev && shotList.some((s) => s.screenshot_id === prev) ? prev : shotList[0]?.screenshot_id || ''
      );
      if (data.policy) setPolicy(normalizePolicy(data.policy));
      try {
        if (typeof api.fetchStorageStats === 'function') {
          const stats = await api.fetchStorageStats();
          setStorageStats(stats);
        }
      } catch {
        // Ignore storage stats fetch failure if backend is older
      }
      setHasLoadedOnce(true);
    } catch (err) {
      if (err?.status === 401 || isAdminAuthErrorMsg(err?.message)) {
        redirectToLoginForSession('Logged out: Admin signed in on another device or session expired.');
      } else {
        showToast(err.message || 'Refresh failed', true);
      }
    } finally {
      setIsRefreshing(false);
      setManualRefreshing(false);
    }
  }, [showToast, isAdminAuthErrorMsg, redirectToLoginForSession]);

  useEffect(() => {
    (async () => {
      try {
        const st = await api.getSettings();
        if (st.server_url) setServerUrl(st.server_url);
        setExcelDir(st.excel_output_dir || '');
        if (st.server_url) {
          try {
            const h = await api.checkHealth(st.server_url);
            setAdminConfigured(Boolean(h.admin_configured));
          } catch {
            // offline until checked
          }
        }
        if (st.admin_token) {
          try {
            setLoggedIn(true);
            await refreshAll(true);
          } catch {
            setLoggedIn(false);
          }
        }
      } finally {
        setAuthReady(true);
      }
    })();
  }, [refreshAll]);

  useEffect(() => {
    if (!loggedIn) return undefined;
    const id = setInterval(() => {
      refreshAll(false);
    }, 30000);
    const onFocus = () => {
      const now = Date.now();
      if (now - lastFocusSyncRef.current < 5000) return;
      lastFocusSyncRef.current = now;
      refreshAll(false);
    };
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(id);
      window.removeEventListener('focus', onFocus);
    };
  }, [loggedIn, refreshAll]);

  useEffect(() => {
    shotThumbsRef.current = shotThumbs;
  }, [shotThumbs]);

  useEffect(() => {
    if (!selectedShotId) {
      setShotPreviewUrl('');
      return undefined;
    }
    const cachedFull = fullPreviewCacheRef.current.get(selectedShotId);
    if (cachedFull) {
      setShotPreviewUrl(cachedFull);
      return undefined;
    }
    if (shotThumbsRef.current[selectedShotId]) {
      setShotPreviewUrl(shotThumbsRef.current[selectedShotId]);
    }
    let cancelled = false;
    api
      .fetchScreenshotDataUrl(selectedShotId)
      .then((url) => {
        if (cancelled) return;
        if (url) {
          fullPreviewCacheRef.current.set(selectedShotId, url);
          if (fullPreviewCacheRef.current.size > 20) {
            const oldest = fullPreviewCacheRef.current.keys().next().value;
            fullPreviewCacheRef.current.delete(oldest);
          }
        }
        setShotPreviewUrl(url || '');
      })
      .catch(() => {
        if (!cancelled) setShotPreviewUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [selectedShotId]);

  const kpis = useMemo(() => {
    const today = todayIso();
    const pendingCnt = employees.filter((e) => e.approval_status === 'pending').length;
    const approvedCnt = employees.filter((e) => e.approval_status === 'approved').length;
    const rejectedCnt = employees.filter((e) => e.approval_status === 'rejected').length;
    const disabledCnt = employees.filter((e) => e.approval_status === 'disabled').length;
    const todaySess = sessions.filter((s) => s.work_date === today);
    const actSec = todaySess.reduce((acc, s) => acc + Number(s.active_seconds || 0), 0);
    const renderSec = todaySess.reduce((acc, s) => acc + Number(s.render_seconds || 0), 0);
    const idleSec = todaySess.reduce((acc, s) => acc + Number(s.idle_seconds || 0), 0);
    const todayShots = screenshots.filter((sh) => sh.work_date === today).length;
    const pendingDeleteCnt = records.filter((r) => r.delete_status === 'pending_delete').length;
    return {
      pendingCnt,
      pendingDeleteCnt,
      approvedCnt,
      rejectedCnt,
      disabledCnt,
      todaySessCount: todaySess.length,
      actSec,
      renderSec,
      idleSec,
      todayShots,
    };
  }, [employees, sessions, screenshots, records]);

  const pendingDeleteRecords = useMemo(
    () => records.filter((r) => r.delete_status === 'pending_delete'),
    [records]
  );

  const empBranchMap = useMemo(() => {
    const map = new Map();
    for (const e of employees) {
      map.set(e.employee_id, e.branch || 'Ahmedabad');
    }
    return map;
  }, [employees]);

  const filteredRequests = useMemo(() => {
    const q = reqSearch.trim().toLowerCase();
    return [...employees]
      .sort((a, b) => {
        const ap = a.approval_status === 'pending' ? 0 : 1;
        const bp = b.approval_status === 'pending' ? 0 : 1;
        if (ap !== bp) return ap - bp;
        return String(a.name || '').localeCompare(String(b.name || ''));
      })
      .filter((e) => {
        const st = String(e.approval_status || '').toLowerCase();
        if (reqFilter !== 'all' && st !== reqFilter) return false;
        if (reqBranch !== 'all' && (e.branch || 'Ahmedabad') !== reqBranch) return false;
        if (!q) return true;
        return `${e.name || ''} ${e.branch || 'Ahmedabad'} ${e.pc_id || ''} ${e.hostname || ''} ${e.last_ip || ''}`
          .toLowerCase()
          .includes(q);
      });
  }, [employees, reqSearch, reqFilter, reqBranch]);

  const empPageEmployees = useMemo(() => {
    const sorted = [...employees].sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
    if (empBranch === 'all') return sorted;
    return sorted.filter((e) => (e.branch || 'Ahmedabad') === empBranch);
  }, [employees, empBranch]);

  const sessBranchEmployees = useMemo(() => {
    const sorted = [...employees].sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
    if (sessBranch === 'all') return sorted;
    return sorted.filter((e) => (e.branch || 'Ahmedabad') === sessBranch);
  }, [employees, sessBranch]);

  const visibleSessions = useMemo(() => {
    return allSessions.filter((s) => {
      if (sessDate && s.work_date !== sessDate) return false;
      if (sessEmpId && s.employee_id !== sessEmpId) return false;
      if (sessBranch !== 'all' && (empBranchMap.get(s.employee_id) || 'Ahmedabad') !== sessBranch) return false;
      return true;
    });
  }, [allSessions, sessDate, sessEmpId, sessBranch, empBranchMap]);

  const sessPageSize = 25;
  const totalSessPages = Math.max(1, Math.ceil(visibleSessions.length / sessPageSize));
  const safeSessPage = Math.min(sessPage, totalSessPages);
  const pagedSessions = useMemo(() => {
    const start = (safeSessPage - 1) * sessPageSize;
    return visibleSessions.slice(start, start + sessPageSize);
  }, [visibleSessions, safeSessPage, sessPageSize]);

  useEffect(() => {
    setSessPage(1);
  }, [sessDate, sessEmpId, sessBranch]);

  const filteredEmployees = useMemo(() => {
    const q = empSearch.trim().toLowerCase();
    const sorted = [...employees].sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
    return sorted.filter((e) => {
      if (shotBranch !== 'all' && (e.branch || 'Ahmedabad') !== shotBranch) return false;
      if (!q) return true;
      return `${e.name || ''} ${e.branch || 'Ahmedabad'} ${e.role || ''} ${e.pc_id || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [employees, empSearch, shotBranch]);

  const visibleScreenshots = useMemo(() => {
    return allScreenshots.filter((sh) => {
      if (shotDate && sh.work_date !== shotDate) return false;
      if (shotEmpId && sh.employee_id !== shotEmpId) return false;
      if (shotBranch !== 'all' && (empBranchMap.get(sh.employee_id) || 'Ahmedabad') !== shotBranch) return false;
      return true;
    });
  }, [allScreenshots, shotDate, shotEmpId, shotBranch, empBranchMap]);

  const visibleAllScreenshots = useMemo(() => {
    if (shotBranch === 'all') return allScreenshots;
    return allScreenshots.filter((sh) => (empBranchMap.get(sh.employee_id) || 'Ahmedabad') === shotBranch);
  }, [allScreenshots, shotBranch, empBranchMap]);

  const shotCountsByEmp = useMemo(() => {
    const todayKey = todayIso();
    const totalByEmp = new Map();
    const todayByEmp = new Map();
    let visibleTotal = 0;
    let visibleToday = 0;
    for (const sh of allScreenshots) {
      totalByEmp.set(sh.employee_id, (totalByEmp.get(sh.employee_id) || 0) + 1);
      if (sh.work_date === todayKey) {
        todayByEmp.set(sh.employee_id, (todayByEmp.get(sh.employee_id) || 0) + 1);
      }
      if (shotBranch === 'all' || (empBranchMap.get(sh.employee_id) || 'Ahmedabad') === shotBranch) {
        visibleTotal += 1;
        if (sh.work_date === todayKey) visibleToday += 1;
      }
    }
    return { totalByEmp, todayByEmp, visibleTotal, visibleToday };
  }, [allScreenshots, shotBranch, empBranchMap]);

  const shotPageSize = shotViewMode === 'grid' ? 24 : 50;
  const totalShotPages = Math.max(1, Math.ceil(visibleScreenshots.length / shotPageSize));
  const safeShotPage = Math.min(shotPage, totalShotPages);
  const pagedScreenshots = useMemo(() => {
    const start = (safeShotPage - 1) * shotPageSize;
    return visibleScreenshots.slice(start, start + shotPageSize);
  }, [visibleScreenshots, safeShotPage, shotPageSize]);

  useEffect(() => {
    setShotPage(1);
  }, [shotDate, shotEmpId, shotBranch, shotViewMode]);

  useEffect(() => {
    setEmpShotPage(1);
  }, [selectedEmpId, empSubDate, empBranch]);

  const repBranchEmployees = useMemo(() => {
    const sorted = [...employees].sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
    if (repBranch === 'all') return sorted;
    return sorted.filter((e) => (e.branch || 'Ahmedabad') === repBranch);
  }, [employees, repBranch]);

  const selectedEmployee = useMemo(
    () => (selectedEmpId ? employees.find((e) => e.employee_id === selectedEmpId) || null : null),
    [employees, selectedEmpId]
  );

  const selectedEmpRecords = useMemo(() => {
    const q = recordSearch.trim().toLowerCase();
    return records.filter((r) => {
      if (selectedEmployee) {
        if (r.employee_id !== selectedEmployee.employee_id) return false;
      } else if (empBranch !== 'all') {
        if ((empBranchMap.get(r.employee_id) || 'Ahmedabad') !== empBranch) return false;
      }
      if (empSubDate && r.work_date !== empSubDate) return false;
      if (recordStatusFilter !== 'all' && r.status !== recordStatusFilter) return false;
      if (!q) return true;
      return `${r.employee_name || ''} ${r.work_date || ''} ${formatDateDmy(r.work_date)} ${r.project || ''} ${r.task || ''} ${r.remarks || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [records, selectedEmployee, empBranch, empBranchMap, empSubDate, recordStatusFilter, recordSearch]);

  const selectedEmpSessions = useMemo(() => {
    return allSessions.filter((s) => {
      if (selectedEmployee) {
        if (s.employee_id !== selectedEmployee.employee_id) return false;
      } else if (empBranch !== 'all') {
        if ((empBranchMap.get(s.employee_id) || 'Ahmedabad') !== empBranch) return false;
      }
      if (empSubDate && s.work_date !== empSubDate) return false;
      return true;
    });
  }, [allSessions, selectedEmployee, empBranch, empBranchMap, empSubDate]);

  const selectedEmpScreenshots = useMemo(() => {
    return allScreenshots.filter((sh) => {
      if (selectedEmployee) {
        if (sh.employee_id !== selectedEmployee.employee_id) return false;
      } else if (empBranch !== 'all') {
        if ((empBranchMap.get(sh.employee_id) || 'Ahmedabad') !== empBranch) return false;
      }
      if (empSubDate && sh.work_date !== empSubDate) return false;
      return true;
    });
  }, [allScreenshots, selectedEmployee, empBranch, empBranchMap, empSubDate]);

  const selectedEmpStats = useMemo(() => {
    const actSec = selectedEmpSessions.reduce((acc, s) => acc + Number(s.active_seconds || 0), 0);
    const renderSec = selectedEmpSessions.reduce((acc, s) => acc + Number(s.render_seconds || 0), 0);
    const idleSec = selectedEmpSessions.reduce((acc, s) => acc + Number(s.idle_seconds || 0), 0);
    return {
      recCount: selectedEmpRecords.length,
      sessCount: selectedEmpSessions.length,
      shotCount: selectedEmpScreenshots.length,
      actSec,
      renderSec,
      idleSec,
    };
  }, [selectedEmpRecords, selectedEmpSessions, selectedEmpScreenshots]);

  const empRowPageSize = 25;
  const totalEmpWorkPages = Math.max(1, Math.ceil(selectedEmpRecords.length / empRowPageSize));
  const safeEmpWorkPage = Math.min(empWorkPage, totalEmpWorkPages);
  const pagedEmpRecords = useMemo(() => {
    const start = (safeEmpWorkPage - 1) * empRowPageSize;
    return selectedEmpRecords.slice(start, start + empRowPageSize);
  }, [selectedEmpRecords, safeEmpWorkPage, empRowPageSize]);

  const totalEmpSessPages = Math.max(1, Math.ceil(selectedEmpSessions.length / empRowPageSize));
  const safeEmpSessPage = Math.min(empSessPage, totalEmpSessPages);
  const pagedEmpSessions = useMemo(() => {
    const start = (safeEmpSessPage - 1) * empRowPageSize;
    return selectedEmpSessions.slice(start, start + empRowPageSize);
  }, [selectedEmpSessions, safeEmpSessPage, empRowPageSize]);

  useEffect(() => {
    setEmpWorkPage(1);
  }, [selectedEmpId, empSubDate, empBranch, recordStatusFilter, recordSearch]);

  useEffect(() => {
    setEmpSessPage(1);
  }, [selectedEmpId, empSubDate, empBranch]);

  const empShotPageSize = 24;
  const totalEmpShotPages = Math.max(1, Math.ceil(selectedEmpScreenshots.length / empShotPageSize));
  const safeEmpShotPage = Math.min(empShotPage, totalEmpShotPages);
  const pagedEmpScreenshots = useMemo(() => {
    const start = (safeEmpShotPage - 1) * empShotPageSize;
    return selectedEmpScreenshots.slice(start, start + empShotPageSize);
  }, [selectedEmpScreenshots, safeEmpShotPage, empShotPageSize]);

  useEffect(() => {
    if (typeof api.onDownloadProgress !== 'function') return undefined;
    return api.onDownloadProgress((prog) => {
      setArchiveModal((prev) => (prev ? { ...prev, progress: prog } : prev));
    });
  }, []);

  useEffect(() => {
    let targetList = [];
    if (activePage === 'screenshots' && shotViewMode === 'grid') {
      targetList = pagedScreenshots;
    } else if (activePage === 'employees' && empDetailTab === 'screenshots') {
      targetList = pagedEmpScreenshots;
    }
    if (!targetList.length) return undefined;
    let cancelled = false;
    const missing = targetList.filter(
      (sh) => !shotThumbsRef.current[sh.screenshot_id] && !inFlightThumbsRef.current.has(sh.screenshot_id)
    );
    if (!missing.length) return undefined;

    const thumbFetcher =
      typeof api.fetchScreenshotThumb === 'function'
        ? api.fetchScreenshotThumb
        : api.fetchScreenshotDataUrl;

    let cursor = 0;
    const workerCount = Math.min(4, missing.length);
    const workers = Array.from({ length: workerCount }, async () => {
      while (!cancelled) {
        const idx = cursor;
        cursor += 1;
        if (idx >= missing.length) break;
        const sh = missing[idx];
        inFlightThumbsRef.current.add(sh.screenshot_id);
        try {
          const url = await thumbFetcher(sh.screenshot_id);
          if (!cancelled && url) {
            setShotThumbs((prev) => {
              const next = { ...prev, [sh.screenshot_id]: url };
              const keys = Object.keys(next);
              if (keys.length > 160) {
                for (let k = 0; k < keys.length - 160; k += 1) {
                  delete next[keys[k]];
                }
              }
              return next;
            });
          }
        } catch {
          // ignore individual thumbnail fetch error
        } finally {
          inFlightThumbsRef.current.delete(sh.screenshot_id);
        }
      }
    });
    Promise.all(workers);
    return () => {
      cancelled = true;
    };
  }, [activePage, shotViewMode, pagedScreenshots, empDetailTab, pagedEmpScreenshots]);

  const activeLightboxPool = useMemo(
    () => (activePage === 'employees' ? selectedEmpScreenshots : visibleScreenshots),
    [activePage, selectedEmpScreenshots, visibleScreenshots]
  );

  const selectedShotIndex = useMemo(
    () => activeLightboxPool.findIndex((sh) => sh.screenshot_id === selectedShotId),
    [activeLightboxPool, selectedShotId]
  );

  const selectedShot = useMemo(
    () =>
      selectedShotIndex >= 0
        ? activeLightboxPool[selectedShotIndex]
        : allScreenshots.find((sh) => sh.screenshot_id === selectedShotId) || null,
    [activeLightboxPool, selectedShotIndex, allScreenshots, selectedShotId]
  );

  const stepSelectedShot = useCallback(
    (delta) => {
      if (!activeLightboxPool.length) return;
      const cur = selectedShotIndex >= 0 ? selectedShotIndex : 0;
      const next = (cur + delta + activeLightboxPool.length) % activeLightboxPool.length;
      setSelectedShotId(activeLightboxPool[next].screenshot_id);
      if (activePage === 'screenshots') {
        setShotPage(Math.floor(next / shotPageSize) + 1);
      } else if (activePage === 'employees') {
        setEmpShotPage(Math.floor(next / empShotPageSize) + 1);
      }
    },
    [activeLightboxPool, selectedShotIndex, activePage, shotPageSize, empShotPageSize]
  );

  useEffect(() => {
    if (!lightboxOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setLightboxOpen(false);
      else if (e.key === 'ArrowRight') stepSelectedShot(1);
      else if (e.key === 'ArrowLeft') stepSelectedShot(-1);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxOpen, stepSelectedShot]);

  if (!authReady) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, height: '100%', alignItems: 'center', justifyContent: 'center', fontWeight: 700 }}>
        <span className="spinner" />
        <span>Connecting to TRIPOLY Server...</span>
      </div>
    );
  }

  // ---- Login / First-time Setup ----
  if (!loggedIn) {
    const handleCheckServer = async (overrideUrl = null) => {
      const targetUrl = typeof overrideUrl === 'string' ? overrideUrl : serverUrl;
      setAuthError('');
      try {
        const h = await api.checkHealth(targetUrl);
        setAdminConfigured(Boolean(h.admin_configured));
        showToast(
          h.admin_configured ? 'Server connected — enter Admin password' : 'Server connected — create Admin password'
        );
      } catch (err) {
        setAuthError(err.message || 'Cannot reach server');
      }
    };

    const handleAuthSubmit = async (e) => {
      e.preventDefault();
      setAuthError('');
      try {
        if (!adminConfigured) {
          if (password.length < 8) {
            setAuthError('Password must be at least 8 characters.');
            return;
          }
          if (password !== confirmPassword) {
            setAuthError('Passwords do not match.');
            return;
          }
          await api.setupPassword(serverUrl, password);
        } else {
          await api.login(serverUrl, password);
        }
        setPassword('');
        setConfirmPassword('');
        setHasLoadedOnce(false);
        setLoggedIn(true);
        await refreshAll(true);
      } catch (err) {
        setAuthError(err.message || 'Authentication failed');
      }
    };

    return (
      <SplitAuthLayout subtitle="ADMIN CONSOLE">
        <div className="auth-card">
          <h2>{adminConfigured ? 'Admin Sign In' : 'First-Time Admin Setup'}</h2>
          <p className="card-sub" style={{ marginBottom: 18 }}>
            {adminConfigured
              ? 'Sign in to manage workstations, tracking policies, and Excel reports.'
              : 'Create your Admin console password (minimum 8 characters).'}
          </p>

          <form onSubmit={handleAuthSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="field">
              <label>{adminConfigured ? 'Admin Password' : 'New Password'}</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>

            {!adminConfigured && (
              <div className="field">
                <label>Confirm Password</label>
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                />
              </div>
            )}

            {authError && <div className="pill pill-danger">{authError}</div>}

            <button type="submit" className="btn btn-primary" style={{ marginTop: 4 }}>
              {adminConfigured ? 'Sign In →' : 'Create Admin Password →'}
            </button>
          </form>
        </div>
        {toast.text && <div className={`toast ${toast.isError ? 'error' : ''}`}>{toast.text}</div>}
      </SplitAuthLayout>
    );
  }

  // ---- Handlers ----
  const handleApprove = async (empId) => {
    if (!empId) return showToast('Select a device request first', true);
    try {
      await api.approveEmployee(empId);
      await refreshAll();
      showToast('Employee PC approved');
    } catch (err) {
      showToast(err.message, true);
    }
  };

  const handleReject = async (empId, mode) => {
    if (!empId) return showToast('Select a device request first', true);
    try {
      await api.rejectEmployee(empId, mode);
      await refreshAll();
      showToast(`Access marked as ${mode}`);
    } catch (err) {
      showToast(err.message, true);
    }
  };

  const handleApproveRecordDelete = async (recordId) => {
    if (!recordId) return;
    try {
      if (typeof api?.approveRecordDelete !== 'function') {
        throw new Error('Please restart the Admin app so updated Electron preload handlers load.');
      }
      await api.approveRecordDelete(recordId);
      await refreshAll();
      showToast('Project entry deleted');
    } catch (err) {
      showToast(err.message, true);
    }
  };

  const handleRejectRecordDelete = async (recordId) => {
    if (!recordId) return;
    try {
      if (typeof api?.rejectRecordDelete !== 'function') {
        throw new Error('Please restart the Admin app so updated Electron preload handlers load.');
      }
      await api.rejectRecordDelete(recordId);
      await refreshAll();
      showToast('Delete request rejected — entry kept');
    } catch (err) {
      showToast(err.message, true);
    }
  };

  const openEditEmployeeModal = (emp) => {
    const ov = emp.policy_override || {};
    const shotSec =
      ov.screenshot_interval_seconds ??
      (ov.screenshot_interval_minutes !== undefined
        ? Number(ov.screenshot_interval_minutes) * 60
        : policy.screenshot_interval_seconds ?? 600);
    setEditEmpModal({
      employee_id: emp.employee_id,
      name: emp.name || '',
      branch: emp.branch || 'Ahmedabad',
      role: emp.role || DESIGNATIONS[0],
      pc_id: emp.pc_id || '',
      approval_status: emp.approval_status || 'approved',
      useOverride: Boolean(emp.policy_override),
      idle_threshold_seconds: String(ov.idle_threshold_seconds ?? policy.idle_threshold_seconds ?? 60),
      screenshot_interval_seconds: String(shotSec),
    });
  };

  const openWorkModal = (empId, initialRec = null) => {
    const emp = employees.find((e) => e.employee_id === empId);
    if (!emp) return showToast('Select an employee first', true);
    const r = initialRec || {};
    const parsedProjects = getProjectList(r);
    const stSplit = splitIsoTo12h(r.started_at);
    const endSplit = splitIsoTo12h(r.completed_at);
    setWorkModal({
      record_id: r.record_id || '',
      employee_id: emp.employee_id,
      employee_name: emp.name,
      work_date: r.work_date || todayIso(),
      projects: parsedProjects,
      projectDraft: '',
      project_start_time: stSplit.full || '',
      project_end_time: endSplit.full || '',
      preserved_started_at: r.started_at || '',
      preserved_completed_at: r.completed_at || '',
      office_in: r.office_in || '',
      desktop_in: r.desktop_in || '',
      system_out: r.system_out || '',
      lunch_time: r.lunch_time || '1:30 PM to 2:30 PM',
      work_hours: r.work_hours ?? '',
      status: r.status || 'Completed',
      task: r.task || '',
      remarks: r.remarks || '',
    });
  };

  const applySessFilterInstant = (nextDate = sessDate, nextEmpId = sessEmpId, nextBranch = sessBranch) => {
    setSessDate(nextDate);
    setSessEmpId(nextEmpId);
    setSessBranch(nextBranch);
    setSessPage(1);
  };

  const loadSessions = async (dateVal = sessDate, empIdVal = sessEmpId) => {
    setSessDate(dateVal);
    setSessEmpId(empIdVal);
    setSessPage(1);
    setSessLoading(true);
    try {
      const list = await api.listSessions({ workDate: String(dateVal || '').trim(), employeeId: empIdVal || '' });
      setSessions(list);
    } catch (err) {
      showToast(err.message, true);
    } finally {
      setSessLoading(false);
    }
  };

  const applyShotFilterInstant = (nextDate = shotDate, nextEmpId = shotEmpId, nextBranch = shotBranch) => {
    setShotDate(nextDate);
    setShotEmpId(nextEmpId);
    setShotBranch(nextBranch);
    setShotPage(1);
    const matched = allScreenshots.filter((s) => {
      if (nextDate && s.work_date !== nextDate) return false;
      if (nextEmpId && s.employee_id !== nextEmpId) return false;
      if (nextBranch !== 'all' && (empBranchMap.get(s.employee_id) || 'Ahmedabad') !== nextBranch) {
        return false;
      }
      return true;
    });
    if (matched.length > 0 && !matched.some((s) => s.screenshot_id === selectedShotId)) {
      setSelectedShotId(matched[0].screenshot_id);
    } else if (matched.length === 0) {
      setSelectedShotId('');
    }
  };

  const loadScreenshots = async (dateVal = shotDate, empIdVal = shotEmpId, branchVal = shotBranch) => {
    applyShotFilterInstant(dateVal, empIdVal, branchVal);
    try {
      const list = await api.listScreenshots({ workDate: String(dateVal || '').trim(), employeeId: empIdVal || '' });
      setScreenshots(list);
      if (Array.isArray(list) && list.length > 0) {
        setAllScreenshots((prev) => {
          const map = new Map(prev.map((s) => [s.screenshot_id, s]));
          for (const item of list) {
            if (item?.screenshot_id) map.set(item.screenshot_id, item);
          }
          return Array.from(map.values()).sort((a, b) =>
            String(b.captured_at || '').localeCompare(String(a.captured_at || ''))
          );
        });
      }
    } catch (err) {
      if (err?.status === 401 || isAdminAuthErrorMsg(err?.message)) {
        showToast(err.message, true);
      }
    }
  };

  const generateTextReport = async () => {
    setRepLoading(true);
    try {
      const emp = employees.find((e) => e.name === repEmpName) || null;
      const empId = emp?.employee_id || '';
      const [sessList, shotList] = await Promise.all([
        api.listSessions({ workDate: repDate, employeeId: empId }),
        api.listScreenshots({ workDate: repDate, employeeId: empId }),
      ]);
      const recList = records.filter((r) => r.work_date === repDate && (!empId || r.employee_id === empId));

      const scopeLabel = emp
        ? emp.name
        : repBranch !== 'all'
        ? `${repBranch} Branch (All Employees)`
        : 'All Employees';

      const lines = [
        'TRIPOLY STUDIO — DAILY ATTENDANCE, IDLE & WORK REPORT',
        `Date: ${formatDateDmy(repDate)} | Scope: ${scopeLabel}`,
        '='.repeat(74),
      ];
      const targetEmps = emp
        ? [emp]
        : [...employees]
            .filter((e) => repBranch === 'all' || (e.branch || 'Ahmedabad') === repBranch)
            .sort((a, b) => String(a.name).localeCompare(String(b.name)));
      for (const e of targetEmps) {
        const eSess = sessList.filter((s) => s.employee_id === e.employee_id);
        const eRecs = recList.filter((r) => r.employee_id === e.employee_id);
        const eShots = shotList.filter((sh) => sh.employee_id === e.employee_id);
        const actSec = eSess.reduce((a, s) => a + Number(s.active_seconds || 0), 0);
        const rndSec = eSess.reduce((a, s) => a + Number(s.render_seconds || 0), 0);
        const idleSec = eSess.reduce((a, s) => a + Number(s.idle_seconds || 0), 0);
        lines.push(`EMPLOYEE: ${e.name} (${e.role || '-'}) | Branch: ${e.branch || 'Ahmedabad'} | PC: ${e.pc_id}`);
        lines.push(`Sessions: ${eSess.length} | Active: ${fmtDuration(actSec)} | Render: ${fmtDuration(rndSec)} | Idle: ${fmtDuration(idleSec)} | Screenshots: ${eShots.length}`);
        for (const s of eSess) {
          lines.push(`  - Login: ${formatDateTimeDmy(s.login_at)} | System Close: ${s.logout_at ? formatDateTimeDmy(s.logout_at) : 'Active'} (${formatSessionReason(s.logout_reason)})`);
        }
        for (const r of eRecs) {
          const projStr = getProjectList(r).join(', ') || '-';
          lines.push(
            `  Work [${projStr}]: Start=${r.started_at ? formatDateTimeDmy(r.started_at) : '-'} | Completed=${
              r.completed_at ? formatDateTimeDmy(r.completed_at) : '-'
            } | Status=${r.status} | Hours=${r.work_hours ?? '-'}`
          );
          lines.push(`  Task: ${r.task || '-'}`);
        }
        lines.push('-'.repeat(74));
      }
      lines.push(`Admin: ${ADMIN_EMAIL} | ${ADMIN_PHONE}   Additional: ${ADDITIONAL_ADMIN_EMAIL}`);
      setRepText(lines.join('\n'));
    } catch (err) {
      showToast(err?.message || 'Failed to generate report', true);
    } finally {
      setRepLoading(false);
    }
  };

  const pageMeta = PAGE_META[activePage] || PAGE_META.approvals;

  return (
    <div className="split-shell">
      <aside className="sidebar">
        <div className="brand-card">
          <div className="brand-logo-box">
            <img src={logoImg} alt="TriPoly Studio" className="brand-wordmark" />
          </div>
        </div>

        <nav className="nav-list">
          {[
            { id: 'approvals', label: 'PC Approvals', badge: kpis.pendingCnt + kpis.pendingDeleteCnt },
            { id: 'employees', label: 'Employees & Work', badge: kpis.pendingDeleteCnt },
            { id: 'policy', label: 'Tracking Policy' },
            { id: 'sessions', label: 'Sessions & Shutdowns' },
            { id: 'screenshots', label: 'Screenshots Gallery' },
            { id: 'reports', label: 'Reports & Excel' },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              className={`nav-item ${activePage === item.id ? 'active' : ''}`}
              onClick={() => setActivePage(item.id)}
            >
              <span className="nav-item-main">
                <NavIcon name={item.id} />
                <span>{item.label}</span>
              </span>
              {item.badge > 0 && <span className="nav-badge">{item.badge}</span>}
            </button>
          ))}
        </nav>

        <div className="sidebar-foot">
          <button
            type="button"
            className="sidebar-btn"
            onClick={() => {
              setNewAdminPw('');
              setPwModalOpen(true);
            }}
          >
            Change Admin Password
          </button>
          <button
            type="button"
            className="sidebar-btn danger"
            onClick={async () => {
              await api.logout();
              setHasLoadedOnce(false);
              setLoggedIn(false);
            }}
          >
            Logout Console
          </button>
        </div>
      </aside>

      <div className="main-wrap">
        <header className="topbar">
          <div className="topbar-left">
            <h1 className="page-heading">{pageMeta.title}</h1>
            <div className="page-sub">{pageMeta.sub}</div>
          </div>
          <div className="topbar-right">
            <span className="pill pill-ok">
              <span className="pulse-dot" />
              Connected
            </span>
            <span className="pill pill-blue">
              Shift: {policy.shift_start_time || '09:30'}–{policy.shift_cutoff_time || '19:00'} •{' '}
              {policy.idle_threshold_seconds}s idle /{' '}
              {Number(policy.screenshot_interval_seconds) > 0
                ? `${policy.screenshot_interval_seconds}s shot`
                : 'shots off'}
            </span>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => refreshAll(true)} disabled={isRefreshing}>
              {isRefreshing ? 'Refreshing...' : '↻ Refresh Data'}
            </button>
          </div>
        </header>

        <main className="content">
          {/* Interactive KPI Summary Cards */}
          <div className="kpi-grid">
            <button
              type="button"
              className="kpi-card accent-amber clickable"
              onClick={() => {
                setActivePage('approvals');
                setReqFilter(kpis.pendingCnt > 0 ? 'pending' : 'all');
              }}
            >
              <div className="kpi-top">
                <span className="kpi-label">Pending PC Approvals</span>
                <span className={`pill ${kpis.pendingCnt > 0 ? 'pill-warn' : 'pill-ok'}`}>
                  {kpis.pendingCnt > 0 ? 'Action Needed' : 'All Clear'}
                </span>
              </div>
              <div className="kpi-value">{!hasLoadedOnce || manualRefreshing ? '...' : kpis.pendingCnt}</div>
              <div className="kpi-sub">Click to review pending PC requests →</div>
            </button>

            <button
              type="button"
              className="kpi-card accent-green clickable"
              onClick={() => setActivePage('employees')}
            >
              <div className="kpi-top">
                <span className="kpi-label">Approved Employees</span>
                <span className="pill pill-ok">Active Roster</span>
              </div>
              <div className="kpi-value">
                {!hasLoadedOnce || manualRefreshing ? '...' : `${kpis.approvedCnt} / ${employees.length}`}
              </div>
              <div className="kpi-sub">Click to manage roster &amp; work logs →</div>
            </button>

            <button
              type="button"
              className="kpi-card accent-blue clickable"
              onClick={() => setActivePage('sessions')}
            >
              <div className="kpi-top">
                <span className="kpi-label">Tracked Hours Today</span>
                <span className="pill pill-blue">{!hasLoadedOnce || manualRefreshing ? '...' : `${kpis.todaySessCount} sessions`}</span>
              </div>
              <div className="kpi-value" style={{ fontSize: 22 }}>
                {!hasLoadedOnce || manualRefreshing ? '...' : fmtDuration(kpis.actSec)}
              </div>
              <div className="kpi-sub">Render: {fmtDuration(kpis.renderSec)} • Idle: {fmtDuration(kpis.idleSec)} →</div>
            </button>

            <button
              type="button"
              className="kpi-card accent-purple clickable"
              onClick={() => setActivePage('screenshots')}
            >
              <div className="kpi-top">
                <span className="kpi-label">Captures Today</span>
                <span className="pill pill-muted">VPS Storage</span>
              </div>
              <div className="kpi-value">{!hasLoadedOnce || manualRefreshing ? '...' : kpis.todayShots}</div>
              <div className="kpi-sub">Open Screenshot Gallery →</div>
            </button>
          </div>

          {(!hasLoadedOnce || manualRefreshing) ? (
            <PageLoader title={`Loading ${pageMeta.title}...`} />
          ) : (
            <>
          {/* PAGE 1: PC APPROVALS */}
          {activePage === 'approvals' && (
            <div className="card">
              <div className="card-header">
                <div>
                  <h2 className="card-title">Registered Workstations</h2>
                  <div className="card-sub">
                    Click quick actions on any row to Approve, Reject, or Disable a PC ID immediately.
                  </div>
                </div>
                <div className="action-row">
                  <select
                    style={{ width: 155 }}
                    value={reqBranch}
                    onChange={(e) => setReqBranch(e.target.value)}
                  >
                    <option value="all">All Branches</option>
                    {BRANCHES.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                  <input
                    placeholder="Search name, PC ID, IP..."
                    style={{ width: 230 }}
                    value={reqSearch}
                    onChange={(e) => setReqSearch(e.target.value)}
                  />
                </div>
              </div>

              <div className="toolbar" style={{ marginBottom: 14 }}>
                <div className="filter-pills-row">
                  {[
                    ['all', 'All', employees.length],
                    ['pending', 'Pending', kpis.pendingCnt],
                    ['approved', 'Approved', kpis.approvedCnt],
                    ['rejected', 'Rejected', kpis.rejectedCnt],
                    ['disabled', 'Disabled', kpis.disabledCnt],
                  ].map(([val, lbl, cnt]) => (
                    <button
                      key={val}
                      type="button"
                      className={`filter-pill ${reqFilter === val ? 'active' : ''}`}
                      onClick={() => setReqFilter(val)}
                    >
                      <span>{lbl}</span>
                      <span className="filter-count">{cnt}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Employee</th>
                      <th>Branch</th>
                      <th>Designation</th>
                      <th>PC ID</th>
                      <th>Hostname / IP</th>
                      <th>Approval</th>
                      <th>System Status</th>
                      <th>Last Seen</th>
                      <th>Quick Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredRequests.map((e) => (
                      <tr key={e.employee_id}>
                        <td style={{ fontWeight: 700 }}>{e.name}</td>
                        <td>
                          <span className="pill pill-muted">{e.branch || 'Ahmedabad'}</span>
                        </td>
                        <td>{e.role || '-'}</td>
                        <td>
                          <code>{e.pc_id}</code>
                        </td>
                        <td>
                          {e.hostname || '-'} <span style={{ color: 'var(--muted)' }}>• {e.last_ip || '-'}</span>
                        </td>
                        <td>
                          <span className={`pill ${getApprovalPill(e.approval_status)}`}>
                            {String(e.approval_status || '').toUpperCase()}
                          </span>
                        </td>
                        <td>
                          <span className={`pill ${getSystemStatusPill(e.system_status)}`}>
                            {e.system_status || 'Offline'}
                          </span>
                        </td>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          {e.last_seen_at ? formatDateTimeDmy(e.last_seen_at) : '-'}
                        </td>
                        <td>
                          <div className="action-row">
                            <button
                              type="button"
                              className="btn btn-primary btn-xs"
                              onClick={() => openEditEmployeeModal(e)}
                            >
                              Edit
                            </button>
                            {e.approval_status !== 'approved' && (
                              <button
                                type="button"
                                className="btn btn-success btn-xs"
                                onClick={() => handleApprove(e.employee_id)}
                              >
                                Approve
                              </button>
                            )}
                            {e.approval_status !== 'rejected' && (
                              <button
                                type="button"
                                className="btn btn-danger btn-xs"
                                onClick={() => handleReject(e.employee_id, 'rejected')}
                              >
                                Reject
                              </button>
                            )}
                            {e.approval_status !== 'disabled' && (
                              <button
                                type="button"
                                className="btn btn-ghost btn-xs"
                                onClick={() => handleReject(e.employee_id, 'disabled')}
                              >
                                Disable
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                    {filteredRequests.length === 0 && (
                      <tr>
                        <td colSpan={9} style={{ textAlign: 'center', padding: 28, color: 'var(--muted)' }}>
                          No workstations match this filter.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activePage === 'approvals' && pendingDeleteRecords.length > 0 && (
            <div className="card" style={{ marginTop: 16 }}>
              <div className="card-header">
                <div>
                  <h2 className="card-title">Work Entry Delete Requests ({pendingDeleteRecords.length})</h2>
                  <div className="card-sub">
                    Employees requested removal of these daily project entries. Approve to delete permanently from Admin &amp; Employee apps.
                  </div>
                </div>
                <span className="pill pill-warn">{pendingDeleteRecords.length} Pending</span>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Employee</th>
                      <th>Date</th>
                      <th>Project(s)</th>
                      <th>Status</th>
                      <th>Task / Progress</th>
                      <th>Requested At</th>
                      <th>Approval</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pendingDeleteRecords.map((r) => (
                      <tr key={r.record_id}>
                        <td style={{ fontWeight: 700 }}>{r.employee_name || r.employee_id}</td>
                        <td style={{ whiteSpace: 'nowrap' }}>{formatDateDmy(r.work_date)}</td>
                        <td>{getProjectList(r).join(', ') || '-'}</td>
                        <td>
                          <span className={`pill ${getStatusPillClass(r.status)}`}>{r.status || '-'}</span>
                        </td>
                        <td style={{ maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {r.task || '-'}
                        </td>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          {r.delete_requested_at ? formatDateTimeDmy(r.delete_requested_at) : '-'}
                        </td>
                        <td>
                          <div className="action-row">
                            <button
                              type="button"
                              className="btn btn-danger btn-xs"
                              onClick={() => setDeleteConfirmModal({ record: r, action: 'approve_delete' })}
                            >
                              ✓ Confirm Delete
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-xs"
                              onClick={() => setDeleteConfirmModal({ record: r, action: 'reject_delete' })}
                            >
                              ✕ Keep
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* PAGE 2: EMPLOYEES & WORK */}
          {activePage === 'employees' && (
            <div className="emp-detail-stack">
              <div className="card">
                <div className="emp-header-row">
                  {selectedEmployee ? (
                    <div className="emp-identity">
                      <div className="emp-avatar">
                        {String(selectedEmployee.name || 'E')
                          .split(/\s+/)
                          .slice(0, 2)
                          .map((w) => w[0]?.toUpperCase() || '')
                          .join('')}
                      </div>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <h2 className="card-title" style={{ fontSize: 17 }}>
                            {selectedEmployee.name}
                          </h2>
                          <span className={`pill ${getApprovalPill(selectedEmployee.approval_status)}`}>
                            {String(selectedEmployee.approval_status || '').toUpperCase()}
                          </span>
                          <span
                            className={`pill ${
                              selectedEmployee.policy_override ? 'pill-blue' : 'pill-muted'
                            }`}
                          >
                            {selectedEmployee.policy_override
                              ? `Custom (${selectedEmployee.policy_override.idle_threshold_seconds || 60}s idle / ${
                                  selectedEmployee.policy_override.screenshot_interval_seconds ?? 600
                                }s shot)`
                              : 'Global Policy'}
                          </span>
                        </div>
                        <div className="card-sub">
                          {selectedEmployee.role || 'Team Member'} • {selectedEmployee.branch || 'Ahmedabad'} • PC: <code>{selectedEmployee.pc_id}</code> • IP:{' '}
                          {selectedEmployee.last_ip || '-'}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <h2 className="card-title">All Employees ({empPageEmployees.length})</h2>
                        {empBranch !== 'all' && <span className="pill pill-muted">Branch: {empBranch}</span>}
                        <span className="pill pill-blue">
                          {empSubDate ? `Date: ${formatDateDmy(empSubDate)}` : 'All Dates'}
                        </span>
                      </div>
                      <div className="card-sub">
                        Filter by branch, employee, or date, inspect daily work details, and export reports.
                      </div>
                    </div>
                  )}

                  <div className="action-row">
                    <select
                      style={{ width: 145 }}
                      value={empBranch}
                      onChange={(e) => {
                        const nextBranch = e.target.value;
                        setEmpBranch(nextBranch);
                        if (
                          nextBranch !== 'all' &&
                          selectedEmpId &&
                          (empBranchMap.get(selectedEmpId) || 'Ahmedabad') !== nextBranch
                        ) {
                          setSelectedEmpId('');
                        }
                      }}
                    >
                      <option value="all">All Branches</option>
                      {BRANCHES.map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                    </select>
                    <select
                      style={{ width: 175 }}
                      value={selectedEmpId}
                      onChange={(e) => setSelectedEmpId(e.target.value)}
                    >
                      <option value="">All Employees</option>
                      {empPageEmployees.map((e) => (
                        <option key={e.employee_id} value={e.employee_id}>
                          {e.name}
                        </option>
                      ))}
                    </select>
                    <DatePickerInput value={empSubDate} onChange={setEmpSubDate} width={150} />
                    <button
                      type="button"
                      className={`btn btn-sm ${empSubDate === todayIso() ? 'btn-primary' : 'btn-ghost'}`}
                      onClick={() => setEmpSubDate(todayIso())}
                    >
                      Today
                    </button>
                    <button
                      type="button"
                      className={`btn btn-sm ${empSubDate === yesterdayIso() ? 'btn-primary' : 'btn-ghost'}`}
                      onClick={() => setEmpSubDate(yesterdayIso())}
                    >
                      Yesterday
                    </button>
                    <button
                      type="button"
                      className={`btn btn-sm ${empSubDate === '' ? 'btn-primary' : 'btn-ghost'}`}
                      onClick={() => setEmpSubDate('')}
                    >
                      All Dates
                    </button>
                  </div>
                </div>

                {employees.length > 0 ? (
                  <>
                    <div className="toolbar" style={{ marginTop: 12 }}>
                      <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                        Double-click any work row below to inspect or edit complete details.
                      </div>
                      <div className="action-row">
                        {selectedEmployee && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => openEditEmployeeModal(selectedEmployee)}
                          >
                            Edit Profile
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() =>
                            openWorkModal(selectedEmployee?.employee_id || empPageEmployees[0]?.employee_id)
                          }
                        >
                          + Work Entry
                        </button>
                        {selectedEmployee && (
                          <button
                            type="button"
                            className="btn btn-success btn-sm"
                            onClick={async () => {
                              try {
                                let targetPath = '';
                                if (typeof api.generateEmployeeExcel === 'function') {
                                  try {
                                    const res = await api.generateEmployeeExcel(
                                      selectedEmployee.employee_id,
                                      selectedEmployee.name
                                    );
                                    targetPath = res?.filePath || '';
                                  } catch (ipcErr) {
                                    if (!String(ipcErr?.message || '').includes('No handler registered')) {
                                      throw ipcErr;
                                    }
                                  }
                                }
                                if (!targetPath) {
                                  const allRes = await api.generateAllExcel();
                                  const safeUser = String(selectedEmployee.name || '')
                                    .trim()
                                    .replace(/[^A-Za-z0-9._-]+/g, '_')
                                    .replace(/^[._]+|[._]+$/g, '');
                                  targetPath =
                                    (allRes?.perUserPaths || []).find((p) =>
                                      p.toLowerCase().includes(`screenshots.${safeUser.toLowerCase()}.xlsx`)
                                    ) ||
                                    allRes?.masterPath ||
                                    '';
                                }
                                showToast(`Generated Excel for ${selectedEmployee.name}`);
                                if (targetPath) await api.openPath(targetPath);
                              } catch (err) {
                                showToast(err?.message || 'Failed to generate Excel', true);
                              }
                            }}
                          >
                            Generate Excel
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={async () => {
                            try {
                              const res = await api.generateAllExcel();
                              showToast(`Generated Master + ${res.perUserPaths.length} user workbook(s)`);
                              await api.openPath(res.masterPath);
                            } catch (err) {
                              showToast(err.message, true);
                            }
                          }}
                        >
                          All Excel
                        </button>
                      </div>
                    </div>

                    <div className="emp-mini-kpis">
                      <div className="emp-mini-tile">
                        <div className="emp-mini-label">Work Entries</div>
                        <div className="emp-mini-val">{selectedEmpStats.recCount}</div>
                      </div>
                      <div className="emp-mini-tile">
                        <div className="emp-mini-label">Sessions</div>
                        <div className="emp-mini-val">{selectedEmpStats.sessCount}</div>
                      </div>
                      <div className="emp-mini-tile">
                        <div className="emp-mini-label">Active Time</div>
                        <div className="emp-mini-val" style={{ color: '#15803d' }}>
                          {fmtDuration(selectedEmpStats.actSec)}
                        </div>
                      </div>
                      <div className="emp-mini-tile">
                        <div className="emp-mini-label">Render Time</div>
                        <div className="emp-mini-val" style={{ color: '#6d28d9' }}>
                          {fmtDuration(selectedEmpStats.renderSec)}
                        </div>
                      </div>
                      <div className="emp-mini-tile">
                        <div className="emp-mini-label">Idle Time</div>
                        <div className="emp-mini-val" style={{ color: '#b45309' }}>
                          {fmtDuration(selectedEmpStats.idleSec)}
                        </div>
                      </div>
                      <div className="emp-mini-tile">
                        <div className="emp-mini-label">Screenshots</div>
                        <div className="emp-mini-val">{selectedEmpStats.shotCount}</div>
                      </div>
                    </div>
                  </>
                ) : (
                  <div style={{ textAlign: 'center', padding: 36, color: 'var(--muted)' }}>
                    No employees registered yet.
                  </div>
                )}
              </div>

              {employees.length > 0 && (
                <div className="card">
                  <div className="emp-subtabs">
                    <button
                      type="button"
                      className={`emp-subtab ${empDetailTab === 'work' ? 'active' : ''}`}
                      onClick={() => setEmpDetailTab('work')}
                    >
                      Work Details ({selectedEmpStats.recCount})
                    </button>
                    <button
                      type="button"
                      className={`emp-subtab ${empDetailTab === 'sessions' ? 'active' : ''}`}
                      onClick={() => setEmpDetailTab('sessions')}
                    >
                      Sessions &amp; Shutdowns ({selectedEmpStats.sessCount})
                    </button>
                    <button
                      type="button"
                      className={`emp-subtab ${empDetailTab === 'screenshots' ? 'active' : ''}`}
                      onClick={() => setEmpDetailTab('screenshots')}
                    >
                      Screenshots ({selectedEmpStats.shotCount})
                    </button>
                    <button
                      type="button"
                      className={`emp-subtab ${empDetailTab === 'profiles' ? 'active' : ''}`}
                      onClick={() => setEmpDetailTab('profiles')}
                    >
                      Employee Profiles ({selectedEmployee ? 1 : empPageEmployees.length})
                    </button>
                  </div>

                  {empDetailTab === 'work' && (
                    <>
                      <div className="toolbar" style={{ marginBottom: 12 }}>
                        <div className="filter-pills-row">
                          {['all', ...STATUS_OPTIONS.map((s) => s.value)].map((st) => (
                            <button
                              key={st}
                              type="button"
                              className={`filter-pill ${recordStatusFilter === st ? 'active' : ''}`}
                              onClick={() => setRecordStatusFilter(st)}
                            >
                              {st === 'all' ? 'All Entries' : st}
                            </button>
                          ))}
                        </div>
                        <input
                          placeholder="Filter project, task, date..."
                          style={{ width: 220 }}
                          value={recordSearch}
                          onChange={(e) => setRecordSearch(e.target.value)}
                        />
                      </div>

                      {selectedEmpRecords.length > 0 && (
                        <div style={{ marginBottom: 12 }}>
                          <PaginationBar
                            page={safeEmpWorkPage}
                            totalPages={totalEmpWorkPages}
                            totalItems={selectedEmpRecords.length}
                            pageSize={empRowPageSize}
                            onPageChange={setEmpWorkPage}
                            itemLabel="entries"
                          />
                        </div>
                      )}

                      <div className="table-wrap">
                        <table>
                          <thead>
                            <tr>
                              {!selectedEmployee && <th>Employee</th>}
                              <th>Date</th>
                              <th>Project(s)</th>
                              <th>Start Date &amp; Time</th>
                              <th>End Date &amp; Time</th>
                              <th>Status</th>
                              <th>Task / Progress</th>
                              <th>Remarks</th>
                              <th>Action</th>
                            </tr>
                          </thead>
                          <tbody>
                            {pagedEmpRecords.map((r) => {
                              const projList = getProjectList(r);
                              return (
                                <tr
                                  key={r.record_id || `${r.employee_id}_${r.work_date}`}
                                  style={{ cursor: 'pointer' }}
                                  onDoubleClick={() => openWorkModal(r.employee_id, r)}
                                >
                                  {!selectedEmployee && (
                                    <td style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>
                                      {r.employee_name || r.employee_id}
                                    </td>
                                  )}
                                  <td style={{ whiteSpace: 'nowrap' }}>{formatDateDmy(r.work_date)}</td>
                                  <td style={{ minWidth: 140 }}>
                                    {projList.length > 0 ? (
                                      <div className="project-chips">
                                        {projList.map((p) => (
                                          <span key={p} className="project-chip" title={p}>
                                            {p}
                                          </span>
                                        ))}
                                      </div>
                                    ) : (
                                      '-'
                                    )}
                                  </td>
                                  <td style={{ whiteSpace: 'nowrap' }}>
                                    {r.started_at ? formatDateTimeDmy(r.started_at) : '-'}
                                  </td>
                                  <td style={{ whiteSpace: 'nowrap' }}>
                                    {r.completed_at ? formatDateTimeDmy(r.completed_at) : '-'}
                                  </td>
                                  <td style={{ whiteSpace: 'nowrap' }}>
                                    <span className={`pill ${getStatusPillClass(r.status)}`}>
                                      {r.status || '-'}
                                    </span>
                                  </td>
                                  <td
                                    style={{
                                      maxWidth: 210,
                                      overflow: 'hidden',
                                      textOverflow: 'ellipsis',
                                      whiteSpace: 'nowrap',
                                    }}
                                    title={r.task || ''}
                                  >
                                    {r.task || '-'}
                                  </td>
                                  <td
                                    style={{
                                      maxWidth: 160,
                                      overflow: 'hidden',
                                      textOverflow: 'ellipsis',
                                      whiteSpace: 'nowrap',
                                    }}
                                    title={r.remarks || ''}
                                  >
                                    {r.remarks || '-'}
                                  </td>
                                  <td style={{ whiteSpace: 'nowrap' }} onDoubleClick={(e) => e.stopPropagation()}>
                                    {r.delete_status === 'pending_delete' ? (
                                      <div className="action-row" style={{ flexWrap: 'nowrap' }}>
                                        <span className="pill pill-warn">Delete Requested</span>
                                        <button
                                          type="button"
                                          className="btn btn-danger btn-xs"
                                          onClick={() => setDeleteConfirmModal({ record: r, action: 'approve_delete' })}
                                        >
                                          ✓ Confirm Delete
                                        </button>
                                        <button
                                          type="button"
                                          className="btn btn-ghost btn-xs"
                                          onClick={() => setDeleteConfirmModal({ record: r, action: 'reject_delete' })}
                                        >
                                          ✕ Keep
                                        </button>
                                      </div>
                                    ) : (
                                      <div className="action-row" style={{ flexWrap: 'nowrap' }}>
                                        <button
                                          type="button"
                                          className="btn btn-ghost btn-xs"
                                          onClick={() => openWorkModal(r.employee_id, r)}
                                        >
                                          Edit
                                        </button>
                                        <button
                                          type="button"
                                          className="btn btn-ghost btn-xs"
                                          style={{ color: 'var(--danger)' }}
                                          onClick={() => setDeleteConfirmModal({ record: r, action: 'approve_delete' })}
                                        >
                                          Delete
                                        </button>
                                      </div>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                            {selectedEmpRecords.length === 0 && (
                              <tr>
                                <td colSpan={selectedEmployee ? 8 : 9} style={{ textAlign: 'center', padding: 28, color: 'var(--muted)' }}>
                                  No work records logged for {selectedEmployee ? selectedEmployee.name : 'this selection'}. Click &ldquo;+ Work Entry&rdquo; to add one.
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                      {totalEmpWorkPages > 1 && (
                        <div style={{ marginTop: 12 }}>
                          <PaginationBar
                            page={safeEmpWorkPage}
                            totalPages={totalEmpWorkPages}
                            totalItems={selectedEmpRecords.length}
                            pageSize={empRowPageSize}
                            onPageChange={setEmpWorkPage}
                            itemLabel="entries"
                          />
                        </div>
                      )}
                    </>
                  )}

                  {empDetailTab === 'sessions' && (
                    <>
                      <div style={{ marginBottom: 12 }}>
                        <PaginationBar
                          page={safeEmpSessPage}
                          totalPages={totalEmpSessPages}
                          totalItems={selectedEmpSessions.length}
                          pageSize={empRowPageSize}
                          onPageChange={setEmpSessPage}
                          itemLabel="sessions"
                        />
                      </div>

                      <div className="table-wrap">
                        <table>
                          <thead>
                            <tr>
                              {!selectedEmployee && <th>Employee</th>}
                              <th>Date</th>
                              <th>PC ID</th>
                              <th>Login Start</th>
                              <th>System Close</th>
                              <th>Reason</th>
                              <th>Active Time</th>
                              <th>Render Time</th>
                              <th>Idle Time</th>
                              <th>Activity Ratio</th>
                              <th>Shots</th>
                            </tr>
                          </thead>
                          <tbody>
                            {pagedEmpSessions.map((s) => {
                              const act = Number(s.active_seconds || 0);
                              const rnd = Number(s.render_seconds || 0);
                              const idle = Number(s.idle_seconds || 0);
                              const tot = Math.max(1, act + rnd + idle);
                              const actPct = Math.round((act / tot) * 100);
                              const rndPct = Math.round((rnd / tot) * 100);
                              const idlePct = Math.max(0, 100 - actPct - rndPct);
                              return (
                                <tr key={s.session_id}>
                                  {!selectedEmployee && (
                                    <td style={{ fontWeight: 700 }}>{s.employee_name || s.employee_id}</td>
                                  )}
                                  <td>{formatDateDmy(s.work_date)}</td>
                                  <td>
                                    <code>{s.pc_id}</code>
                                  </td>
                                  <td>{formatDateTimeDmy(s.login_at)}</td>
                                  <td>{s.logout_at ? formatDateTimeDmy(s.logout_at) : <span className="pill pill-ok">Running</span>}</td>
                                  <td>
                                    <span className="pill pill-muted">{formatSessionReason(s.logout_reason)}</span>
                                  </td>
                                  <td>{fmtDuration(act)}</td>
                                  <td>
                                    {rnd > 0 ? (
                                      <span className="pill pill-blue">{fmtDuration(rnd)}</span>
                                    ) : (
                                      fmtDuration(0)
                                    )}
                                  </td>
                                  <td>{fmtDuration(idle)}</td>
                                  <td>
                                    <div className="ratio-wrap">
                                      <div className="ratio-track">
                                        <div className="ratio-active" style={{ width: `${actPct}%` }} />
                                        <div className="ratio-render" style={{ width: `${rndPct}%` }} />
                                      </div>
                                      <div className="ratio-labels">
                                        <span>{actPct}% act • {rndPct}% rnd</span>
                                        <span>{idlePct}% idle</span>
                                      </div>
                                    </div>
                                  </td>
                                  <td>{s.screenshot_count}</td>
                                </tr>
                              );
                            })}
                            {selectedEmpSessions.length === 0 && (
                              <tr>
                                <td colSpan={selectedEmployee ? 10 : 11} style={{ textAlign: 'center', padding: 28, color: 'var(--muted)' }}>
                                  No sessions recorded for {selectedEmployee ? selectedEmployee.name : 'this selection'} in this date filter.
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                      {totalEmpSessPages > 1 && (
                        <div style={{ marginTop: 12 }}>
                          <PaginationBar
                            page={safeEmpSessPage}
                            totalPages={totalEmpSessPages}
                            totalItems={selectedEmpSessions.length}
                            pageSize={empRowPageSize}
                            onPageChange={setEmpSessPage}
                            itemLabel="sessions"
                          />
                        </div>
                      )}
                    </>
                  )}

                  {empDetailTab === 'screenshots' && (
                    <>
                      <div style={{ marginBottom: 12 }}>
                        <PaginationBar
                          page={safeEmpShotPage}
                          totalPages={totalEmpShotPages}
                          totalItems={selectedEmpScreenshots.length}
                          pageSize={empShotPageSize}
                          onPageChange={setEmpShotPage}
                        />
                      </div>

                      <div className="shot-grid" style={{ maxHeight: 460 }}>
                        {pagedEmpScreenshots.map((sh) => {
                          const thumbUrl = shotThumbs[sh.screenshot_id] || '';
                          const timeLabel = String(sh.captured_at || '').slice(11, 19) || sh.work_date;
                          const fileName = String(sh.rel_path || '').split('/').pop() || sh.rel_path;
                          return (
                            <div
                              key={sh.screenshot_id}
                              className={`shot-thumb-card ${selectedShotId === sh.screenshot_id ? 'active' : ''}`}
                              onClick={() => {
                                setSelectedShotId(sh.screenshot_id);
                                setLightboxOpen(true);
                              }}
                            >
                              <div className="shot-card-media">
                                {thumbUrl ? (
                                  <img src={thumbUrl} alt={fileName} className="shot-card-img" />
                                ) : (
                                  <span className="inline-loader">
                                    <span className="spinner spinner-sm" />
                                    <span>Loading...</span>
                                  </span>
                                )}
                                <span className="shot-card-source">{sh.source || 'auto'}</span>
                                <span className="shot-card-time">{timeLabel}</span>
                              </div>
                              <div className="shot-card-body">
                                <div className="shot-card-name">
                                  {!selectedEmployee ? `${sh.employee_name || ''} • ` : ''}
                                  {formatDateDmy(sh.work_date)}
                                </div>
                                <div className="shot-card-meta">
                                  {sh.project || fileName}
                                </div>
                                <div
                                  className="action-row"
                                  style={{ marginTop: 4 }}
                                  onClick={(ev) => ev.stopPropagation()}
                                >
                                  <button
                                    type="button"
                                    className="btn btn-ghost btn-xs"
                                    onClick={async () => {
                                      const out = await api.saveScreenshotCopy(sh.screenshot_id, fileName);
                                      if (out) showToast(`Saved copy to ${out}`);
                                    }}
                                  >
                                    Save
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-danger btn-xs"
                                    onClick={async () => {
                                      await api.deleteScreenshot(sh.screenshot_id);
                                      await refreshAll();
                                      showToast('Screenshot deleted');
                                    }}
                                  >
                                    Delete
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                        {selectedEmpScreenshots.length === 0 && (
                          <div style={{ gridColumn: '1 / -1', textAlign: 'center', padding: 36, color: 'var(--muted)' }}>
                            No screenshots captured for {selectedEmployee ? selectedEmployee.name : 'this selection'} in this filter.
                          </div>
                        )}
                      </div>
                    </>
                  )}

                  {empDetailTab === 'profiles' && (() => {
                    const profileRows = selectedEmployee ? [selectedEmployee] : empPageEmployees;
                    return (
                      <>
                        <div className="toolbar" style={{ marginBottom: 12 }}>
                          <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                            Click <b>Edit Profile</b> or double-click any row to update name, branch, designation, PC ID, status, or custom policy.
                          </div>
                        </div>
                        <div className="table-wrap">
                          <table>
                            <thead>
                              <tr>
                                <th>Employee</th>
                                <th>Branch</th>
                                <th>Designation</th>
                                <th>PC ID</th>
                                <th>Policy</th>
                                <th>Approval</th>
                                <th>System Status</th>
                                <th>Last Seen</th>
                                <th>Action</th>
                              </tr>
                            </thead>
                            <tbody>
                              {profileRows.map((emp) => (
                                <tr
                                  key={emp.employee_id}
                                  onDoubleClick={() => openEditEmployeeModal(emp)}
                                  style={{ cursor: 'pointer' }}
                                >
                                  <td style={{ fontWeight: 700 }}>{emp.name}</td>
                                  <td>
                                    <span className="pill pill-muted">{emp.branch || 'Ahmedabad'}</span>
                                  </td>
                                  <td>{emp.role || '-'}</td>
                                  <td>
                                    <code>{emp.pc_id}</code>
                                  </td>
                                  <td>
                                    <span className={`pill ${emp.policy_override ? 'pill-blue' : 'pill-muted'}`}>
                                      {emp.policy_override
                                        ? `Custom (${emp.policy_override.idle_threshold_seconds || 60}s / ${
                                            emp.policy_override.screenshot_interval_seconds ?? 600
                                          }s)`
                                        : 'Global Policy'}
                                    </span>
                                  </td>
                                  <td>
                                    <span className={`pill ${getApprovalPill(emp.approval_status)}`}>
                                      {String(emp.approval_status || '').toUpperCase()}
                                    </span>
                                  </td>
                                  <td>
                                    <span className={`pill ${getSystemStatusPill(emp.system_status)}`}>
                                      {emp.system_status || 'Offline'}
                                    </span>
                                  </td>
                                  <td style={{ whiteSpace: 'nowrap' }}>
                                    {emp.last_seen_at ? formatDateTimeDmy(emp.last_seen_at) : '-'}
                                  </td>
                                  <td>
                                    <button
                                      type="button"
                                      className="btn btn-primary btn-xs"
                                      onClick={() => openEditEmployeeModal(emp)}
                                    >
                                      Edit Profile
                                    </button>
                                  </td>
                                </tr>
                              ))}
                              {profileRows.length === 0 && (
                                <tr>
                                  <td colSpan={9} style={{ textAlign: 'center', padding: 28, color: 'var(--muted)' }}>
                                    No employees match this branch filter.
                                  </td>
                                </tr>
                              )}
                            </tbody>
                          </table>
                        </div>
                      </>
                    );
                  })()}
                </div>
              )}
            </div>
          )}

          {/* PAGE 3: POLICY */}
          {activePage === 'policy' && (
            <div className="card" style={{ maxWidth: 880 }}>
              <div className="card-header">
                <div>
                  <h2 className="card-title">Global Workstation Tracking Policy</h2>
                  <div className="card-sub">
                    Click a quick preset or tune sliders below. Synced automatically to all employee PCs.
                  </div>
                </div>
                <span className="pill pill-blue">
                  Live: {policy.idle_threshold_seconds}s idle •{' '}
                  {Number(policy.screenshot_interval_seconds) > 0
                    ? `${policy.screenshot_interval_seconds}s capture`
                    : 'capture off'}
                </span>
              </div>

              <div className="preset-grid">
                {POLICY_PRESETS.map((pr) => {
                  const isActive =
                    Number(policy.idle_threshold_seconds) === pr.idle &&
                    Number(policy.screenshot_interval_seconds) === pr.shot;
                  return (
                    <button
                      key={pr.name}
                      type="button"
                      className={`preset-card ${isActive ? 'active' : ''}`}
                      onClick={() =>
                        setPolicy((p) => ({
                          ...p,
                          idle_threshold_seconds: pr.idle,
                          screenshot_interval_seconds: pr.shot,
                        }))
                      }
                    >
                      <div className="preset-name">{pr.name}</div>
                      <div className="preset-meta">{pr.desc}</div>
                    </button>
                  );
                })}
              </div>

              <div className="form-grid" style={{ marginBottom: 16 }}>
                <div className="field">
                  <label>Idle Threshold (seconds): {policy.idle_threshold_seconds || 0}s</label>
                  <div className="slider-row">
                    <input
                      className="range-slider"
                      type="range"
                      min={5}
                      max={600}
                      step={5}
                      value={Math.min(600, Math.max(5, Number(policy.idle_threshold_seconds || 60)))}
                      onChange={(e) =>
                        setPolicy((p) => ({ ...p, idle_threshold_seconds: Number(e.target.value) }))
                      }
                    />
                    <input
                      type="number"
                      min={5}
                      style={{ width: 90 }}
                      value={policy.idle_threshold_seconds}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setPolicy((p) => ({ ...p, idle_threshold_seconds: raw === '' ? '' : Number(raw) }));
                      }}
                    />
                  </div>
                </div>

                <div className="field">
                  <label>
                    Screenshot Capture Interval (seconds, 0 = off):{' '}
                    {policy.screenshot_interval_seconds === '' ? 0 : policy.screenshot_interval_seconds}s
                  </label>
                  <div className="slider-row">
                    <input
                      className="range-slider"
                      type="range"
                      min={0}
                      max={1800}
                      step={10}
                      value={Math.min(1800, Math.max(0, Number(policy.screenshot_interval_seconds || 0)))}
                      onChange={(e) =>
                        setPolicy((p) => ({ ...p, screenshot_interval_seconds: Number(e.target.value) }))
                      }
                    />
                    <input
                      type="number"
                      min={0}
                      style={{ width: 90 }}
                      value={policy.screenshot_interval_seconds}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setPolicy((p) => ({
                          ...p,
                          screenshot_interval_seconds: raw === '' ? '' : Number(raw),
                        }));
                      }}
                    />
                  </div>
                </div>

                <div className="field">
                  <label>Shift Start Time (24-hr HH:MM)</label>
                  <TimePickerInput
                    value={policy.shift_start_time}
                    onChange={(val) => setPolicy((p) => ({ ...p, shift_start_time: val }))}
                    mode24
                    placeholder="09:30"
                  />
                </div>

                <div className="field">
                  <label>Shift End / Cutoff Time (24-hr HH:MM)</label>
                  <TimePickerInput
                    value={policy.shift_cutoff_time}
                    onChange={(val) => setPolicy((p) => ({ ...p, shift_cutoff_time: val }))}
                    mode24
                    placeholder="19:00"
                  />
                </div>

                <div className="field">
                  <label>Lunch Start Time (Idle Paused, 24-hr)</label>
                  <TimePickerInput
                    value={policy.lunch_start_time}
                    onChange={(val) => setPolicy((p) => ({ ...p, lunch_start_time: val }))}
                    mode24
                    placeholder="13:30"
                  />
                </div>

                <div className="field">
                  <label>Lunch End Time (Idle Resumes, 24-hr)</label>
                  <TimePickerInput
                    value={policy.lunch_end_time}
                    onChange={(val) => setPolicy((p) => ({ ...p, lunch_end_time: val }))}
                    mode24
                    placeholder="14:30"
                  />
                </div>

                <div className="field full">
                  <label>Idle &amp; Lunch Screenshot Rule</label>
                  <label className="toggle-line">
                    <span>Pause scheduled captures while workstation is Idle or on Lunch Break</span>
                    <input
                      type="checkbox"
                      style={{ width: 17, height: 17 }}
                      checked={Boolean(policy.pause_screenshots_when_idle)}
                      onChange={(e) =>
                        setPolicy((p) => ({ ...p, pause_screenshots_when_idle: e.target.checked }))
                      }
                    />
                  </label>
                </div>

                <div className="field full">
                  <label>Auto Render Check Threshold on Idle ({policy.render_cpu_threshold || 60}% CPU/GPU)</label>
                  <div className="range-row">
                    <input
                      type="range"
                      min={20}
                      max={95}
                      step={5}
                      value={Math.min(95, Math.max(20, Number(policy.render_cpu_threshold || 60)))}
                      onChange={(e) =>
                        setPolicy((p) => ({ ...p, render_cpu_threshold: Number(e.target.value) }))
                      }
                    />
                    <input
                      type="number"
                      min={20}
                      max={95}
                      style={{ width: 90 }}
                      value={policy.render_cpu_threshold}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setPolicy((p) => ({
                          ...p,
                          render_cpu_threshold: raw === '' ? '' : Number(raw),
                        }));
                      }}
                    />
                  </div>
                </div>
              </div>

              <div className="toolbar">
                <div className="card-sub">
                  During Lunch Break ({policy.lunch_start_time || '13:30'}–{policy.lunch_end_time || '14:30'}), system idle or close does not add Idle time. When an employee goes Idle, the app auto-checks CPU &amp; NVIDIA GPU load: if &gt;= {policy.render_cpu_threshold || 60}%, it logs Render Time instead of Idle. Studio day resets at Shift Start Time ({policy.shift_start_time || '09:30'}); overnight idle hours ({policy.shift_cutoff_time || '19:00'}–{policy.shift_start_time || '09:30'}) stay in Off-Shift/Standby unless an active render is running, and active renders hold rollover until completion.
                  {employees.some((e) => Boolean(e.policy_override)) && (
                    <span style={{ color: 'var(--warning)', fontWeight: 700, marginLeft: 8 }}>
                      ({employees.filter((e) => Boolean(e.policy_override)).length} employee(s) using custom override)
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={async () => {
                    try {
                      const idleSec = Math.max(5, Number.parseInt(policy.idle_threshold_seconds, 10) || 60);
                      const shotSecRaw = Number.parseInt(policy.screenshot_interval_seconds, 10);
                      const shotSec = Number.isNaN(shotSecRaw) ? 0 : Math.max(0, shotSecRaw);
                      const renderCpu = Math.max(
                        20,
                        Math.min(95, Number.parseInt(policy.render_cpu_threshold, 10) || 60)
                      );
                      const saved = await api.savePolicy({
                        idle_threshold_seconds: idleSec,
                        screenshot_interval_seconds: shotSec,
                        screenshot_interval_minutes: shotSec === 0 ? 0 : Math.max(1, Math.round(shotSec / 60)),
                        pause_screenshots_when_idle: Boolean(policy.pause_screenshots_when_idle),
                        shift_start_time: String(policy.shift_start_time || '09:30').trim(),
                        shift_cutoff_time: String(policy.shift_cutoff_time || '19:00').trim(),
                        lunch_start_time: String(policy.lunch_start_time || '13:30').trim(),
                        lunch_end_time: String(policy.lunch_end_time || '14:30').trim(),
                        render_cpu_threshold: renderCpu,
                      });
                      const normSaved = normalizePolicy(saved);
                      setPolicy(normSaved);
                      if (saved.screenshot_interval_seconds === undefined || saved.screenshot_interval_seconds === null) {
                        showToast(
                          'Backend only saved minute-rounded timing. Update the backend server for exact seconds.',
                          true
                        );
                      } else {
                        showToast(
                          `Policy saved: Shift ${normSaved.shift_start_time}–${normSaved.shift_cutoff_time} • ${normSaved.idle_threshold_seconds}s idle • ${normSaved.screenshot_interval_seconds}s screenshot • Render CPU >= ${normSaved.render_cpu_threshold}%`
                        );
                      }
                    } catch (err) {
                      showToast(err.message, true);
                    }
                  }}
                >
                  Save &amp; Sync Policy
                </button>
              </div>
            </div>
          )}

          {/* PAGE 4: SESSIONS */}
          {activePage === 'sessions' && (
            <div className="card">
              <div className="card-header">
                <div>
                  <h2 className="card-title">Workstation Sessions &amp; Activity Ratios</h2>
                  <div className="card-sub">
                    Compare Active vs Idle time visually for each employee session.
                  </div>
                </div>
                <div className="action-row">
                  <select
                    style={{ width: 145 }}
                    value={sessBranch}
                    onChange={(e) => {
                      const nextBranch = e.target.value;
                      const nextEmp =
                        nextBranch !== 'all' &&
                        sessEmpId &&
                        (empBranchMap.get(sessEmpId) || 'Ahmedabad') !== nextBranch
                          ? ''
                          : sessEmpId;
                      applySessFilterInstant(sessDate, nextEmp, nextBranch);
                    }}
                  >
                    <option value="all">All Branches</option>
                    {BRANCHES.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                  <select
                    style={{ width: 175 }}
                    value={sessEmpId}
                    onChange={(e) => applySessFilterInstant(sessDate, e.target.value)}
                  >
                    <option value="">All Employees</option>
                    {sessBranchEmployees.map((e) => (
                      <option key={e.employee_id} value={e.employee_id}>
                        {e.name}
                      </option>
                    ))}
                  </select>
                  <DatePickerInput
                    value={sessDate}
                    onChange={(val) => applySessFilterInstant(val, sessEmpId)}
                    width={155}
                  />
                  <button
                    type="button"
                    className={`btn btn-sm ${sessDate === todayIso() ? 'btn-primary' : 'btn-ghost'}`}
                    onClick={() => applySessFilterInstant(todayIso(), sessEmpId)}
                  >
                    Today
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${sessDate === yesterdayIso() ? 'btn-primary' : 'btn-ghost'}`}
                    onClick={() => applySessFilterInstant(yesterdayIso(), sessEmpId)}
                  >
                    Yesterday
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${sessDate === '' ? 'btn-primary' : 'btn-ghost'}`}
                    onClick={() => applySessFilterInstant('', sessEmpId)}
                  >
                    All Dates
                  </button>
                </div>
              </div>

              {visibleSessions.length > 0 && (
                <div style={{ marginBottom: 14 }}>
                  <PaginationBar
                    page={safeSessPage}
                    totalPages={totalSessPages}
                    totalItems={visibleSessions.length}
                    pageSize={sessPageSize}
                    onPageChange={setSessPage}
                    itemLabel="sessions"
                  />
                </div>
              )}

              {sessLoading ? (
                <PageLoader title="Loading Workstation Sessions..." compact />
              ) : (
              <>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Employee</th>
                      <th>Branch</th>
                      <th>PC ID</th>
                      <th>Date</th>
                      <th>Login Start</th>
                      <th>System Close</th>
                      <th>Reason</th>
                      <th>Active Time</th>
                      <th>Render Time</th>
                      <th>Idle Time</th>
                      <th>Activity Ratio</th>
                      <th>Shots</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagedSessions.map((s) => {
                      const act = Number(s.active_seconds || 0);
                      const rnd = Number(s.render_seconds || 0);
                      const idle = Number(s.idle_seconds || 0);
                      const tot = Math.max(1, act + rnd + idle);
                      const actPct = Math.round((act / tot) * 100);
                      const rndPct = Math.round((rnd / tot) * 100);
                      const idlePct = Math.max(0, 100 - actPct - rndPct);
                      return (
                        <tr key={s.session_id}>
                          <td style={{ fontWeight: 700 }}>{s.employee_name}</td>
                          <td>
                            <span className="pill pill-muted">{empBranchMap.get(s.employee_id) || 'Ahmedabad'}</span>
                          </td>
                          <td>
                            <code>{s.pc_id}</code>
                          </td>
                          <td>{formatDateDmy(s.work_date)}</td>
                          <td>{formatDateTimeDmy(s.login_at)}</td>
                          <td>{s.logout_at ? formatDateTimeDmy(s.logout_at) : <span className="pill pill-ok">Running</span>}</td>
                          <td>
                            <span className="pill pill-muted">{formatSessionReason(s.logout_reason)}</span>
                          </td>
                          <td>{fmtDuration(act)}</td>
                          <td>
                            {rnd > 0 ? (
                              <span className="pill pill-blue">{fmtDuration(rnd)}</span>
                            ) : (
                              fmtDuration(0)
                            )}
                          </td>
                          <td>{fmtDuration(idle)}</td>
                          <td>
                            <div className="ratio-wrap">
                              <div className="ratio-track">
                                <div className="ratio-active" style={{ width: `${actPct}%` }} />
                                <div className="ratio-render" style={{ width: `${rndPct}%` }} />
                              </div>
                              <div className="ratio-labels">
                                <span>{actPct}% act • {rndPct}% rnd</span>
                                <span>{idlePct}% idle</span>
                              </div>
                            </div>
                          </td>
                          <td>{s.screenshot_count}</td>
                        </tr>
                      );
                    })}
                    {visibleSessions.length === 0 && (
                      <tr>
                        <td colSpan={12} style={{ textAlign: 'center', padding: 26, color: 'var(--muted)' }}>
                          No sessions found for this selection.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              {totalSessPages > 1 && (
                <div style={{ marginTop: 14 }}>
                  <PaginationBar
                    page={safeSessPage}
                    totalPages={totalSessPages}
                    totalItems={visibleSessions.length}
                    pageSize={sessPageSize}
                    onPageChange={setSessPage}
                    itemLabel="sessions"
                  />
                </div>
              )}
              </>
              )}
            </div>
          )}

          {/* PAGE 5: SCREENSHOTS */}
          {activePage === 'screenshots' && (() => {
            const shotSelectedEmp = employees.find((e) => e.employee_id === shotEmpId) || null;
            const todayKey = todayIso();
            return (
              <div className="emp-workspace">
                <div className="emp-directory">
                  <div className="toolbar">
                    <h2 className="card-title" style={{ fontSize: 14 }}>All Employees</h2>
                    <span className="pill pill-blue">{filteredEmployees.length}</span>
                  </div>
                  <select
                    value={shotBranch}
                    onChange={(e) => {
                      const nextBranch = e.target.value;
                      const nextEmp =
                        nextBranch !== 'all' &&
                        shotEmpId &&
                        (empBranchMap.get(shotEmpId) || 'Ahmedabad') !== nextBranch
                          ? ''
                          : shotEmpId;
                      applyShotFilterInstant(shotDate, nextEmp, nextBranch);
                    }}
                  >
                    <option value="all">All Branches</option>
                    {BRANCHES.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                  <input
                    placeholder="Search name, role, PC ID..."
                    value={empSearch}
                    onChange={(e) => setEmpSearch(e.target.value)}
                  />
                  <div className="emp-dir-list">
                    <button
                      type="button"
                      className={`emp-dir-item ${!shotEmpId ? 'active' : ''}`}
                      onClick={() => applyShotFilterInstant(shotDate, '')}
                    >
                      <div className="emp-dir-top">
                        <span className="emp-dir-name">
                          {shotBranch === 'all' ? 'All Employees' : `${shotBranch} Branch`}
                        </span>
                        <span className="pill pill-blue">{visibleAllScreenshots.length}</span>
                      </div>
                      <div className="emp-dir-sub">
                        {shotBranch === 'all'
                          ? 'Combined studio screenshot archive'
                          : `Combined captures for ${shotBranch}`}
                      </div>
                      <div className="emp-dir-counts">
                        <span>{shotCountsByEmp.visibleToday} today</span>
                        <span>• {shotCountsByEmp.visibleTotal} total</span>
                      </div>
                    </button>

                    {filteredEmployees.map((e) => {
                      const isActive = shotEmpId === e.employee_id;
                      const eTotalShots = shotCountsByEmp.totalByEmp.get(e.employee_id) || 0;
                      const eTodayShots = shotCountsByEmp.todayByEmp.get(e.employee_id) || 0;
                      return (
                        <button
                          key={e.employee_id}
                          type="button"
                          className={`emp-dir-item ${isActive ? 'active' : ''}`}
                          onClick={() => applyShotFilterInstant(shotDate, e.employee_id)}
                        >
                          <div className="emp-dir-top">
                            <span className="emp-dir-name">{e.name}</span>
                            <span className={`pill ${getApprovalPill(e.approval_status)}`}>
                              {String(e.approval_status || '').toUpperCase()}
                            </span>
                          </div>
                          <div className="emp-dir-sub">
                            {e.role || 'Team Member'} • {e.branch || 'Ahmedabad'} • <code>{e.pc_id}</code>
                          </div>
                          <div className="emp-dir-counts">
                            <span>{eTotalShots} shots</span>
                            <span>• {eTodayShots} today</span>
                          </div>
                        </button>
                      );
                    })}
                    {filteredEmployees.length === 0 && (
                      <div style={{ textAlign: 'center', padding: 24, color: 'var(--muted)' }}>
                        No employees match search.
                      </div>
                    )}
                  </div>
                </div>

                <div className="emp-detail-stack">
                  <div className="card">
                    <div className="emp-header-row" style={{ marginBottom: 14 }}>
                      {shotSelectedEmp ? (
                        <div className="emp-identity">
                          <div className="emp-avatar">
                            {String(shotSelectedEmp.name || 'E')
                              .split(/\s+/)
                              .slice(0, 2)
                              .map((w) => w[0]?.toUpperCase() || '')
                              .join('')}
                          </div>
                          <div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                <h2 className="card-title" style={{ fontSize: 17 }}>
                                  {shotSelectedEmp.name} — Screenshots
                                </h2>
                                <span className="pill pill-blue">{visibleScreenshots.length} capture(s)</span>
                              </div>
                              <div className="card-sub">
                                {shotSelectedEmp.role || 'Team Member'} • {shotSelectedEmp.branch || 'Ahmedabad'} • PC: <code>{shotSelectedEmp.pc_id}</code>
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div className="emp-identity">
                            <div className="emp-avatar">ALL</div>
                            <div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                <h2 className="card-title" style={{ fontSize: 17 }}>
                                  Screenshots Gallery — {shotBranch === 'all' ? 'All Employees' : `${shotBranch} Branch`}
                                </h2>
                                <span className="pill pill-blue">{visibleScreenshots.length} capture(s)</span>
                              </div>
                              <div className="card-sub">
                                Select an employee on the left or filter by branch/date below. Double-click any capture to zoom fullscreen.
                              </div>
                            </div>
                          </div>
                        )}

                      <div className="action-row">
                        {storageStats ? (
                          <span className="pill pill-blue" title="Current VPS screenshot storage usage">
                            VPS Storage: {formatBytes(storageStats.total_bytes)} ({storageStats.total_count})
                          </span>
                        ) : (
                          <span className="pill pill-blue" title="Total screenshots on VPS">
                            VPS Shots: {allScreenshots.length}
                          </span>
                        )}
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() =>
                            setArchiveModal({
                              mode: 'download',
                              month: 'all',
                              branch: shotBranch,
                              employeeId: shotEmpId,
                              workDate: '',
                              running: false,
                              progress: null,
                              result: null,
                              confirmChecked: false,
                              targetIds: null,
                            })
                          }
                        >
                          ⬇ Download Folder
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() =>
                            setArchiveModal({
                              mode: 'cleanup',
                              month: 'all',
                              branch: shotBranch,
                              employeeId: shotEmpId,
                              workDate: '',
                              running: false,
                              progress: null,
                              result: null,
                              confirmChecked: false,
                              targetIds: null,
                            })
                          }
                        >
                          🗑 Free VPS Space
                        </button>
                        <div className="segmented-toggle">
                          <button
                            type="button"
                            className={`segmented-btn ${shotViewMode === 'grid' ? 'active' : ''}`}
                            onClick={() => setShotViewMode('grid')}
                          >
                            ⊞ Grid
                          </button>
                          <button
                            type="button"
                            className={`segmented-btn ${shotViewMode === 'table' ? 'active' : ''}`}
                            onClick={() => setShotViewMode('table')}
                          >
                            ☰ Table
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="toolbar" style={{ marginBottom: 12 }}>
                      <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                        {visibleScreenshots.length} capture(s)
                        {shotBranch !== 'all' ? ` • ${shotBranch}` : ''}
                        {shotDate ? ` on ${formatDateDmy(shotDate)}` : ' across all dates'}
                      </div>
                      <div className="action-row">
                        <DatePickerInput
                          value={shotDate}
                          onChange={(val) => applyShotFilterInstant(val, shotEmpId)}
                          width={145}
                        />
                        <button
                          type="button"
                          className={`btn btn-sm ${shotDate === todayIso() ? 'btn-primary' : 'btn-ghost'}`}
                          onClick={() => applyShotFilterInstant(todayIso(), shotEmpId)}
                        >
                          Today
                        </button>
                        <button
                          type="button"
                          className={`btn btn-sm ${shotDate === yesterdayIso() ? 'btn-primary' : 'btn-ghost'}`}
                          onClick={() => applyShotFilterInstant(yesterdayIso(), shotEmpId)}
                        >
                          Yesterday
                        </button>
                        <button
                          type="button"
                          className={`btn btn-sm ${shotDate === '' ? 'btn-primary' : 'btn-ghost'}`}
                          onClick={() => applyShotFilterInstant('', shotEmpId)}
                        >
                          All Dates
                        </button>
                      </div>
                    </div>

                    {visibleScreenshots.length > 0 && (
                      <div style={{ marginBottom: 14 }}>
                        <PaginationBar
                          page={safeShotPage}
                          totalPages={totalShotPages}
                          totalItems={visibleScreenshots.length}
                          pageSize={shotPageSize}
                          onPageChange={setShotPage}
                        />
                      </div>
                    )}

                    <div className="shot-layout">
                      <div>
                        {shotViewMode === 'grid' ? (
                          <div className="shot-grid">
                            {pagedScreenshots.map((sh) => {
                              const thumbUrl = shotThumbs[sh.screenshot_id] || '';
                              const timeLabel = String(sh.captured_at || '').slice(11, 19) || sh.work_date;
                              const fileName = String(sh.rel_path || '').split('/').pop() || sh.rel_path;
                              return (
                                <button
                                  key={sh.screenshot_id}
                                  type="button"
                                  className={`shot-thumb-card ${selectedShotId === sh.screenshot_id ? 'active' : ''}`}
                                  onClick={() => setSelectedShotId(sh.screenshot_id)}
                                  onDoubleClick={() => {
                                    setSelectedShotId(sh.screenshot_id);
                                    setLightboxOpen(true);
                                  }}
                                >
                                  <div className="shot-card-media">
                                    {thumbUrl ? (
                                      <img src={thumbUrl} alt={fileName} className="shot-card-img" />
                                    ) : (
                                      <span className="inline-loader">
                                        <span className="spinner spinner-sm" />
                                        <span>Loading...</span>
                                      </span>
                                    )}
                                    <span className="shot-card-source">{sh.source || 'auto'}</span>
                                    <span className="shot-card-time">{timeLabel}</span>
                                  </div>
                                  <div className="shot-card-body">
                                    <div className="shot-card-name">{sh.employee_name}</div>
                                    <div className="shot-card-meta">
                                      {formatDateDmy(sh.work_date)}
                                      {sh.project ? ` • ${sh.project}` : ''}
                                    </div>
                                  </div>
                                </button>
                              );
                            })}
                            {visibleScreenshots.length === 0 && (
                              <div style={{ gridColumn: '1 / -1', textAlign: 'center', padding: 48, color: 'var(--muted)' }}>
                                No captures found for this branch, date, or employee filter.
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="table-wrap" style={{ maxHeight: 540, overflowY: 'auto' }}>
                            <table>
                              <thead>
                                <tr>
                                  <th>Employee</th>
                                  <th>Date</th>
                                  <th>Time</th>
                                  <th>Source</th>
                                  <th>File</th>
                                </tr>
                              </thead>
                              <tbody>
                                {pagedScreenshots.map((sh) => (
                                  <tr
                                    key={sh.screenshot_id}
                                    className={selectedShotId === sh.screenshot_id ? 'selected-row' : ''}
                                    onClick={() => setSelectedShotId(sh.screenshot_id)}
                                  >
                                    <td style={{ fontWeight: 700 }}>{sh.employee_name}</td>
                                    <td>{formatDateDmy(sh.work_date)}</td>
                                    <td>{String(sh.captured_at || '').slice(11, 19) || sh.captured_at}</td>
                                    <td>
                                      <span className="pill pill-blue">{sh.source || 'auto'}</span>
                                    </td>
                                    <td style={{ maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                      {String(sh.rel_path || '').split('/').pop() || sh.rel_path}
                                    </td>
                                  </tr>
                                ))}
                                {visibleScreenshots.length === 0 && (
                                  <tr>
                                    <td colSpan={5} style={{ textAlign: 'center', padding: 30, color: 'var(--muted)' }}>
                                      No captures found.
                                    </td>
                                  </tr>
                                )}
                              </tbody>
                            </table>
                          </div>
                        )}
                        {totalShotPages > 1 && (
                          <div style={{ marginTop: 12 }}>
                            <PaginationBar
                              page={safeShotPage}
                              totalPages={totalShotPages}
                              totalItems={visibleScreenshots.length}
                              pageSize={shotPageSize}
                              onPageChange={setShotPage}
                            />
                          </div>
                        )}
                      </div>

                      <div className="shot-inspector">
                        <div className="shot-inspector-head">
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ fontWeight: 800, fontSize: 13.5 }}>
                              {selectedShot ? selectedShot.employee_name : 'Capture Inspector'}
                            </div>
                            <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                              {selectedShot
                                ? `${formatDateDmy(selectedShot.work_date)} • ${formatDateTimeDmy(selectedShot.captured_at)}`
                                : 'Select a thumbnail to inspect'}
                            </div>
                          </div>
                          {visibleScreenshots.length > 0 && (
                            <div className="inspector-nav">
                              <button
                                type="button"
                                className="page-btn"
                                disabled={visibleScreenshots.length <= 1}
                                onClick={() => stepSelectedShot(-1)}
                              >
                                ‹ Previous
                              </button>
                              <span className="inspector-counter">
                                {selectedShotIndex >= 0
                                  ? `${selectedShotIndex + 1} / ${visibleScreenshots.length}`
                                  : `0 / ${visibleScreenshots.length}`}
                              </span>
                              <button
                                type="button"
                                className="page-btn"
                                disabled={visibleScreenshots.length <= 1}
                                onClick={() => stepSelectedShot(1)}
                              >
                                Next ›
                              </button>
                            </div>
                          )}
                        </div>

                        <div className="shot-preview-box">
                          {shotPreviewUrl ? (
                            <>
                              <img
                                src={shotPreviewUrl}
                                alt="Screenshot"
                                className="shot-preview-img"
                                onClick={() => setLightboxOpen(true)}
                              />
                              <span className="shot-zoom-hint">Click image to zoom fullscreen</span>
                            </>
                          ) : (
                            <div style={{ color: '#94a3b8', padding: 40, textAlign: 'center' }}>
                              {selectedShot ? (
                                <span className="inline-loader" style={{ color: '#cbd5e1' }}>
                                  <span className="spinner spinner-sm" />
                                  <span>Loading screenshot preview...</span>
                                </span>
                              ) : (
                                'Select a capture from the gallery'
                              )}
                            </div>
                          )}
                        </div>

                        <div className="shot-inspector-foot">
                          <div className="shot-file-path" title={selectedShot?.rel_path || ''}>
                            {selectedShot ? selectedShot.rel_path : 'No file selected'}
                          </div>
                          <div className="action-row">
                            <button
                              type="button"
                              className="btn btn-ghost btn-xs"
                              disabled={!shotPreviewUrl}
                              onClick={() => setLightboxOpen(true)}
                            >
                              ⛶ Fullscreen
                            </button>
                            <button
                              type="button"
                              className="btn btn-primary btn-xs"
                              disabled={!selectedShotId}
                              onClick={async () => {
                                if (!selectedShotId) return;
                                const out = await api.saveScreenshotCopy(
                                  selectedShotId,
                                  selectedShot?.rel_path?.split('/').pop() || 'screenshot.png'
                                );
                                if (out) showToast(`Saved copy to ${out}`);
                              }}
                            >
                              Save Copy
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger btn-xs"
                              disabled={!selectedShotId}
                              onClick={async () => {
                                if (!selectedShotId) return;
                                await api.deleteScreenshot(selectedShotId);
                                setSelectedShotId('');
                                await loadScreenshots(shotDate, shotEmpId);
                                showToast('Screenshot deleted');
                              }}
                            >
                              Delete
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* PAGE 6: REPORTS & EXCEL */}
          {activePage === 'reports' && (
            <>
              <div className="card">
                <div className="card-header">
                  <div>
                    <h2 className="card-title">Excel Workbook Exports</h2>
                    <div className="card-sub">
                      Generates TRIPOLY_Master_Report.xlsx plus per-user workbooks (without Quality/Productivity columns).
                    </div>
                  </div>
                </div>
                <div className="action-row" style={{ width: '100%' }}>
                  <input value={excelDir} readOnly style={{ flex: 1, minWidth: 260 }} />
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={async () => setExcelDir(await api.chooseExcelDir())}
                  >
                    Browse Folder
                  </button>
                  <button
                    type="button"
                    className="btn btn-success"
                    onClick={async () => {
                      try {
                        const res = await api.generateAllExcel();
                        showToast(`Generated Master + ${res.perUserPaths.length} user workbook(s)`);
                        await api.openPath(res.masterPath);
                      } catch (err) {
                        showToast(err.message, true);
                      }
                    }}
                  >
                    Generate All Excel Files
                  </button>
                  <button type="button" className="btn btn-ghost" onClick={() => api.openExcelDir()}>
                    Open Folder
                  </button>
                </div>
              </div>

              <div className="card">
                <div className="card-header">
                  <div>
                    <h2 className="card-title">Formatted Daily Summary Report</h2>
                    <div className="card-sub">Generate, copy, print A4 PDF, or share directly via Email or WhatsApp.</div>
                  </div>
                  <div className="action-row">
                    <DatePickerInput value={repDate} onChange={setRepDate} width={155} />
                    <select
                      style={{ width: 150 }}
                      value={repBranch}
                      onChange={(e) => {
                        const nextBranch = e.target.value;
                        setRepBranch(nextBranch);
                        if (nextBranch !== 'all' && repEmpName !== 'All Employees') {
                          const matchEmp = employees.find((emp) => emp.name === repEmpName);
                          if (!matchEmp || (matchEmp.branch || 'Ahmedabad') !== nextBranch) {
                            setRepEmpName('All Employees');
                          }
                        }
                      }}
                    >
                      <option value="all">All Branches</option>
                      {BRANCHES.map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                    </select>
                    <select
                      style={{ width: 190 }}
                      value={repEmpName}
                      onChange={(e) => setRepEmpName(e.target.value)}
                    >
                      <option>All Employees</option>
                      {repBranchEmployees
                        .map((e) => e.name)
                        .filter(Boolean)
                        .map((name) => (
                          <option key={name}>{name}</option>
                        ))}
                    </select>
                    <button type="button" className="btn btn-primary btn-sm" onClick={generateTextReport} disabled={repLoading}>
                      {repLoading ? 'Generating...' : 'Generate Report'}
                    </button>
                  </div>
                </div>

                <div className="action-row" style={{ marginBottom: 12 }}>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={!repText}
                    onClick={() => {
                      navigator.clipboard.writeText(repText);
                      showToast('Report copied to clipboard');
                    }}
                  >
                    Copy Text
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={!repText}
                    onClick={() => {
                      const escaped = repText
                        .replace(/&/g, '&amp;')
                        .replace(/</g, '&lt;')
                        .replace(/>/g, '&gt;');
                      api.printReportHtml(
                        `<!doctype html><html><head><meta charset='utf-8'><title>TRIPOLY Report</title><style>body{font-family:Arial,sans-serif;margin:15mm}pre{white-space:pre-wrap;font-size:10pt}</style></head><body><h1>TRIPOLY STUDIO</h1><pre>${escaped}</pre></body></html>`
                      );
                    }}
                  >
                    Print A4
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={!repText}
                    onClick={() => {
                      const subj = encodeURIComponent(`TRIPOLY Daily Report - ${formatDateDmy(repDate)}`);
                      api.openExternal(`mailto:${REPORT_EMAILS.join(';')}?subject=${subj}&body=${encodeURIComponent(repText)}`);
                    }}
                  >
                    Send Email
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={!repText}
                    onClick={() =>
                      api.openExternal(`https://wa.me/${ADMIN_PHONE}?text=${encodeURIComponent(repText)}`)
                    }
                  >
                    Send WhatsApp
                  </button>
                </div>

                {repLoading ? (
                  <PageLoader title="Generating Daily Summary Report..." compact />
                ) : (
                <textarea
                  rows={13}
                  style={{ width: '100%', fontFamily: 'Consolas, monospace', fontSize: 12 }}
                  placeholder="Click 'Generate Report' above to preview today's summary..."
                  value={repText}
                  onChange={(e) => setRepText(e.target.value)}
                />
                )}
              </div>
            </>
          )}
            </>
          )}
        </main>
      </div>

      {/* Lightbox Zoom Modal */}
      {lightboxOpen && shotPreviewUrl && (
        <div className="lightbox-backdrop" onClick={() => setLightboxOpen(false)}>
          <img
            src={shotPreviewUrl}
            alt="Screenshot Zoom"
            className="lightbox-img"
            onClick={(e) => e.stopPropagation()}
          />
          <div
            style={{ display: 'flex', alignItems: 'center', gap: 10, color: '#fff', flexWrap: 'wrap' }}
            onClick={(e) => e.stopPropagation()}
          >
            {activeLightboxPool.length > 1 && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => stepSelectedShot(-1)}>
                ‹ Previous
              </button>
            )}
            <span style={{ fontWeight: 600 }}>
              {selectedShot ? `${selectedShot.employee_name} — ${formatDateTimeDmy(selectedShot.captured_at)}` : 'Screenshot Preview'}
              {activeLightboxPool.length > 1 && selectedShotIndex >= 0
                ? ` (${selectedShotIndex + 1} / ${activeLightboxPool.length})`
                : ''}
            </span>
            {activeLightboxPool.length > 1 && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => stepSelectedShot(1)}>
                Next ›
              </button>
            )}
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setLightboxOpen(false)}>
              Close (Esc)
            </button>
          </div>
        </div>
      )}

      {/* Edit Employee Modal */}
      {editEmpModal && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <div className="modal-head">
              <h3 className="card-title">Edit Employee Profile — {editEmpModal.name}</h3>
              <button type="button" className="btn btn-ghost btn-xs" onClick={() => setEditEmpModal(null)}>
                ✕
              </button>
            </div>
            <div className="form-grid" style={{ marginBottom: 14 }}>
              <div className="field">
                <label>Full Name</label>
                <input
                  value={editEmpModal.name}
                  onChange={(e) => setEditEmpModal((m) => ({ ...m, name: e.target.value }))}
                />
              </div>
              <div className="field">
                <label>Branch</label>
                <select
                  value={editEmpModal.branch}
                  onChange={(e) => setEditEmpModal((m) => ({ ...m, branch: e.target.value }))}
                >
                  {!BRANCHES.includes(editEmpModal.branch) && editEmpModal.branch && (
                    <option value={editEmpModal.branch}>{editEmpModal.branch}</option>
                  )}
                  {BRANCHES.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Designation</label>
                <select
                  value={editEmpModal.role}
                  onChange={(e) => setEditEmpModal((m) => ({ ...m, role: e.target.value }))}
                >
                  {!DESIGNATIONS.includes(editEmpModal.role) && editEmpModal.role && (
                    <option value={editEmpModal.role}>{editEmpModal.role}</option>
                  )}
                  {DESIGNATIONS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>PC ID</label>
                <input
                  value={editEmpModal.pc_id}
                  onChange={(e) => setEditEmpModal((m) => ({ ...m, pc_id: e.target.value.toUpperCase() }))}
                />
              </div>
              <div className="field full">
                <label>Workstation Approval Status</label>
                <select
                  value={editEmpModal.approval_status}
                  onChange={(e) => setEditEmpModal((m) => ({ ...m, approval_status: e.target.value }))}
                >
                  <option value="approved">Approved</option>
                  <option value="pending">Pending</option>
                  <option value="rejected">Rejected</option>
                  <option value="disabled">Disabled</option>
                </select>
              </div>
            </div>

            <label className="toggle-line" style={{ marginBottom: 12 }}>
              <span>Use Custom Per-Employee Policy Override</span>
              <input
                type="checkbox"
                style={{ width: 17, height: 17 }}
                checked={editEmpModal.useOverride}
                onChange={(e) => setEditEmpModal((m) => ({ ...m, useOverride: e.target.checked }))}
              />
            </label>

            {editEmpModal.useOverride && (
              <div className="form-grid" style={{ marginBottom: 14 }}>
                <div className="field">
                  <label>Idle Threshold (seconds)</label>
                  <input
                    type="number"
                    min={5}
                    value={editEmpModal.idle_threshold_seconds}
                    onChange={(e) =>
                      setEditEmpModal((m) => ({ ...m, idle_threshold_seconds: e.target.value }))
                    }
                  />
                </div>
                <div className="field">
                  <label>Screenshot Interval (seconds)</label>
                  <input
                    type="number"
                    min={0}
                    value={editEmpModal.screenshot_interval_seconds}
                    onChange={(e) =>
                      setEditEmpModal((m) => ({ ...m, screenshot_interval_seconds: e.target.value }))
                    }
                  />
                </div>
              </div>
            )}

            <div className="toolbar" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-ghost" onClick={() => setEditEmpModal(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={async () => {
                  try {
                    const cleanName = String(editEmpModal.name || '').trim();
                    const cleanPcId = String(editEmpModal.pc_id || '').trim().toUpperCase();
                    if (!cleanName) {
                      return showToast('Employee name is required.', true);
                    }
                    if (!cleanPcId) {
                      return showToast('PC ID is required.', true);
                    }
                    const payload = {
                      name: cleanName,
                      branch: editEmpModal.branch,
                      role: editEmpModal.role,
                      pc_id: cleanPcId,
                      approval_status: editEmpModal.approval_status,
                    };
                    if (editEmpModal.useOverride) {
                      const ovIdleRaw = Number.parseInt(editEmpModal.idle_threshold_seconds, 10);
                      const ovShotRaw = Number.parseInt(editEmpModal.screenshot_interval_seconds, 10);
                      const ovShot = Number.isNaN(ovShotRaw) ? 600 : Math.max(0, ovShotRaw);
                      payload.policy_override = {
                        idle_threshold_seconds: Number.isNaN(ovIdleRaw) ? 60 : Math.max(5, ovIdleRaw),
                        screenshot_interval_seconds: ovShot,
                        screenshot_interval_minutes: ovShot === 0 ? 0 : Math.max(1, Math.round(ovShot / 60)),
                        pause_screenshots_when_idle: Boolean(policy.pause_screenshots_when_idle),
                        shift_start_time: String(policy.shift_start_time || '09:30').trim(),
                        shift_cutoff_time: String(policy.shift_cutoff_time || '19:00').trim(),
                        lunch_start_time: String(policy.lunch_start_time || '13:30').trim(),
                        lunch_end_time: String(policy.lunch_end_time || '14:30').trim(),
                        render_cpu_threshold: Number(policy.render_cpu_threshold || 60),
                      };
                    } else {
                      payload.clear_policy_override = true;
                    }
                    await api.updateEmployee(editEmpModal.employee_id, payload);
                    setEditEmpModal(null);
                    await refreshAll();
                    showToast('Employee profile updated');
                  } catch (err) {
                    showToast(err.message, true);
                  }
                }}
              >
                Save Profile
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Daily Work Data Modal */}
      {workModal && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <div className="modal-head">
              <h3 className="card-title">
                {workModal.record_id ? 'Edit' : 'Add'} Work Entry — {workModal.employee_name}
              </h3>
              <button type="button" className="btn btn-ghost btn-xs" onClick={() => setWorkModal(null)}>
                ✕
              </button>
            </div>

            <div className="form-grid" style={{ marginBottom: 14 }}>
              <div className="field">
                <label>Work Date</label>
                <DatePickerInput
                  value={workModal.work_date}
                  onChange={(val) => setWorkModal((m) => ({ ...m, work_date: val }))}
                />
              </div>

              <div className="field">
                <label>Lunch Time</label>
                <div className="lunch-badge">🍽 {workModal.lunch_time || '1:30 PM to 2:30 PM'}</div>
              </div>

              <div className="field full">
                <label>Project(s)</label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    style={{ flex: 1 }}
                    placeholder="Type a project name and press Enter or + Add"
                    value={workModal.projectDraft}
                    onChange={(e) => setWorkModal((m) => ({ ...m, projectDraft: e.target.value }))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        const val = workModal.projectDraft.trim();
                        if (!val) return;
                        setWorkModal((m) => ({
                          ...m,
                          projects: m.projects.some((p) => p.toLowerCase() === val.toLowerCase())
                            ? m.projects
                            : [...m.projects, val],
                          projectDraft: '',
                        }));
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => {
                      const val = workModal.projectDraft.trim();
                      if (!val) return;
                      setWorkModal((m) => ({
                        ...m,
                        projects: m.projects.some((p) => p.toLowerCase() === val.toLowerCase())
                          ? m.projects
                          : [...m.projects, val],
                        projectDraft: '',
                      }));
                    }}
                  >
                    + Add
                  </button>
                </div>
                {workModal.projects.length > 0 && (
                  <div className="project-chips">
                    {workModal.projects.map((proj) => (
                      <span key={proj} className="project-chip">
                        {proj}
                        <button
                          type="button"
                          onClick={() =>
                            setWorkModal((m) => ({
                              ...m,
                              projects: m.projects.filter((p) => p !== proj),
                            }))
                          }
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="field">
                <label>Project Start Time</label>
                <TimePickerInput
                  combinedMode
                  value={workModal.project_start_time}
                  onChange={(val) => setWorkModal((m) => ({ ...m, project_start_time: val }))}
                  placeholder="Auto on Start"
                />
              </div>

              <div className="field">
                <label>Completed Time</label>
                <TimePickerInput
                  combinedMode
                  value={workModal.project_end_time}
                  onChange={(val) => setWorkModal((m) => ({ ...m, project_end_time: val }))}
                  placeholder="Auto when Completed"
                />
              </div>

              <div className="field">
                <label>Office In</label>
                <TimePickerInput
                  combinedMode
                  value={workModal.office_in}
                  onChange={(val) => setWorkModal((m) => ({ ...m, office_in: val }))}
                  placeholder="--:--"
                />
              </div>

              <div className="field">
                <label>Desktop Start</label>
                <TimePickerInput
                  combinedMode
                  value={workModal.desktop_in}
                  onChange={(val) => setWorkModal((m) => ({ ...m, desktop_in: val }))}
                  placeholder="--:--"
                />
              </div>

              <div className="field">
                <label>System Exit</label>
                <TimePickerInput
                  combinedMode
                  value={workModal.system_out}
                  onChange={(val) => setWorkModal((m) => ({ ...m, system_out: val }))}
                  placeholder="--:--"
                />
              </div>

              <div className="field">
                <label>Work Hours</label>
                <input
                  value={workModal.work_hours}
                  placeholder="e.g. 8.5"
                  onChange={(e) => setWorkModal((m) => ({ ...m, work_hours: e.target.value }))}
                />
              </div>

              <div className="field full">
                <label>Status</label>
                <div className="status-pills-row">
                  {STATUS_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      className={`status-choice ${opt.className} ${
                        workModal.status === opt.value ? 'active' : ''
                      }`}
                      onClick={() => setWorkModal((m) => ({ ...m, status: opt.value }))}
                    >
                      {opt.value}
                    </button>
                  ))}
                </div>
              </div>

              <div className="field full">
                <label>Task / Progress</label>
                <textarea
                  value={workModal.task}
                  onChange={(e) => setWorkModal((m) => ({ ...m, task: e.target.value }))}
                />
              </div>

              <div className="field full">
                <label>Remarks / Notes</label>
                <textarea
                  value={workModal.remarks}
                  onChange={(e) => setWorkModal((m) => ({ ...m, remarks: e.target.value }))}
                />
              </div>
            </div>

            <div className="toolbar" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-ghost" onClick={() => setWorkModal(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={async () => {
                  try {
                    const wh = String(workModal.work_hours || '').trim();
                    const finalProjects = [...workModal.projects];
                    const draft = workModal.projectDraft.trim();
                    if (draft && !finalProjects.some((p) => p.toLowerCase() === draft.toLowerCase())) {
                      finalProjects.push(draft);
                    }
                    const startBase = workModal.preserved_started_at
                      ? workModal.preserved_started_at.slice(0, 10)
                      : workModal.work_date.trim();
                    const manualStartIso = workModal.project_start_time?.trim()
                      ? combineDateAnd12hToIso(startBase, workModal.project_start_time)
                      : '';
                    const startedAt =
                      manualStartIso && manualStartIso.slice(0, 16) !== workModal.preserved_started_at.slice(0, 16)
                        ? manualStartIso
                        : workModal.preserved_started_at || manualStartIso || nowIsoSeconds();

                    let completedAt = '';
                    if (workModal.status === 'Completed') {
                      const endBase = workModal.preserved_completed_at
                        ? workModal.preserved_completed_at.slice(0, 10)
                        : todayIso();
                      const manualEndIso = workModal.project_end_time?.trim()
                        ? combineDateAnd12hToIso(endBase, workModal.project_end_time)
                        : '';
                      completedAt =
                        manualEndIso && manualEndIso.slice(0, 16) !== workModal.preserved_completed_at.slice(0, 16)
                          ? manualEndIso
                          : workModal.preserved_completed_at || manualEndIso || nowIsoSeconds();
                    }

                    await api.upsertRecord(workModal.employee_id, {
                      record_id: workModal.record_id || undefined,
                      work_date: workModal.work_date.trim(),
                      projects: finalProjects,
                      project: finalProjects.join(', '),
                      started_at: startedAt,
                      completed_at: completedAt,
                      office_in: workModal.office_in.trim(),
                      desktop_in: workModal.desktop_in.trim(),
                      system_out: workModal.system_out.trim(),
                      lunch_time: workModal.lunch_time || '1:30 PM to 2:30 PM',
                      break_hours: 1,
                      work_hours: wh ? Number(wh) : null,
                      status: workModal.status,
                      task: workModal.task.trim(),
                      remarks: workModal.remarks.trim(),
                      updated_by: 'admin',
                    });
                    setWorkModal(null);
                    await refreshAll();
                    showToast('Daily work record saved');
                  } catch (err) {
                    showToast(err.message, true);
                  }
                }}
              >
                Save Work Data
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Admin Delete Confirmation Modal */}
      {deleteConfirmModal && (
        <div className="modal-backdrop" onClick={() => setDeleteConfirmModal(null)}>
          <div className="modal-card" style={{ maxWidth: 460 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h3 className="card-title">
                {deleteConfirmModal.action === 'reject_delete'
                  ? 'Keep Work Entry?'
                  : 'Confirm Delete Work Entry'}
              </h3>
              <button type="button" className="btn btn-ghost btn-xs" onClick={() => setDeleteConfirmModal(null)}>
                ✕
              </button>
            </div>
            <p className="card-sub" style={{ marginBottom: 12 }}>
              {deleteConfirmModal.action === 'reject_delete'
                ? 'Reject the employee delete request and restore this project entry as active?'
                : 'Are you sure you want to permanently delete this project entry from both the Admin Console and Employee App?'}
            </p>
            <div
              style={{
                background: 'var(--bg-muted, #f8fafc)',
                border: '1px solid var(--border)',
                borderRadius: 10,
                padding: '10px 12px',
                fontSize: 12.5,
                marginBottom: 16,
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
              }}
            >
              <div>
                <strong>Employee:</strong>{' '}
                {deleteConfirmModal.record.employee_name || deleteConfirmModal.record.employee_id}
              </div>
              <div>
                <strong>Date:</strong> {formatDateDmy(deleteConfirmModal.record.work_date)}
              </div>
              <div>
                <strong>Project(s):</strong> {getProjectList(deleteConfirmModal.record).join(', ') || '-'}
              </div>
              <div>
                <strong>Status:</strong> {deleteConfirmModal.record.status || '-'}
              </div>
              {deleteConfirmModal.record.task && (
                <div>
                  <strong>Task:</strong> {deleteConfirmModal.record.task}
                </div>
              )}
            </div>
            <div className="toolbar" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-ghost" onClick={() => setDeleteConfirmModal(null)}>
                Cancel
              </button>
              {deleteConfirmModal.action === 'reject_delete' ? (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={async () => {
                    const id = deleteConfirmModal.record.record_id;
                    setDeleteConfirmModal(null);
                    await handleRejectRecordDelete(id);
                  }}
                >
                  Yes, Keep Entry
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={async () => {
                    const id = deleteConfirmModal.record.record_id;
                    setDeleteConfirmModal(null);
                    await handleApproveRecordDelete(id);
                  }}
                >
                  Confirm &amp; Delete
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Screenshots Archive Download & Free VPS Space Modal */}
      {archiveModal && (() => {
        const monthCounts = new Map();
        for (const sh of allScreenshots) {
          const ym = String(sh.work_date || '').slice(0, 7);
          if (!/^\d{4}-\d{2}$/.test(ym)) continue;
          const prev = monthCounts.get(ym) || { month: ym, count: 0, bytes: 0 };
          prev.count += 1;
          prev.bytes += Number(sh.file_size || 0);
          monthCounts.set(ym, prev);
        }
        const availableMonths = Array.from(monthCounts.values()).sort((a, b) =>
          b.month.localeCompare(a.month)
        );
        const modalBranchEmployees =
          archiveModal.branch === 'all'
            ? employees
            : employees.filter((e) => (e.branch || 'Ahmedabad') === archiveModal.branch);
        const targetIdSet = Array.isArray(archiveModal.targetIds)
          ? new Set(archiveModal.targetIds)
          : null;

        const matchedShots = allScreenshots.filter((sh) => {
          if (targetIdSet) return targetIdSet.has(sh.screenshot_id);
          if (archiveModal.workDate) {
            if (sh.work_date !== archiveModal.workDate) return false;
          } else if (archiveModal.month && archiveModal.month !== 'all') {
            if (!String(sh.work_date || '').startsWith(`${archiveModal.month}-`)) return false;
          }
          if (archiveModal.employeeId) {
            if (sh.employee_id !== archiveModal.employeeId) return false;
          } else if (archiveModal.branch && archiveModal.branch !== 'all') {
            if ((empBranchMap.get(sh.employee_id) || 'Ahmedabad') !== archiveModal.branch) return false;
          }
          return true;
        });

        const matchedBytes = matchedShots.reduce((acc, s) => acc + Number(s.file_size || 0), 0);
        const matchedEmpCount = new Set(matchedShots.map((s) => s.employee_id)).size;

        return (
          <div className="modal-backdrop">
            <div className="modal-card" style={{ maxWidth: 640 }}>
              <div className="modal-head">
                <div>
                  <h3 className="card-title">
                    {archiveModal.mode === 'download'
                      ? 'Download Screenshots Archive Folder'
                      : 'Free VPS Disk Space'}
                  </h3>
                  <div className="card-sub">
                    {archiveModal.mode === 'download'
                      ? 'Saves all matching screenshots organized into Employee → Date (DD-MM-YYYY) folders.'
                      : 'Permanently delete downloaded/old screenshots from the VPS disk and database.'}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  disabled={archiveModal.running}
                  onClick={() => setArchiveModal(null)}
                >
                  ✕
                </button>
              </div>

              <div className="segmented-toggle" style={{ marginBottom: 14, width: 'fit-content' }}>
                <button
                  type="button"
                  disabled={archiveModal.running}
                  className={`segmented-btn ${archiveModal.mode === 'download' ? 'active' : ''}`}
                  onClick={() =>
                    setArchiveModal((m) => ({
                      ...m,
                      mode: 'download',
                      targetIds: null,
                      confirmChecked: false,
                    }))
                  }
                >
                  ⬇ Download Folder
                </button>
                <button
                  type="button"
                  disabled={archiveModal.running}
                  className={`segmented-btn ${archiveModal.mode === 'cleanup' ? 'active' : ''}`}
                  onClick={() =>
                    setArchiveModal((m) => ({
                      ...m,
                      mode: 'cleanup',
                      confirmChecked: false,
                    }))
                  }
                >
                  🗑 Free VPS Space
                </button>
              </div>

              {targetIdSet ? (
                <div
                  style={{
                    padding: '10px 12px',
                    borderRadius: 10,
                    background: 'var(--primary-soft)',
                    border: '1px solid #bfdbfe',
                    marginBottom: 14,
                    fontSize: 12.5,
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 10,
                  }}
                >
                  <span>
                    Scoped strictly to the <b>{matchedShots.length}</b> screenshot(s) you just downloaded safely to disk.
                  </span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    onClick={() => setArchiveModal((m) => ({ ...m, targetIds: null }))}
                  >
                    Use Filter Instead
                  </button>
                </div>
              ) : (
                <div className="form-grid" style={{ marginBottom: 14 }}>
                  <div className="field">
                    <label>Month</label>
                    <select
                      disabled={archiveModal.running}
                      value={archiveModal.month}
                      onChange={(e) =>
                        setArchiveModal((m) => ({
                          ...m,
                          month: e.target.value,
                          workDate: '',
                          result: null,
                        }))
                      }
                    >
                      <option value="all">All Months ({allScreenshots.length} shots)</option>
                      {availableMonths.map((mo) => (
                        <option key={mo.month} value={mo.month}>
                          {formatMonthLabel(mo.month)} — {mo.count} shots
                          {mo.bytes > 0 ? ` (${formatBytes(mo.bytes)})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label>Specific Date (Optional)</label>
                    <DatePickerInput
                      value={archiveModal.workDate}
                      onChange={(val) =>
                        setArchiveModal((m) => ({
                          ...m,
                          workDate: val,
                          result: null,
                        }))
                      }
                      width="100%"
                    />
                  </div>
                  <div className="field">
                    <label>Branch</label>
                    <select
                      disabled={archiveModal.running}
                      value={archiveModal.branch}
                      onChange={(e) => {
                        const nextB = e.target.value;
                        setArchiveModal((m) => {
                          const keepEmp =
                            !m.employeeId ||
                            nextB === 'all' ||
                            (empBranchMap.get(m.employeeId) || 'Ahmedabad') === nextB;
                          return {
                            ...m,
                            branch: nextB,
                            employeeId: keepEmp ? m.employeeId : '',
                            result: null,
                          };
                        });
                      }}
                    >
                      <option value="all">All Branches</option>
                      {BRANCHES.map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label>Employee</label>
                    <select
                      disabled={archiveModal.running}
                      value={archiveModal.employeeId}
                      onChange={(e) =>
                        setArchiveModal((m) => ({
                          ...m,
                          employeeId: e.target.value,
                          result: null,
                        }))
                      }
                    >
                      <option value="">All Employees</option>
                      {[...modalBranchEmployees]
                        .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')))
                        .map((emp) => (
                          <option key={emp.employee_id} value={emp.employee_id}>
                            {emp.name}
                          </option>
                        ))}
                    </select>
                  </div>
                </div>
              )}

              <div
                style={{
                  background: '#f8fafc',
                  border: '1px solid var(--border)',
                  borderRadius: 10,
                  padding: '12px 14px',
                  marginBottom: 14,
                  fontSize: 12.5,
                }}
              >
                <div style={{ fontWeight: 700, marginBottom: 4 }}>
                  Matched: {matchedShots.length} screenshot(s) • {matchedEmpCount} employee(s) •{' '}
                  {matchedBytes > 0 ? formatBytes(matchedBytes) : 'Size calculated on delete'}
                </div>
                {archiveModal.mode === 'download' ? (
                  <div style={{ color: 'var(--muted)', fontSize: 12 }}>
                    Folder structure created inside your chosen folder:{' '}
                    <code>&lt;Chosen Folder&gt;\Employee Name\DD-MM-YYYY\screenshot.jpg</code>
                  </div>
                ) : (
                  <div style={{ color: '#991b1b', fontSize: 12 }}>
                    This permanently deletes these {matchedShots.length} screenshot(s) from the VPS disk and MongoDB so
                    space is freed for upcoming months.
                  </div>
                )}
              </div>

              {archiveModal.running && archiveModal.progress && (
                <div style={{ marginBottom: 14 }}>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: 12,
                      fontWeight: 700,
                      marginBottom: 6,
                    }}
                  >
                    <span>
                      Downloading {archiveModal.progress.done} / {archiveModal.progress.total}...
                    </span>
                    <span>{formatBytes(archiveModal.progress.downloadedBytes)}</span>
                  </div>
                  <div
                    style={{
                      height: 8,
                      borderRadius: 999,
                      background: '#e2e8f0',
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        height: '100%',
                        width: `${Math.round(
                          (archiveModal.progress.done / Math.max(1, archiveModal.progress.total)) * 100
                        )}%`,
                        background: 'var(--primary)',
                        transition: 'width 0.15s ease',
                      }}
                    />
                  </div>
                  <div
                    style={{
                      fontSize: 11,
                      color: 'var(--muted)',
                      marginTop: 5,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {archiveModal.progress.currentLabel}
                  </div>
                </div>
              )}

              {archiveModal.result && archiveModal.mode === 'download' && (
                <div
                  style={{
                    padding: '12px 14px',
                    borderRadius: 10,
                    background: archiveModal.result.failed === 0 ? '#f0fdf4' : '#fffbeb',
                    border: `1px solid ${archiveModal.result.failed === 0 ? '#bbf7d0' : '#fde68a'}`,
                    marginBottom: 14,
                    fontSize: 12.5,
                  }}
                >
                  <div style={{ fontWeight: 700, marginBottom: 4 }}>
                    Downloaded {archiveModal.result.downloaded} / {archiveModal.result.total} screenshot(s) (
                    {formatBytes(archiveModal.result.downloadedBytes)})
                    {archiveModal.result.failed > 0 ? ` • ${archiveModal.result.failed} failed` : ''}
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--muted)', wordBreak: 'break-all', marginBottom: 10 }}>
                    Saved in: {archiveModal.result.targetDir}
                  </div>
                  <div className="action-row">
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => api.openPath(archiveModal.result.targetDir)}
                    >
                      Open Folder
                    </button>
                    {archiveModal.result.failed === 0 && archiveModal.result.downloaded > 0 && (
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() =>
                          setArchiveModal((m) => ({
                            ...m,
                            mode: 'cleanup',
                            targetIds: archiveModal.result.succeededIds,
                            confirmChecked: false,
                          }))
                        }
                      >
                        🗑 Delete These {archiveModal.result.downloaded} Downloaded File(s) from VPS
                      </button>
                    )}
                  </div>
                </div>
              )}

              {archiveModal.mode === 'cleanup' && (
                <label className="toggle-line" style={{ marginBottom: 14 }}>
                  <span style={{ fontSize: 12.5 }}>
                    I confirm these screenshots are downloaded/backed up and want to delete them permanently from the VPS.
                  </span>
                  <input
                    type="checkbox"
                    style={{ width: 17, height: 17 }}
                    checked={Boolean(archiveModal.confirmChecked)}
                    disabled={archiveModal.running}
                    onChange={(e) => setArchiveModal((m) => ({ ...m, confirmChecked: e.target.checked }))}
                  />
                </label>
              )}

              <div className="toolbar" style={{ justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={archiveModal.running}
                  onClick={() => setArchiveModal(null)}
                >
                  Close
                </button>
                {archiveModal.mode === 'download' ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={archiveModal.running || matchedShots.length === 0}
                    onClick={async () => {
                      try {
                        const targetDir = await api.chooseScreenshotArchiveDir();
                        if (!targetDir) return;
                        setArchiveModal((m) => ({
                          ...m,
                          running: true,
                          result: null,
                          progress: {
                            done: 0,
                            total: matchedShots.length,
                            downloadedBytes: 0,
                            currentLabel: 'Starting download...',
                          },
                        }));
                        const res = await api.downloadScreenshotsFolder({
                          targetDir,
                          screenshots: matchedShots,
                        });
                        setArchiveModal((m) => (m ? { ...m, running: false, result: res } : m));
                        showToast(
                          res.failed === 0
                            ? `Downloaded ${res.downloaded} screenshot(s) cleanly`
                            : `Downloaded ${res.downloaded}, failed ${res.failed}`,
                          res.failed > 0
                        );
                      } catch (err) {
                        setArchiveModal((m) => (m ? { ...m, running: false } : m));
                        showToast(err?.message || 'Archive download failed', true);
                      }
                    }}
                  >
                    {archiveModal.running
                      ? 'Downloading...'
                      : `📁 Choose Folder & Download (${matchedShots.length})`}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-danger"
                    disabled={
                      archiveModal.running || matchedShots.length === 0 || !archiveModal.confirmChecked
                    }
                    onClick={async () => {
                      try {
                        setArchiveModal((m) => ({ ...m, running: true }));
                        const payload = targetIdSet
                          ? { screenshot_ids: archiveModal.targetIds }
                          : {
                              month:
                                !archiveModal.workDate && archiveModal.month !== 'all'
                                  ? archiveModal.month
                                  : null,
                              work_date: archiveModal.workDate || null,
                              employee_id: archiveModal.employeeId || null,
                              branch:
                                !archiveModal.employeeId && archiveModal.branch !== 'all'
                                  ? archiveModal.branch
                                  : null,
                              delete_all:
                                !archiveModal.workDate &&
                                archiveModal.month === 'all' &&
                                !archiveModal.employeeId &&
                                archiveModal.branch === 'all',
                            };
                        const delRes = await api.bulkDeleteScreenshots({
                          ...payload,
                          fallbackIds: matchedShots.map((s) => s.screenshot_id),
                        });
                        setArchiveModal(null);
                        setSelectedShotId('');
                        await Promise.all([refreshAll(), loadScreenshots(shotDate, shotEmpId)]);
                        showToast(
                          `Deleted ${delRes.deleted_count} screenshot(s) from VPS${
                            delRes.freed_bytes > 0 ? ` — freed ${formatBytes(delRes.freed_bytes)}` : ''
                          }`
                        );
                      } catch (err) {
                        setArchiveModal((m) => (m ? { ...m, running: false } : m));
                        showToast(err?.message || 'Failed to delete screenshots from VPS', true);
                      }
                    }}
                  >
                    {archiveModal.running
                      ? 'Deleting...'
                      : `🗑 Delete ${matchedShots.length} Screenshot(s) from VPS`}
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Change Admin Password Modal */}
      {pwModalOpen && (
        <div className="modal-backdrop">
          <div className="modal-card" style={{ maxWidth: 420 }}>
            <div className="modal-head">
              <h3 className="card-title">Change Admin Password</h3>
              <button type="button" className="btn btn-ghost btn-xs" onClick={() => setPwModalOpen(false)}>
                ✕
              </button>
            </div>
            <div className="field" style={{ marginBottom: 14 }}>
              <label>New Password (min 8 characters)</label>
              <input
                type="password"
                value={newAdminPw}
                onChange={(e) => setNewAdminPw(e.target.value)}
              />
            </div>
            <div className="toolbar" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-ghost" onClick={() => setPwModalOpen(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={async () => {
                  try {
                    await api.changePassword(newAdminPw);
                    setPwModalOpen(false);
                    showToast('Admin password updated');
                  } catch (err) {
                    showToast(err.message, true);
                  }
                }}
              >
                Update Password
              </button>
            </div>
          </div>
        </div>
      )}

      {toast.text && <div className={`toast ${toast.isError ? 'error' : ''}`}>{toast.text}</div>}
    </div>
  );
}
