import React, { useEffect, useMemo, useState } from 'react';
import {
  COMPANY_EMAIL,
  COMPANY_PHONE,
  DESIGNATIONS,
  formatHms,
  nowTime12h,
  splitTime12h,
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
  const [enrollRole, setEnrollRole] = useState(DESIGNATIONS[0]);
  const [submittingEnroll, setSubmittingEnroll] = useState(false);

  // Workboard form
  const [editingRecordId, setEditingRecordId] = useState('');
  const [workDate, setWorkDate] = useState(todayIso());
  const [projectsList, setProjectsList] = useState([]);
  const [projectDraft, setProjectDraft] = useState('');
  const [officeIn, setOfficeIn] = useState('');
  const [officeInAmPm, setOfficeInAmPm] = useState('AM');
  const [desktopIn, setDesktopIn] = useState('');
  const [desktopInAmPm, setDesktopInAmPm] = useState('AM');
  const [systemOut, setSystemOut] = useState('');
  const [systemOutAmPm, setSystemOutAmPm] = useState('PM');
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
    api.getBootstrap().then((data) => {
      setSnap(data);
      if (data.settings?.server_url) setEnrollUrl(data.settings.server_url);
      if (data.profile?.name) setEnrollName(data.profile.name);
      if (data.profile?.role) setEnrollRole(data.profile.role);
    });

    const unsubState = api.onStateUpdate((data) => setSnap(data));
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
      return `${r.work_date || ''} ${r.project || ''} ${r.status || ''} ${r.task || ''}`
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
      if (!enrollUrl.startsWith('http://') && !enrollUrl.startsWith('https://')) {
        setErrorMsg('Enter a valid http:// or https:// server URL.');
        return;
      }
      if (!enrollName.trim()) {
        setErrorMsg('Please enter your full name.');
        return;
      }
      setSubmittingEnroll(true);
      try {
        const nextSnap = await api.submitEnrollment({
          server_url: enrollUrl,
          name: enrollName,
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
              <label>VPS Server URL (HTTPS)</label>
              <input value={enrollUrl} onChange={(e) => setEnrollUrl(e.target.value)} required />

              <label>Employee Full Name</label>
              <input
                value={enrollName}
                onChange={(e) => setEnrollName(e.target.value)}
                placeholder="e.g. Rahul Patel"
                required
              />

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
              <p className="card-subtitle">Employee: {profile?.name}</p>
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
            <div style={{ marginTop: 4, color: 'var(--muted)' }}>
              Server: {snap.settings?.server_url}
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

  const handleFillNow = (which) => {
    const { time, ampm } = nowTime12h();
    if (which === 'office_in') {
      setOfficeIn(time);
      setOfficeInAmPm(ampm);
    } else if (which === 'desktop_in') {
      setDesktopIn(time);
      setDesktopInAmPm(ampm);
    } else if (which === 'start_day') {
      const shiftStart = format24to12(snap?.policy?.shift_start_time || '09:30');
      setOfficeIn(shiftStart.time || time);
      setOfficeInAmPm(shiftStart.time ? shiftStart.ampm : ampm);

      const todaySessions = (snap?.sessions || []).filter((s) => s.work_date === workDate);
      const earliest = todaySessions[todaySessions.length - 1];
      const loginHhmm = earliest?.login_at ? String(earliest.login_at).slice(11, 16) : '';
      const desktop12 = loginHhmm ? format24to12(loginHhmm) : { time, ampm };
      setDesktopIn(desktop12.time || time);
      setDesktopInAmPm(desktop12.time ? desktop12.ampm : ampm);
      showToast('Filled Office In (Shift Start) & Desktop Start');
      return;
    } else {
      setSystemOut(time);
      setSystemOutAmPm(ampm);
    }
    showToast(`Filled with ${time} ${ampm}`);
  };

  const applyRecordToForm = (rec) => {
    if (!rec) return;
    setEditingRecordId(rec.record_id || '');
    setWorkDate(rec.work_date || todayIso());
    const parsedProjects = Array.isArray(rec.projects) && rec.projects.length
      ? rec.projects
      : String(rec.project || '')
          .split(',')
          .map((x) => x.trim())
          .filter(Boolean);
    setProjectsList(parsedProjects);
    setProjectDraft('');
    const oi = splitTime12h(rec.office_in);
    setOfficeIn(oi.time);
    setOfficeInAmPm(oi.ampm);
    const di = splitTime12h(rec.desktop_in);
    setDesktopIn(di.time);
    setDesktopInAmPm(di.ampm);
    const so = splitTime12h(rec.system_out);
    setSystemOut(so.time);
    setSystemOutAmPm(so.ampm);
    setStatus(rec.status || 'In Progress');
    setTask(rec.task || '');
    setRemarks(rec.remarks || '');
    showToast(`Editing entry (${rec.project || rec.work_date})`);
  };

  const handleLoadDate = async () => {
    const rec = await api.loadWorkRecord(workDate);
    if (!rec) {
      showToast(`No saved record found for ${workDate}`);
      return;
    }
    applyRecordToForm(rec);
  };

  const clearWorkForm = () => {
    setEditingRecordId('');
    setWorkDate(todayIso());
    setProjectsList([]);
    setProjectDraft('');
    setOfficeIn('');
    setDesktopIn('');
    setSystemOut('');
    setStatus('In Progress');
    setTask('');
    setRemarks('');
  };

  const handleSaveRecord = async (e) => {
    e.preventDefault();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(workDate.trim())) {
      showToast('Enter Work Date as YYYY-MM-DD');
      return;
    }
    const finalProjects = [...projectsList];
    const draft = projectDraft.trim();
    if (draft && !finalProjects.some((p) => p.toLowerCase() === draft.toLowerCase())) {
      finalProjects.push(draft);
    }

    const formatField = (val, ap) => (val.trim() ? `${val.trim()} ${ap}` : '');
    const activeHours = Number((snap.daily_active_seconds / 3600).toFixed(2));
    const res = await api.saveWorkRecord({
      record_id: editingRecordId || undefined,
      work_date: workDate.trim(),
      projects: finalProjects,
      project: finalProjects.join(', '),
      office_in: formatField(officeIn, officeInAmPm),
      desktop_in: formatField(desktopIn, desktopInAmPm),
      system_out: formatField(systemOut, systemOutAmPm),
      lunch_time: lunchWindowLabel,
      break_hours: 1,
      work_hours: workDate === todayIso() ? activeHours : null,
      status,
      task: task.trim(),
      remarks: remarks.trim(),
    });
    setSnap(res.snapshot);
    showToast(
      editingRecordId
        ? `Updated entry for ${workDate}`
        : `Saved project entry for ${workDate} and queued for sync`
    );
    clearWorkForm();
  };

  const lunchStartLbl = format24to12(policy?.lunch_start_time || '13:30').full || '1:30 PM';
  const lunchEndLbl = format24to12(policy?.lunch_end_time || '14:30').full || '2:30 PM';
  const lunchWindowLabel = `${lunchStartLbl} to ${lunchEndLbl}`;
  const shiftStartLbl = format24to12(policy?.shift_start_time || '09:30').full || '9:30 AM';
  const shiftEndLbl = format24to12(policy?.shift_cutoff_time || '19:00').full || '7:00 PM';

  const statePillClass =
    snap.tracker_state === 'Active'
      ? 'pill-success'
      : snap.tracker_state === 'Lunch Break'
      ? 'pill-info'
      : snap.tracker_state === 'Idle'
      ? 'pill-warning'
      : 'pill-info';

  const shiftTargetSec = 9 * 3600;
  const activePct = Math.min(100, (Number(snap.daily_active_seconds || 0) / shiftTargetSec) * 100);
  const idlePct = Math.min(100 - activePct, (Number(snap.daily_idle_seconds || 0) / shiftTargetSec) * 100);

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
            <div>{identity?.pc_id}</div>
            <div>IP: {identity?.primary_ip}</div>
            <div style={{ marginTop: 3, fontSize: 10, color: '#64748b', wordBreak: 'break-all' }}>
              {snap.settings?.server_url || ''}
            </div>
          </div>

          <div
            className="switch-row"
            onClick={async () => {
              const next = await api.toggleAutoStart(!snap.auto_start_enabled);
              setSnap(next);
              showToast(`Windows Startup ${next.auto_start_enabled ? 'enabled' : 'disabled'}`);
            }}
            role="button"
            tabIndex={0}
          >
            <span>Auto-Start on Boot</span>
            <div className={`toggle-track ${snap.auto_start_enabled ? 'on' : ''}`}>
              <div className="toggle-thumb" />
            </div>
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
                ? 'Log shift timings, add multiple projects, and sync entries automatically'
                : 'Audit workstation login, PC shutdown logout, and active vs. idle durations'}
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
            <span style={{ color: 'var(--muted)', fontSize: 12 }}>
              Queue: {snap.pending_queue} • Synced: {snap.last_sync_at || '-'}
            </span>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={async () => {
                setSnap(await api.triggerSyncNow());
                showToast('Synced with VPS');
              }}
            >
              Sync Now
            </button>
            <button
              type="button"
              className="btn btn-success"
              onClick={async () => {
                const filePath = await api.exportMyExcel();
                showToast('Excel exported');
                await api.openFilePath(filePath);
              }}
            >
              Export My Excel
            </button>
          </div>
        </header>

        <div className="content-scroll">
          <div className="kpi-grid">
            <div className="kpi-card" style={{ borderTopColor: snap.tracker_state === 'Active' ? 'var(--success)' : snap.tracker_state === 'Lunch Break' ? 'var(--primary)' : 'var(--warning)' }}>
              <div className="kpi-head">
                <div className="kpi-label">Workstation State</div>
                <span className={`pill ${statePillClass}`}>{snap.tracker_state}</span>
              </div>
              <div className="kpi-value">{snap.tracker_state}</div>
              <div className="kpi-sub">
                {snap.tracker_state === 'Lunch Break'
                  ? `Lunch Break (${lunchWindowLabel}) — Idle time paused`
                  : `Shift: ${shiftStartLbl} – ${shiftEndLbl} • Idle: ${policy?.idle_threshold_seconds}s`}
              </div>
            </div>
            <div className="kpi-card">
              <div className="kpi-head">
                <div className="kpi-label">Active Time Today</div>
                <span className="pill pill-info">{(snap.daily_active_seconds / 3600).toFixed(2)}h</span>
              </div>
              <div className="kpi-value">{formatHms(snap.daily_active_seconds)}</div>
              <div className="kpi-sub">Productive workstation activity</div>
            </div>
            <div className="kpi-card" style={{ borderTopColor: 'var(--warning)' }}>
              <div className="kpi-head">
                <div className="kpi-label">Idle Time Today</div>
                <span className="pill pill-warning">{(snap.daily_idle_seconds / 3600).toFixed(2)}h</span>
              </div>
              <div className="kpi-value">{formatHms(snap.daily_idle_seconds)}</div>
              <div className="kpi-sub">Inactivity beyond {policy?.idle_threshold_seconds}s</div>
            </div>
          </div>

          {/* Shift Progress Bar */}
          <div className="shift-progress-card">
            <div className="between">
              <div style={{ fontWeight: 700, fontSize: 12, color: 'var(--text-sec)' }}>
                9-Hour Shift Progress ({shiftStartLbl} – {shiftEndLbl} • Lunch {lunchWindowLabel})
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                Active {activePct.toFixed(1)}% • Idle {idlePct.toFixed(1)}%
              </div>
            </div>
            <div className="progress-track">
              <div className="progress-active" style={{ width: `${activePct}%` }} />
              <div className="progress-idle" style={{ width: `${idlePct}%` }} />
            </div>
          </div>

          {activeTab === 'workboard' && (
            <>
              <form className="two-col" onSubmit={handleSaveRecord}>
                <div className="card">
                  <div className="card-header between">
                    <div>
                      <h3 className="card-title">Shift & Timing</h3>
                      <p className="card-subtitle">Use Calendar or Watch icons to pick date & times</p>
                    </div>
                    <div className="row">
                      {editingRecordId && <span className="pill pill-info">Editing Saved Entry</span>}
                      <button
                        type="button"
                        className="btn btn-secondary btn-xs"
                        onClick={() => handleFillNow('start_day')}
                      >
                        Fill Morning Start
                      </button>
                    </div>
                  </div>
                  <div className="form-grid">
                    <label>Work Date</label>
                    <div className="row">
                      <DatePickerInput value={workDate} onChange={setWorkDate} width={175} />
                      <button type="button" className="btn btn-secondary" onClick={handleLoadDate}>
                        Load Date
                      </button>
                    </div>

                    <label>Office In</label>
                    <div className="row">
                      <TimePickerInput
                        value={officeIn}
                        onChange={setOfficeIn}
                        ampm={officeInAmPm}
                        onAmPmChange={setOfficeInAmPm}
                        placeholder="09:30"
                      />
                      <button type="button" className="btn btn-ghost" onClick={() => handleFillNow('office_in')}>
                        Now
                      </button>
                    </div>

                    <label>Desktop Start</label>
                    <div className="row">
                      <TimePickerInput
                        value={desktopIn}
                        onChange={setDesktopIn}
                        ampm={desktopInAmPm}
                        onAmPmChange={setDesktopInAmPm}
                        placeholder="09:35"
                      />
                      <button type="button" className="btn btn-ghost" onClick={() => handleFillNow('desktop_in')}>
                        Now
                      </button>
                    </div>

                    <label>System Exit</label>
                    <div className="row">
                      <TimePickerInput
                        value={systemOut}
                        onChange={setSystemOut}
                        ampm={systemOutAmPm}
                        onAmPmChange={setSystemOutAmPm}
                        placeholder="06:30"
                      />
                      <button type="button" className="btn btn-ghost" onClick={() => handleFillNow('system_out')}>
                        Now
                      </button>
                    </div>

                    <label>Lunch Time</label>
                    <div className="lunch-badge">{lunchWindowLabel} (Idle Paused)</div>
                  </div>
                </div>

                <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
                  <div className="card-header" style={{ marginBottom: 2 }}>
                    <h3 className="card-title">Task Progress & Remarks</h3>
                    <p className="card-subtitle">Add one or more projects and update your task progress</p>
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

                  <div>
                    <label style={{ display: 'block', marginBottom: 5 }}>Status</label>
                    <div className="status-pills-row">
                      {STATUS_OPTIONS.map((opt) => (
                        <button
                          key={opt}
                          type="button"
                          className={`status-choice ${status === opt ? 'active' : ''}`}
                          onClick={() => setStatus(opt)}
                        >
                          {opt}
                        </button>
                      ))}
                    </div>
                  </div>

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
                      rows={2}
                      value={remarks}
                      onChange={(e) => setRemarks(e.target.value)}
                      placeholder="Any blockers or notes for tomorrow..."
                    />
                  </div>

                  <div className="between" style={{ marginTop: 'auto', paddingTop: 4 }}>
                    <button type="button" className="btn btn-ghost" onClick={clearWorkForm}>
                      {editingRecordId ? 'New Entry / Cancel Edit' : 'Clear Form'}
                    </button>
                    <button type="submit" className="btn btn-primary">
                      {editingRecordId ? 'Update Entry' : 'Save Daily Entry'}
                    </button>
                  </div>
                </div>
              </form>

              <div className="card">
                <div className="between" style={{ marginBottom: 12, flexWrap: 'wrap' }}>
                  <div>
                    <h3 className="card-title">Saved Daily Entries ({filteredRecords.length})</h3>
                    <p className="card-subtitle">
                      Save multiple project entries per date, or click Edit to update any row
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
                        <th>Office In</th>
                        <th>Desktop Start</th>
                        <th>System Exit</th>
                        <th>Lunch Time</th>
                        <th>Work Hrs</th>
                        <th>Status</th>
                        <th>Updated By</th>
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
                            onDoubleClick={() => applyRecordToForm(r)}
                          >
                            <td>{r.work_date}</td>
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
                            <td>{r.office_in || '-'}</td>
                            <td>{r.desktop_in || '-'}</td>
                            <td>{r.system_out || '-'}</td>
                            <td>{r.lunch_time || '1:30 PM to 2:30 PM'}</td>
                            <td>{r.work_hours ?? '-'}</td>
                            <td>
                              <span className={`pill ${statusBadgeClass(r.status)}`}>{r.status || '-'}</span>
                            </td>
                            <td>{r.updated_by || 'employee'}</td>
                            <td>
                              <button
                                type="button"
                                className="btn btn-ghost btn-xs"
                                onClick={() => applyRecordToForm(r)}
                              >
                                Edit
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                      {!filteredRecords.length && (
                        <tr>
                          <td colSpan={10} style={{ textAlign: 'center', color: 'var(--muted)', padding: 22 }}>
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
                      <th>Active (min)</th>
                      <th>Idle (min)</th>
                      <th>Sync</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(snap.sessions || []).map((s) => (
                      <tr key={s.session_id}>
                        <td>{s.work_date}</td>
                        <td>{s.login_at}</td>
                        <td>{s.logout_at || <span className="pill pill-success">Active / Running</span>}</td>
                        <td>
                          <span className={`pill ${s.logout_reason ? 'pill-info' : 'pill-success'}`}>
                            {formatSessionReason(s.logout_reason)}
                          </span>
                        </td>
                        <td>{(Number(s.active_seconds || 0) / 60).toFixed(1)}</td>
                        <td>{(Number(s.idle_seconds || 0) / 60).toFixed(1)}</td>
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

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
