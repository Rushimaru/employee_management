import React, { useEffect, useMemo, useState } from 'react';
import {
  BRANCHES,
  COMPANY_EMAIL,
  COMPANY_PHONE,
  DESIGNATIONS,
  combineDateAnd12hToIso,
  formatDateDmy,
  formatDateTimeDmy,
  formatDurationHms,
  formatHms,
  nowIsoSeconds,
  nowTime12h,
  setTrustedClock,
  splitIsoTo12h,
  todayIso,
} from './constants';
import { DatePickerInput, TimePickerInput } from './components/Pickers';
import logoImg from '../assets/tripoly_logo_banner.webp';

const api = window.tripolyEmployee;

const STATUS_OPTIONS = ['Not Started', 'In Progress', 'Completed', 'On Hold', 'Blocked'];

function format24to12(hhmm) {
  const m = String(hhmm || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return { time: '', ampm: 'AM', full: String(hhmm || '') };
  let h = Number(m[1]);
  const ampm = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  const time = `${String(h).padStart(2, '0')}:${m[2]}`;
  return { time, ampm, full: `${h}:${m[2]} ${ampm}` };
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

function statusBadgeClass(st) {
  if (st === 'Completed') return 'pill-success';
  if (st === 'In Progress') return 'pill-info';
  if (st === 'Blocked') return 'pill-danger';
  if (st === 'On Hold') return 'pill-warning';
  return 'pill-neutral';
}

function SplitBrandPanel({ subtitle, bullets, children }) {
  return (
    <div className="split-shell">
      <aside className="brand-panel">
        <div>
          <div className="brand-logo-box" style={{ maxWidth: 250 }}>
            <img src={logoImg} alt="TriPoly Studio" className="brand-wordmark" />
          </div>
          <div className="brand-sub" style={{ marginTop: 12 }}>{subtitle}</div>
          <div className="brand-divider" />
          <ul className="brand-bullets">
            {bullets.map((b) => (
              <li key={b}>✓ {b}</li>
            ))}
          </ul>
        </div>
        <div className="brand-footer">
          <div>Support: {COMPANY_EMAIL}</div>
          <div>Phone: {COMPANY_PHONE}</div>
        </div>
      </aside>
      <main className="split-main">{children}</main>
    </div>
  );
}

export default function App() {
  const [snap, setSnap] = useState(null);
  const [activeTab, setActiveTab] = useState('workboard');
  const [toast, setToast] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Enrollment form
  const [enrollUrl, setEnrollUrl] = useState('https://employee-api.theboxsync.com');
  const [enrollName, setEnrollName] = useState('');
  const [enrollBranch, setEnrollBranch] = useState(BRANCHES[0]);
  const [enrollRole, setEnrollRole] = useState(DESIGNATIONS[0]);
  const [submittingEnroll, setSubmittingEnroll] = useState(false);

  // Workboard form
  const [editingRecordId, setEditingRecordId] = useState('');
  const [deleteModalRecord, setDeleteModalRecord] = useState(null);
  const [viewRecordModal, setViewRecordModal] = useState(null);
  const [projectsList, setProjectsList] = useState([]);
  const [projectDraft, setProjectDraft] = useState('');
  const [projectStartDate, setProjectStartDate] = useState(todayIso());
  const [projectStartTime, setProjectStartTime] = useState('');
  const [projectStartAmPm, setProjectStartAmPm] = useState('AM');
  const [projectEndDate, setProjectEndDate] = useState('');
  const [projectEndTime, setProjectEndTime] = useState('');
  const [projectEndAmPm, setProjectEndAmPm] = useState('PM');
  const [preservedTiming, setPreservedTiming] = useState({
    office_in: '',
    desktop_in: '',
    system_out: '',
    started_at: '',
    completed_at: '',
  });
  const [status, setStatus] = useState('In Progress');
  const [task, setTask] = useState('');
  const [remarks, setRemarks] = useState('');
  const [workSearch, setWorkSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3200);
  };

  useEffect(() => {
    const applySnap = (data) => {
      if (data) {
        setTrustedClock({
          offsetMs: data.trusted_clock_offset_ms ?? 0,
          timeZone: data.studio_timezone || 'Asia/Kolkata',
        });
      }
      setSnap(data);
    };

    api.getBootstrap().then((data) => {
      applySnap(data);
      if (data.settings?.server_url) setEnrollUrl(data.settings.server_url);
      if (data.profile?.name) setEnrollName(data.profile.name);
      if (data.profile?.branch) setEnrollBranch(data.profile.branch);
      if (data.profile?.role) setEnrollRole(data.profile.role);
    });

    const unsubState = api.onStateUpdate((data) => applySnap(data));
    const unsubNav = api.onNavigateTab((tab) => {
      setActiveTab(tab === 'screenshots' ? 'workboard' : tab);
    });
    return () => {
      unsubState();
      unsubNav();
    };
  }, []);

  const combinedProjectsText = useMemo(() => {
    const items = [...projectsList];
    const draft = projectDraft.trim();
    if (draft && !items.some((p) => p.toLowerCase() === draft.toLowerCase())) {
      items.push(draft);
    }
    return items.join(', ');
  }, [projectsList, projectDraft]);

  useEffect(() => {
    api.setActiveProject(combinedProjectsText);
  }, [combinedProjectsText]);

  const recentProjectSuggestions = useMemo(() => {
    const seen = new Set(projectsList.map((p) => p.toLowerCase()));
    const out = [];
    for (const rec of snap?.work_records || []) {
      const list = Array.isArray(rec.projects) && rec.projects.length
        ? rec.projects
        : String(rec.project || '')
            .split(',')
            .map((x) => x.trim())
            .filter(Boolean);
      for (const p of list) {
        if (!seen.has(p.toLowerCase())) {
          seen.add(p.toLowerCase());
          out.push(p);
        }
        if (out.length >= 6) return out;
      }
    }
    return out;
  }, [snap?.work_records, projectsList]);

  const filteredRecords = useMemo(() => {
    const list = snap?.work_records || [];
    const q = workSearch.trim().toLowerCase();
    return list.filter((r) => {
      if (statusFilter !== 'All' && r.status !== statusFilter) return false;
      if (!q) return true;
      return `${r.work_date || ''} ${formatDateDmy(r.work_date)} ${r.project || ''} ${r.status || ''} ${r.task || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [snap?.work_records, workSearch, statusFilter]);

  if (!snap) {
    return <div style={{ padding: 30 }}>Loading TRIPOLY Employee Workstation...</div>;
  }

  const { profile, identity, policy } = snap;
  const approvalStatus = profile?.approval_status || 'unregistered';

  // ---- Enrollment Screen ----
  if (approvalStatus === 'unregistered') {
    const handleEnrollSubmit = async (e) => {
      e.preventDefault();
      setErrorMsg('');
      if (!enrollName.trim()) {
        setErrorMsg('Please enter your full name.');
        return;
      }
      setSubmittingEnroll(true);
      try {
        const nextSnap = await api.submitEnrollment({
          server_url: enrollUrl,
          name: enrollName,
          branch: enrollBranch,
          role: enrollRole,
        });
        setSnap(nextSnap);
        showToast('Access request submitted');
      } catch (err) {
        setErrorMsg(err.message || 'Failed to submit enrollment request.');
      } finally {
        setSubmittingEnroll(false);
      }
    };

    return (
      <SplitBrandPanel
        subtitle="EMPLOYEE WORKSTATION"
        bullets={[
          'Automatic PC ID & IP detection',
          'One-time Admin approval — auto sign-in daily',
          'Visible System Tray presence & shutdown logout',
          'Offline local queue with automatic cloud sync',
        ]}
      >
        <div className="card" style={{ width: '100%', maxWidth: 640 }}>
          <div className="card-header">
            <h2 className="card-title">Workstation Enrollment</h2>
            <p className="card-subtitle">
              Register once. After Admin approval, your workstation opens automatically on startup.
            </p>
          </div>
          <form onSubmit={handleEnrollSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="form-grid" style={{ gridTemplateColumns: '155px 1fr' }}>
              <label>Employee Full Name</label>
              <input
                value={enrollName}
                onChange={(e) => setEnrollName(e.target.value)}
                placeholder="e.g. Rahul Patel"
                required
              />

              <label>Branch</label>
              <select value={enrollBranch} onChange={(e) => setEnrollBranch(e.target.value)}>
                {BRANCHES.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>

              <label>Designation / Role</label>
              <select value={enrollRole} onChange={(e) => setEnrollRole(e.target.value)}>
                {DESIGNATIONS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>

            <div className="hw-strip">
              <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--muted)' }}>
                AUTO-DETECTED WORKSTATION IDENTITY
              </div>
              <div style={{ marginTop: 4, fontWeight: 700 }}>
                PC ID: {identity?.pc_id} &nbsp;•&nbsp; Hostname: {identity?.hostname} &nbsp;•&nbsp; IPv4:{' '}
                {(identity?.ipv4_list || []).join(', ') || 'Unavailable'}
              </div>
            </div>

            <div className="notice-box">
              <strong>Transparent Work Tracking Notice:</strong> Runs visibly in your System Tray during
              authorized work sessions. Records login time, PC shutdown/logout time, active vs. idle durations,
              and daily project entries according to company policy.
            </div>

            {errorMsg && <div className="pill pill-danger">{errorMsg}</div>}

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="submit" className="btn btn-primary" disabled={submittingEnroll}>
                {submittingEnroll ? 'Submitting...' : 'Submit Access Request →'}
              </button>
            </div>
          </form>
        </div>
        {toast && <div className="toast">{toast}</div>}
      </SplitBrandPanel>
    );
  }

  // ---- Pending / Rejected / Disabled Screen ----
  if (approvalStatus !== 'approved' || !profile?.device_token) {
    const statusTone = approvalStatus === 'pending' ? 'pill-warning' : 'pill-danger';

    return (
      <SplitBrandPanel
        subtitle="APPROVAL STATUS"
        bullets={[
          'Admin reviews your PC ID & Name once',
          'Checking server status automatically every 5 seconds',
          'You will be signed in automatically once approved',
        ]}
      >
        <div className="card" style={{ width: '100%', maxWidth: 560 }}>
          <div className="card-header between">
            <div>
              <h2 className="card-title">Workstation Access Status</h2>
              <p className="card-subtitle">Employee: {profile?.name} • Branch: {profile?.branch || 'Ahmedabad'}</p>
            </div>
            <span className={`pill ${statusTone}`}>
              <span className="pulse-dot" />
              {approvalStatus.toUpperCase()}
            </span>
          </div>
          <div className="hw-strip" style={{ marginBottom: 14 }}>
            <div>
              <strong>PC ID:</strong> {identity?.pc_id} &nbsp;•&nbsp; <strong>IP:</strong> {identity?.primary_ip}
            </div>
          </div>
          <p style={{ color: 'var(--text-sec)', lineHeight: 1.5, marginBottom: 16 }}>
            {approvalStatus === 'pending'
              ? 'Your workstation request is waiting for Admin approval in TRIPOLY Admin. This screen refreshes automatically.'
              : `This workstation access is currently marked as "${approvalStatus}". Contact Admin or update your enrollment details.`}
          </p>
          <div className="between">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={async () => {
                setSnap(await api.resetEnrollmentView());
              }}
            >
              Edit / Re-Submit
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={async () => {
                try {
                  setSnap(await api.refreshStatus());
                  showToast('Status checked');
                } catch (err) {
                  showToast(err.message);
                }
              }}
            >
              Refresh Status
            </button>
          </div>
        </div>
        {toast && <div className="toast">{toast}</div>}
      </SplitBrandPanel>
    );
  }

  // ---- Workboard Helpers ----
  const handleAddProject = (nameOverride = null) => {
    const val = String(nameOverride ?? projectDraft).trim();
    if (!val) return;
    if (!projectsList.some((p) => p.toLowerCase() === val.toLowerCase())) {
      setProjectsList((prev) => [...prev, val]);
    }
    if (nameOverride === null) setProjectDraft('');
  };

  const handleRemoveProject = (name) => {
    setProjectsList((prev) => prev.filter((p) => p !== name));
  };

  const applyRecordToForm = (rec) => {
    if (!rec) return;
    if (rec.delete_status === 'pending_delete') {
      showToast('This entry has a pending delete request awaiting Admin approval');
      return;
    }
    setEditingRecordId(rec.record_id || '');
    const parsedProjects = Array.isArray(rec.projects) && rec.projects.length
      ? rec.projects
      : String(rec.project || '')
          .split(',')
          .map((x) => x.trim())
          .filter(Boolean);
    setProjectsList(parsedProjects);
    setProjectDraft('');
    const stSplit = splitIsoTo12h(rec.started_at);
    const endSplit = splitIsoTo12h(rec.completed_at);
    const endIsoDate = /^\d{4}-\d{2}-\d{2}/.test(String(rec.completed_at || ''))
      ? String(rec.completed_at).slice(0, 10)
      : '';
    setProjectStartDate(stSplit.date || rec.work_date || todayIso());
    setProjectStartTime(stSplit.time);
    setProjectStartAmPm(stSplit.ampm);
    setProjectEndDate(endSplit.date || endIsoDate);
    setProjectEndTime(endSplit.time);
    setProjectEndAmPm(endSplit.ampm);
    setPreservedTiming({
      office_in: rec.office_in || '',
      desktop_in: rec.desktop_in || '',
      system_out: rec.system_out || '',
      started_at: rec.started_at || '',
      completed_at: rec.completed_at || '',
    });
    setStatus(rec.status || 'In Progress');
    setTask(rec.task || '');
    setRemarks(rec.remarks || '');
    document.querySelector('.content-scroll')?.scrollTo({ top: 0, behavior: 'smooth' });
    showToast(`Editing entry (${rec.project || formatDateDmy(rec.work_date)})`);
  };

  const clearWorkForm = () => {
    setEditingRecordId('');
    setProjectsList([]);
    setProjectDraft('');
    setProjectStartDate(todayIso());
    setProjectStartTime('');
    setProjectStartAmPm('AM');
    setProjectEndDate('');
    setProjectEndTime('');
    setProjectEndAmPm('PM');
    setPreservedTiming({ office_in: '', desktop_in: '', system_out: '', started_at: '', completed_at: '' });
    setStatus('In Progress');
    setTask('');
    setRemarks('');
  };

  const handleSaveRecord = async (e) => {
    e.preventDefault();
    const cleanStartDate = projectStartDate.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanStartDate)) {
      showToast('Enter Project Start Date as DD/MM/YYYY');
      return;
    }
    const cleanEndDate = projectEndDate.trim();
    if (cleanEndDate && !/^\d{4}-\d{2}-\d{2}$/.test(cleanEndDate)) {
      showToast('Enter Project End Date as DD/MM/YYYY');
      return;
    }

    const finalProjects = [...projectsList];
    const draft = projectDraft.trim();
    if (draft && !finalProjects.some((p) => p.toLowerCase() === draft.toLowerCase())) {
      finalProjects.push(draft);
    }

    const prevStartDate = preservedTiming.started_at ? preservedTiming.started_at.slice(0, 10) : '';
    const manualStartIso = projectStartTime.trim()
      ? combineDateAnd12hToIso(cleanStartDate, projectStartTime, projectStartAmPm)
      : '';
    let startedAt = preservedTiming.started_at || '';
    if (manualStartIso) {
      if (
        manualStartIso.slice(0, 16) !== preservedTiming.started_at.slice(0, 16) ||
        cleanStartDate !== prevStartDate
      ) {
        startedAt = manualStartIso;
      }
    } else if (!startedAt || cleanStartDate !== prevStartDate) {
      startedAt =
        cleanStartDate === todayIso()
          ? nowIsoSeconds()
          : `${cleanStartDate}T${nowIsoSeconds().slice(11)}`;
    }

    const effectiveEndDate =
      cleanEndDate ||
      (preservedTiming.completed_at ? preservedTiming.completed_at.slice(0, 10) : todayIso());
    const prevEndDate = preservedTiming.completed_at ? preservedTiming.completed_at.slice(0, 10) : '';
    const manualEndIso = projectEndTime.trim()
      ? combineDateAnd12hToIso(effectiveEndDate, projectEndTime, projectEndAmPm)
      : '';

    let completedAt = '';
    if (status === 'Completed') {
      if (
        manualEndIso &&
        (manualEndIso.slice(0, 16) !== preservedTiming.completed_at.slice(0, 16) ||
          effectiveEndDate !== prevEndDate)
      ) {
        completedAt = manualEndIso;
      } else if (preservedTiming.completed_at && effectiveEndDate === prevEndDate) {
        completedAt = preservedTiming.completed_at;
      } else {
        completedAt =
          effectiveEndDate === todayIso()
            ? nowIsoSeconds()
            : `${effectiveEndDate}T${nowIsoSeconds().slice(11)}`;
      }
    } else if (manualEndIso) {
      completedAt = manualEndIso;
    } else if (cleanEndDate) {
      completedAt = cleanEndDate;
    }

    const activeHours = Number((snap.daily_active_seconds / 3600).toFixed(2));
    const res = await api.saveWorkRecord({
      record_id: editingRecordId || undefined,
      work_date: cleanStartDate,
      projects: finalProjects,
      project: finalProjects.join(', '),
      started_at: startedAt,
      completed_at: completedAt,
      office_in: preservedTiming.office_in || '',
      desktop_in: preservedTiming.desktop_in || todayLogin12Short,
      system_out: preservedTiming.system_out || '',
      lunch_time: lunchWindowLabel,
      break_hours: 1,
      work_hours: cleanStartDate === todayDateKey ? activeHours : null,
      status,
      task: task.trim(),
      remarks: remarks.trim(),
    });
    setSnap(res.snapshot);
    showToast(
      editingRecordId
        ? res?.synced
          ? `Updated entry for ${formatDateDmy(cleanStartDate)} — synced`
          : `Updated entry for ${formatDateDmy(cleanStartDate)} (offline — queued)`
        : res?.synced
        ? `Saved project entry for ${formatDateDmy(cleanStartDate)} — synced`
        : `Saved project entry for ${formatDateDmy(cleanStartDate)} (offline — queued)`
    );
    clearWorkForm();
  };

  const todayDateKey = snap?.studio_work_date || todayIso();
  const todaySessionsList = (snap?.sessions || []).filter((s) => s.work_date === todayDateKey);
  const firstSessionToday = todaySessionsList[todaySessionsList.length - 1] || null;
  const firstLoginIso = firstSessionToday?.login_at || '';
  const firstLogin12 = firstLoginIso ? format24to12(String(firstLoginIso).slice(11, 16)) : nowTime12h();
  const todayLogin12Short = firstLogin12.time ? `${firstLogin12.time} ${firstLogin12.ampm}` : '';

  const lunchStartLbl = format24to12(policy?.lunch_start_time || '13:30').full || '1:30 PM';
  const lunchEndLbl = format24to12(policy?.lunch_end_time || '14:30').full || '2:30 PM';
  const lunchWindowLabel = `${lunchStartLbl} to ${lunchEndLbl}`;

  const statePillClass =
    snap.tracker_state === 'Active'
      ? 'pill-success'
      : snap.tracker_state === 'Rendering'
      ? 'pill-info'
      : snap.tracker_state === 'Lunch Break'
      ? 'pill-info'
      : snap.tracker_state === 'Idle'
      ? 'pill-warning'
      : snap.tracker_state === 'Off-Shift' || snap.tracker_state === 'Standby'
      ? 'pill-neutral'
      : 'pill-info';

  const shiftTargetSec = 9 * 3600;
  const activePct = Math.min(100, (Number(snap.daily_active_seconds || 0) / shiftTargetSec) * 100);
  const renderPct = Math.min(100 - activePct, (Number(snap.daily_render_seconds || 0) / shiftTargetSec) * 100);
  const idlePct = Math.min(100 - activePct - renderPct, (Number(snap.daily_idle_seconds || 0) / shiftTargetSec) * 100);

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-brand">
          <div className="brand-logo-box">
            <img src={logoImg} alt="TriPoly Studio" className="brand-wordmark" />
          </div>
          <div style={{ fontSize: 12, color: '#93c5fd', fontWeight: 700, paddingLeft: 2 }}>
            {profile.name}
          </div>
        </div>

        <nav className="sidebar-nav">
          <button
            type="button"
            className={`nav-item ${activeTab === 'workboard' ? 'active' : ''}`}
            onClick={() => setActiveTab('workboard')}
          >
            <span className="nav-item-left">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="3" y="3" width="7" height="7" />
                <rect x="14" y="3" width="7" height="7" />
                <rect x="14" y="14" width="7" height="7" />
                <rect x="3" y="14" width="7" height="7" />
              </svg>
              <span>Daily Workboard</span>
            </span>
          </button>
          <button
            type="button"
            className={`nav-item ${activeTab === 'sessions' ? 'active' : ''}`}
            onClick={() => setActiveTab('sessions')}
          >
            <span className="nav-item-left">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="10" />
                <polyline points="12 6 12 12 16 14" />
              </svg>
              <span>Sessions & Shutdowns</span>
            </span>
          </button>
        </nav>

        <div className="sidebar-footer">
          <div className="sidebar-device-box">
            <div style={{ color: '#e2e8f0', fontWeight: 600 }}>{profile.role || 'Team Member'}</div>
            <div>Branch: {profile.branch || 'Ahmedabad'}</div>
            <div>{identity?.pc_id}</div>
            <div>IP: {identity?.primary_ip}</div>
          </div>

          <button
            type="button"
            className="btn btn-danger"
            style={{ width: '100%', justifyContent: 'center' }}
            onClick={() => api.logoutAndQuit()}
          >
            Logout & Exit
          </button>
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <div>
            <h2 className="page-heading">
              {activeTab === 'workboard' ? 'Daily Workboard' : 'Attendance & Shutdown Logs'}
            </h2>
            <p className="page-sub">
              {activeTab === 'workboard'
                ? 'PC login, shutdown & idle tracking run automatically — add your project updates below'
                : 'Audit workstation login, PC shutdown close time, and active vs. idle durations'}
            </p>
          </div>

          <div className="row">
            <span className={`pill ${statePillClass}`}>
              <span className="pulse-dot" />
              {snap.tracker_state}
            </span>
            <span className={`pill ${snap.online ? 'pill-success' : 'pill-warning'}`}>
              <span className="pulse-dot" />
              {snap.online ? 'Online' : 'Offline — Queued'}
            </span>
            {snap.clock_tampered && (
              <span className="pill pill-warning" title="PC system clock differs from studio server time — server time is enforced">
                Server Clock Active
              </span>
            )}
            <span style={{ color: 'var(--muted)', fontSize: 12 }}>
              Queue: {snap.pending_queue} • Synced: {snap.last_sync_at || '-'}
            </span>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={async () => {
                const next = await api.triggerSyncNow();
                setSnap(next);
                showToast(
                  next?.online
                    ? next?.pending_queue > 0
                      ? `Synced (${next.pending_queue} item(s) still retrying)`
                      : 'Synced successfully'
                    : `Offline — ${next?.pending_queue || 0} item(s) waiting in Queue`
                );
              }}
            >
              Sync Now
            </button>
          </div>
        </header>

        <div className="content-scroll">
          <div className="kpi-grid">
            <div
              className="kpi-card"
              style={{
                borderTopColor:
                  snap.tracker_state === 'Active'
                    ? 'var(--success)'
                    : snap.tracker_state === 'Rendering' || snap.tracker_state === 'Lunch Break'
                    ? 'var(--primary)'
                    : 'var(--warning)',
              }}
            >
              <div className="kpi-head">
                <div className="kpi-label">Workstation State</div>
                <span className={`pill ${statePillClass}`}>{snap.tracker_state}</span>
              </div>
              <div className="kpi-value">{snap.tracker_state}</div>
              <div className="kpi-sub">
                {snap.tracker_state === 'Rendering'
                  ? `CPU: ${snap.cpu_percent || 0}%${
                      snap.gpu_percent !== null && snap.gpu_percent !== undefined ? ` • GPU: ${snap.gpu_percent}%` : ''
                    } • Auto Render (>= ${policy?.render_cpu_threshold || 60}%) — Idle paused`
                  : snap.tracker_state === 'Lunch Break'
                  ? `Lunch Break (${lunchWindowLabel}) — Idle paused`
                  : `PC Login: ${todayLogin12Short || '-'} • Idle: ${policy?.idle_threshold_seconds}s (auto-checks render)`}
              </div>
            </div>
            <div className="kpi-card">
              <div className="kpi-head">
                <div className="kpi-label">Active Time Today</div>
                <span className="pill pill-info">Active</span>
              </div>
              <div className="kpi-value">{formatDurationHms(snap.daily_active_seconds)}</div>
              <div className="kpi-sub">Productive workstation activity</div>
            </div>
            <div className="kpi-card" style={{ borderTopColor: '#7c3aed' }}>
              <div className="kpi-head">
                <div className="kpi-label">Render Time Today</div>
                <span className="pill pill-info">Render</span>
              </div>
              <div className="kpi-value">{formatDurationHms(snap.daily_render_seconds || 0)}</div>
              <div className="kpi-sub">Auto-detected render when idle (&gt;= {policy?.render_cpu_threshold || 60}%)</div>
            </div>
            <div className="kpi-card" style={{ borderTopColor: 'var(--warning)' }}>
              <div className="kpi-head">
                <div className="kpi-label">Idle Time Today</div>
                <span className="pill pill-warning">Idle</span>
              </div>
              <div className="kpi-value">{formatDurationHms(snap.daily_idle_seconds)}</div>
              <div className="kpi-sub">Inactivity beyond {policy?.idle_threshold_seconds}s</div>
            </div>
          </div>

          {/* Shift Progress Bar */}
          <div className="shift-progress-card">
            <div className="between">
              <div style={{ fontWeight: 700, fontSize: 12, color: 'var(--text-sec)' }}>
                Today&apos;s Tracking (Logged In: {todayLogin12Short || '-'} • Auto Close on PC Shutdown • Lunch {lunchWindowLabel})
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                Active {activePct.toFixed(1)}% • Render {renderPct.toFixed(1)}% • Idle {idlePct.toFixed(1)}%
              </div>
            </div>
            <div className="progress-track">
              <div className="progress-active" style={{ width: `${activePct}%` }} />
              <div className="progress-render" style={{ width: `${renderPct}%` }} />
              <div className="progress-idle" style={{ width: `${idlePct}%` }} />
            </div>
          </div>

          {activeTab === 'workboard' && (
            <>
              <form className="card" onSubmit={handleSaveRecord} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className="card-header between" style={{ marginBottom: 2 }}>
                  <div>
                    <h3 className="card-title">Project &amp; Task Details</h3>
                    <p className="card-subtitle">
                      PC start/shutdown &amp; activity tracking are automatic — enter your project start/end dates &amp; work below
                    </p>
                  </div>
                  {editingRecordId && (
                    <div className="row">
                      <span className="pill pill-info">Editing Saved Entry</span>
                    </div>
                  )}
                </div>

                <div>
                  <label style={{ display: 'block', marginBottom: 5 }}>Project(s)</label>
                  <div className="row">
                    <input
                      value={projectDraft}
                      onChange={(e) => setProjectDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddProject();
                        }
                      }}
                      placeholder="Type project name & press Enter or + Add"
                    />
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ flexShrink: 0 }}
                      onClick={() => handleAddProject()}
                    >
                      + Add
                    </button>
                  </div>
                  {projectsList.length > 0 && (
                    <div className="project-chips">
                      {projectsList.map((p) => (
                        <span key={p} className="project-chip">
                          {p}
                          <button type="button" onClick={() => handleRemoveProject(p)} title="Remove">
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                  {recentProjectSuggestions.length > 0 && (
                    <div className="project-chips">
                      <span style={{ fontSize: 11, color: 'var(--muted)', alignSelf: 'center' }}>Quick add:</span>
                      {recentProjectSuggestions.map((p) => (
                        <button
                          key={p}
                          type="button"
                          className="project-chip suggestion"
                          onClick={() => handleAddProject(p)}
                        >
                          + {p}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="two-col">
                  <div>
                    <label style={{ display: 'block', marginBottom: 5 }}>Project Start Date &amp; Time</label>
                    <div className="row" style={{ flexWrap: 'wrap' }}>
                      <DatePickerInput
                        value={projectStartDate}
                        onChange={setProjectStartDate}
                        width={145}
                      />
                      <TimePickerInput
                        value={projectStartTime}
                        onChange={setProjectStartTime}
                        ampm={projectStartAmPm}
                        onAmPmChange={setProjectStartAmPm}
                        placeholder="Auto on Start"
                      />
                      <button
                        type="button"
                        className="btn btn-ghost"
                        onClick={() => {
                          const now = nowTime12h();
                          setProjectStartDate(todayIso());
                          setProjectStartTime(now.time);
                          setProjectStartAmPm(now.ampm);
                        }}
                      >
                        Now
                      </button>
                    </div>
                  </div>

                  <div>
                    <label style={{ display: 'block', marginBottom: 5 }}>Project End Date &amp; Time</label>
                    <div className="row" style={{ flexWrap: 'wrap' }}>
                      <DatePickerInput
                        value={projectEndDate}
                        onChange={setProjectEndDate}
                        width={145}
                        allowClear
                        placeholder="DD/MM/YYYY"
                      />
                      <TimePickerInput
                        value={projectEndTime}
                        onChange={setProjectEndTime}
                        ampm={projectEndAmPm}
                        onAmPmChange={setProjectEndAmPm}
                        placeholder="Auto when Completed"
                      />
                      <button
                        type="button"
                        className="btn btn-ghost"
                        onClick={() => {
                          const now = nowTime12h();
                          setProjectEndDate(todayIso());
                          setProjectEndTime(now.time);
                          setProjectEndAmPm(now.ampm);
                          setStatus('Completed');
                        }}
                      >
                        Now
                      </button>
                    </div>
                  </div>
                </div>

                <div>
                  <label style={{ display: 'block', marginBottom: 5 }}>Status</label>
                  <div className="status-pills-row">
                    {STATUS_OPTIONS.map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        className={`status-choice ${status === opt ? 'active' : ''}`}
                        onClick={() => {
                          setStatus(opt);
                          if (opt === 'Completed') {
                            if (!projectEndDate.trim()) {
                              setProjectEndDate(todayIso());
                            }
                            if (!projectEndTime.trim()) {
                              const now = nowTime12h();
                              setProjectEndTime(now.time);
                              setProjectEndAmPm(now.ampm);
                            }
                          } else {
                            setProjectEndTime('');
                          }
                        }}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="two-col">
                  <div>
                    <label style={{ display: 'block', marginBottom: 4 }}>Daily Task / Progress</label>
                    <textarea
                      rows={3}
                      value={task}
                      onChange={(e) => setTask(e.target.value)}
                      placeholder="Describe work completed or ongoing..."
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', marginBottom: 4 }}>Remarks / Follow-up</label>
                    <textarea
                      rows={3}
                      value={remarks}
                      onChange={(e) => setRemarks(e.target.value)}
                      placeholder="Any blockers or notes for tomorrow..."
                    />
                  </div>
                </div>

                <div className="between" style={{ paddingTop: 4 }}>
                  <button type="button" className="btn btn-ghost" onClick={clearWorkForm}>
                    {editingRecordId ? 'New Entry / Cancel Edit' : 'Clear Form'}
                  </button>
                  <button type="submit" className="btn btn-primary">
                    {editingRecordId ? 'Update Project Entry' : 'Save Daily Entry'}
                  </button>
                </div>
              </form>

              <div className="card">
                <div className="between" style={{ marginBottom: 12, flexWrap: 'wrap' }}>
                  <div>
                    <h3 className="card-title">Saved Daily Entries ({filteredRecords.length})</h3>
                    <p className="card-subtitle">
                      Save multiple project entries, click Edit to update, or double-click any row to view full details
                    </p>
                  </div>
                  <div className="row" style={{ flexWrap: 'wrap' }}>
                    {['All', ...STATUS_OPTIONS].map((st) => (
                      <button
                        key={st}
                        type="button"
                        className={`status-choice ${statusFilter === st ? 'active' : ''}`}
                        onClick={() => setStatusFilter(st)}
                      >
                        {st}
                      </button>
                    ))}
                    <input
                      style={{ width: 220 }}
                      placeholder="Search project or task..."
                      value={workSearch}
                      onChange={(e) => setWorkSearch(e.target.value)}
                    />
                  </div>
                </div>
                <div className="table-wrap" style={{ maxHeight: 260 }}>
                  <table>
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Project(s) / Client</th>
                        <th>Start Date &amp; Time</th>
                        <th>End Date &amp; Time</th>
                        <th>Status</th>
                        <th>Task / Progress</th>
                        <th>Remarks</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredRecords.map((r) => {
                        const projs =
                          Array.isArray(r.projects) && r.projects.length
                            ? r.projects
                            : String(r.project || '')
                                .split(',')
                                .map((x) => x.trim())
                                .filter(Boolean);
                        return (
                          <tr
                            key={r.record_id || `${r.work_date}-${r.project}`}
                            className={editingRecordId === r.record_id ? 'selected' : ''}
                            style={{ cursor: 'pointer' }}
                            title="Double-click to view full project details"
                            onDoubleClick={() => setViewRecordModal(r)}
                          >
                            <td>{formatDateDmy(r.work_date)}</td>
                            <td>
                              {projs.length ? (
                                <div className="project-chips" style={{ marginTop: 0 }}>
                                  {projs.map((p) => (
                                    <span key={p} className="project-chip">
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
                            <td>
                              <span className={`pill ${statusBadgeClass(r.status)}`}>{r.status || '-'}</span>
                            </td>
                            <td style={{ maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {r.task || '-'}
                            </td>
                            <td style={{ maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {r.remarks || '-'}
                            </td>
                            <td style={{ whiteSpace: 'nowrap' }} onDoubleClick={(e) => e.stopPropagation()}>
                              {r.delete_status === 'pending_delete' ? (
                                <span className="pill pill-warning" title="Waiting for Admin approval to delete">
                                  Delete Pending
                                </span>
                              ) : (
                                <div className="row" style={{ gap: 6 }}>
                                  <button
                                    type="button"
                                    className={`btn btn-xs ${editingRecordId === r.record_id ? 'btn-primary' : 'btn-secondary'}`}
                                    onClick={() => applyRecordToForm(r)}
                                  >
                                    {editingRecordId === r.record_id ? 'Editing' : '✎ Edit'}
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-danger btn-xs"
                                    onClick={() => setDeleteModalRecord(r)}
                                  >
                                    Delete
                                  </button>
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                      {!filteredRecords.length && (
                        <tr>
                          <td colSpan={8} style={{ textAlign: 'center', color: 'var(--muted)', padding: 22 }}>
                            No saved entries match your filter.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {activeTab === 'sessions' && (
            <div className="card">
              <div className="between" style={{ marginBottom: 12 }}>
                <div>
                  <h3 className="card-title">Session, Login & Shutdown History</h3>
                  <p className="card-subtitle">
                    Closing the window minimizes to System Tray. PC shutdown/restart logs Logout Time automatically.
                  </p>
                </div>
                <span className="pill pill-info">{(snap.sessions || []).length} recorded sessions</span>
              </div>
              <div className="table-wrap" style={{ maxHeight: 460 }}>
                <table>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>PC Login Start</th>
                      <th>System Close</th>
                      <th>Status / Reason</th>
                      <th>Active Time</th>
                      <th>Render Time</th>
                      <th>Idle Time</th>
                      <th>Sync</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(snap.sessions || []).map((s) => (
                      <tr key={s.session_id}>
                        <td>{formatDateDmy(s.work_date)}</td>
                        <td>{formatDateTimeDmy(s.login_at)}</td>
                        <td>{s.logout_at ? formatDateTimeDmy(s.logout_at) : <span className="pill pill-success">Active / Running</span>}</td>
                        <td>
                          <span className={`pill ${s.logout_reason ? 'pill-info' : 'pill-success'}`}>
                            {formatSessionReason(s.logout_reason)}
                          </span>
                        </td>
                        <td style={{ whiteSpace: 'nowrap' }}>{formatDurationHms(s.active_seconds)}</td>
                        <td style={{ whiteSpace: 'nowrap' }}>{formatDurationHms(s.render_seconds)}</td>
                        <td style={{ whiteSpace: 'nowrap' }}>{formatDurationHms(s.idle_seconds)}</td>
                        <td>
                          <span className={`pill ${s.sync_status === 'synced' ? 'pill-success' : 'pill-warning'}`}>
                            {s.sync_status || 'pending'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>

      {viewRecordModal && (() => {
        const modalProjs =
          Array.isArray(viewRecordModal.projects) && viewRecordModal.projects.length
            ? viewRecordModal.projects
            : String(viewRecordModal.project || '')
                .split(',')
                .map((x) => x.trim())
                .filter(Boolean);
        return (
          <div className="modal-backdrop" onClick={() => setViewRecordModal(null)}>
            <div className="modal-card" style={{ maxWidth: 620 }} onClick={(e) => e.stopPropagation()}>
              <div className="modal-head">
                <div className="row" style={{ gap: 8 }}>
                  <h3 className="card-title" style={{ margin: 0 }}>Project &amp; Task Details</h3>
                  <span className={`pill ${statusBadgeClass(viewRecordModal.status)}`}>
                    {viewRecordModal.status || '-'}
                  </span>
                  {viewRecordModal.delete_status === 'pending_delete' && (
                    <span className="pill pill-warning">Delete Pending</span>
                  )}
                </div>
                <button type="button" className="btn btn-ghost btn-xs" onClick={() => setViewRecordModal(null)}>
                  ✕
                </button>
              </div>

              <div className="two-col" style={{ gap: 12, marginBottom: 14 }}>
                <div
                  style={{
                    background: 'var(--card-alt)',
                    border: '1px solid var(--border)',
                    borderRadius: 10,
                    padding: '10px 12px',
                    fontSize: 12.5,
                  }}
                >
                  <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase' }}>
                    Work Date
                  </div>
                  <div style={{ marginTop: 3, fontWeight: 700 }}>{formatDateDmy(viewRecordModal.work_date)}</div>
                </div>
                <div
                  style={{
                    background: 'var(--card-alt)',
                    border: '1px solid var(--border)',
                    borderRadius: 10,
                    padding: '10px 12px',
                    fontSize: 12.5,
                  }}
                >
                  <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase' }}>
                    Last Updated
                  </div>
                  <div style={{ marginTop: 3, fontWeight: 600 }}>
                    {viewRecordModal.updated_at ? formatDateTimeDmy(viewRecordModal.updated_at) : '-'}
                  </div>
                </div>
                <div
                  style={{
                    background: 'var(--card-alt)',
                    border: '1px solid var(--border)',
                    borderRadius: 10,
                    padding: '10px 12px',
                    fontSize: 12.5,
                  }}
                >
                  <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase' }}>
                    Project Start Date &amp; Time
                  </div>
                  <div style={{ marginTop: 3, fontWeight: 600 }}>
                    {viewRecordModal.started_at ? formatDateTimeDmy(viewRecordModal.started_at) : '-'}
                  </div>
                </div>
                <div
                  style={{
                    background: 'var(--card-alt)',
                    border: '1px solid var(--border)',
                    borderRadius: 10,
                    padding: '10px 12px',
                    fontSize: 12.5,
                  }}
                >
                  <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase' }}>
                    Project End Date &amp; Time
                  </div>
                  <div style={{ marginTop: 3, fontWeight: 600 }}>
                    {viewRecordModal.completed_at ? formatDateTimeDmy(viewRecordModal.completed_at) : '-'}
                  </div>
                </div>
              </div>

              <div style={{ marginBottom: 14 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase', marginBottom: 6 }}>
                  Project(s) / Client
                </div>
                {modalProjs.length ? (
                  <div className="project-chips" style={{ marginTop: 0 }}>
                    {modalProjs.map((p) => (
                      <span key={p} className="project-chip">
                        {p}
                      </span>
                    ))}
                  </div>
                ) : (
                  <div style={{ fontSize: 13, color: 'var(--muted)' }}>-</div>
                )}
              </div>

              <div style={{ marginBottom: 12 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase', marginBottom: 4 }}>
                  Daily Task / Progress
                </div>
                <div
                  style={{
                    background: 'var(--card-alt)',
                    border: '1px solid var(--border)',
                    borderRadius: 10,
                    padding: '10px 12px',
                    fontSize: 13,
                    whiteSpace: 'pre-wrap',
                    minHeight: 46,
                  }}
                >
                  {viewRecordModal.task || '-'}
                </div>
              </div>

              <div style={{ marginBottom: 16 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase', marginBottom: 4 }}>
                  Remarks / Follow-up
                </div>
                <div
                  style={{
                    background: 'var(--card-alt)',
                    border: '1px solid var(--border)',
                    borderRadius: 10,
                    padding: '10px 12px',
                    fontSize: 13,
                    whiteSpace: 'pre-wrap',
                    minHeight: 40,
                  }}
                >
                  {viewRecordModal.remarks || '-'}
                </div>
              </div>

              <div className="between" style={{ justifyContent: 'flex-end', gap: 8 }}>
                {viewRecordModal.delete_status !== 'pending_delete' && (
                  <>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => {
                        const target = viewRecordModal;
                        setViewRecordModal(null);
                        applyRecordToForm(target);
                      }}
                    >
                      ✎ Edit Entry
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger"
                      onClick={() => {
                        const target = viewRecordModal;
                        setViewRecordModal(null);
                        setDeleteModalRecord(target);
                      }}
                    >
                      Delete
                    </button>
                  </>
                )}
                <button type="button" className="btn btn-ghost" onClick={() => setViewRecordModal(null)}>
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {deleteModalRecord && (
        <div className="modal-backdrop" onClick={() => setDeleteModalRecord(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h3 className="card-title" style={{ margin: 0 }}>Confirm Delete Request</h3>
              <button type="button" className="btn btn-ghost btn-xs" onClick={() => setDeleteModalRecord(null)}>
                ✕
              </button>
            </div>
            <p style={{ margin: '0 0 12px', fontSize: 13, color: 'var(--text-sec)' }}>
              Are you sure you want to request deletion of this entry? It will stay marked <strong>Delete Pending</strong> until Admin confirms it.
            </p>
            <div
              style={{
                background: 'var(--card-alt)',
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
                <strong>Project(s):</strong>{' '}
                {Array.isArray(deleteModalRecord.projects) && deleteModalRecord.projects.length
                  ? deleteModalRecord.projects.join(', ')
                  : deleteModalRecord.project || '-'}
              </div>
              <div>
                <strong>Start:</strong>{' '}
                {deleteModalRecord.started_at
                  ? formatDateTimeDmy(deleteModalRecord.started_at)
                  : formatDateDmy(deleteModalRecord.work_date)}
              </div>
              <div>
                <strong>Status:</strong> {deleteModalRecord.status || '-'}
              </div>
              {deleteModalRecord.task && (
                <div>
                  <strong>Task:</strong> {deleteModalRecord.task}
                </div>
              )}
            </div>
            <div className="between" style={{ justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn btn-ghost" onClick={() => setDeleteModalRecord(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={async () => {
                  try {
                    if (typeof api?.requestDeleteWorkRecord !== 'function') {
                      throw new Error('Please quit (from System Tray) and restart the Employee app to load the latest update.');
                    }
                    const target = deleteModalRecord;
                    if (!target?.record_id) {
                      throw new Error('Cannot delete an entry without a record ID.');
                    }
                    if (editingRecordId === target.record_id) {
                      clearWorkForm();
                    }
                    const res = await api.requestDeleteWorkRecord(target.record_id);
                    if (!res?.ok) {
                      throw new Error('Failed to queue delete request.');
                    }
                    setSnap(res.snapshot);
                    setDeleteModalRecord(null);
                    showToast('Delete request sent for Admin approval');
                  } catch (err) {
                    setDeleteModalRecord(null);
                    showToast(err?.message || 'Delete request failed');
                  }
                }}
              >
                Confirm Delete Request
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
