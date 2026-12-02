import React, { useEffect, useMemo, useState } from 'react';
import {
  COMPANY_EMAIL,
  COMPANY_PHONE,
  DESIGNATIONS,
  formatHms,
  nowTime12h,
  sanitizeUsername,
  splitTime12h,
  todayIso,
} from './constants';
import logoImg from '../assets/tripoly_logo_72_v2.png';

const api = window.tripolyEmployee;

function SplitBrandPanel({ subtitle, bullets, children }) {
  return (
    <div className="split-shell">
      <aside className="brand-panel">
        <div>
          <img src={logoImg} alt="TRIPOLY" className="brand-logo" />
          <h1 className="brand-title">TRIPOLY STUDIO</h1>
          <div className="brand-sub">{subtitle}</div>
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
  const [workDate, setWorkDate] = useState(todayIso());
  const [project, setProject] = useState('');
  const [officeIn, setOfficeIn] = useState('');
  const [officeInAmPm, setOfficeInAmPm] = useState('AM');
  const [desktopIn, setDesktopIn] = useState('');
  const [desktopInAmPm, setDesktopInAmPm] = useState('AM');
  const [systemOut, setSystemOut] = useState('');
  const [systemOutAmPm, setSystemOutAmPm] = useState('PM');
  const [status, setStatus] = useState('In Progress');
  const [quality, setQuality] = useState('');
  const [productivity, setProductivity] = useState('');
  const [task, setTask] = useState('');
  const [remarks, setRemarks] = useState('');
  const [workSearch, setWorkSearch] = useState('');

  // Screenshot preview
  const [selectedShotId, setSelectedShotId] = useState('');
  const [previewDataUrl, setPreviewDataUrl] = useState('');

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
    const unsubNav = api.onNavigateTab((tab) => setActiveTab(tab));
    return () => {
      unsubState();
      unsubNav();
    };
  }, []);

  useEffect(() => {
    api.setActiveProject(project);
  }, [project]);

  const filteredRecords = useMemo(() => {
    const list = snap?.work_records || [];
    const q = workSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter((r) =>
      `${r.work_date || ''} ${r.project || ''} ${r.status || ''} ${r.task || ''}`
        .toLowerCase()
        .includes(q)
    );
  }, [snap?.work_records, workSearch]);

  const selectedShot = useMemo(
    () => (snap?.screenshots || []).find((s) => s.screenshot_id === selectedShotId) || null,
    [snap?.screenshots, selectedShotId]
  );

  useEffect(() => {
    if (!selectedShot?.local_path) {
      setPreviewDataUrl('');
      return;
    }
    api.getScreenshotPreview(selectedShot.local_path).then((url) => setPreviewDataUrl(url || ''));
  }, [selectedShot?.local_path]);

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
            <div className="form-grid">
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
              <strong>Transparent Monitoring & Privacy Notice:</strong> Runs visibly in your System Tray during
              active work sessions. Records login time, PC shutdown/logout time, active vs. idle durations,
              daily entries, and scheduled screenshots according to Admin policy.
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
    const statusTone =
      approvalStatus === 'pending' ? 'pill-warning' : 'pill-danger';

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
            <span className={`pill ${statusTone}`}>{approvalStatus.toUpperCase()}</span>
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
  const handleFillNow = (which) => {
    const { time, ampm } = nowTime12h();
    if (which === 'office_in') {
      setOfficeIn(time);
      setOfficeInAmPm(ampm);
    } else if (which === 'desktop_in') {
      setDesktopIn(time);
      setDesktopInAmPm(ampm);
    } else {
      setSystemOut(time);
      setSystemOutAmPm(ampm);
    }
    showToast(`Filled with ${time} ${ampm}`);
  };

  const applyRecordToForm = (rec) => {
    if (!rec) return;
    setWorkDate(rec.work_date || todayIso());
    setProject(rec.project || '');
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
    setQuality(rec.quality || '');
    setProductivity(rec.productivity || '');
    setTask(rec.task || '');
    setRemarks(rec.remarks || '');
  };

  const handleLoadDate = async () => {
    const rec = await api.loadWorkRecord(workDate);
    if (!rec) {
      showToast(`No saved record found for ${workDate}`);
      return;
    }
    applyRecordToForm(rec);
    showToast(`Loaded entry for ${workDate}`);
  };

  const handleSaveRecord = async (e) => {
    e.preventDefault();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(workDate.trim())) {
      showToast('Enter Work Date as YYYY-MM-DD');
      return;
    }
    const formatField = (val, ap) => (val.trim() ? `${val.trim()} ${ap}` : '');
    const activeHours = Number((snap.daily_active_seconds / 3600).toFixed(2));
    const res = await api.saveWorkRecord({
      work_date: workDate.trim(),
      project: project.trim(),
      office_in: formatField(officeIn, officeInAmPm),
      desktop_in: formatField(desktopIn, desktopInAmPm),
      system_out: formatField(systemOut, systemOutAmPm),
      break_hours: 0.5,
      work_hours: workDate === todayIso() ? activeHours : null,
      status,
      quality: quality.trim(),
      productivity: productivity.trim(),
      task: task.trim(),
      remarks: remarks.trim(),
    });
    setSnap(res.snapshot);
    showToast(`Saved entry for ${workDate} and queued for sync`);
  };

  const clearWorkForm = () => {
    setWorkDate(todayIso());
    setProject('');
    setOfficeIn('');
    setDesktopIn('');
    setSystemOut('');
    setStatus('In Progress');
    setQuality('');
    setProductivity('');
    setTask('');
    setRemarks('');
  };

  const statePillClass =
    snap.tracker_state === 'Active'
      ? 'pill-success'
      : snap.tracker_state === 'Idle'
      ? 'pill-warning'
      : 'pill-info';

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-brand">
          <img src={logoImg} alt="TRIPOLY" />
          <div>
            <div style={{ fontWeight: 700, fontSize: 14 }}>TRIPOLY STUDIO</div>
            <div style={{ fontSize: 11, color: '#60a5fa' }}>{profile.name}</div>
          </div>
        </div>

        <nav className="sidebar-nav">
          <button
            type="button"
            className={`nav-item ${activeTab === 'workboard' ? 'active' : ''}`}
            onClick={() => setActiveTab('workboard')}
          >
            <span>Daily Workboard</span>
          </button>
          <button
            type="button"
            className={`nav-item ${activeTab === 'screenshots' ? 'active' : ''}`}
            onClick={() => setActiveTab('screenshots')}
          >
            <span>Screenshots</span>
            <span style={{ fontSize: 11, opacity: 0.8 }}>{snap.screenshots?.length || 0}</span>
          </button>
          <button
            type="button"
            className={`nav-item ${activeTab === 'sessions' ? 'active' : ''}`}
            onClick={() => setActiveTab('sessions')}
          >
            <span>Sessions & Shutdowns</span>
          </button>
        </nav>

        <div className="sidebar-footer">
          <div style={{ fontSize: 11, color: 'var(--nav-sub)' }}>
            PC: {identity?.pc_id} • {identity?.primary_ip}
          </div>
          <button
            type="button"
            className="btn btn-secondary"
            style={{ width: '100%', justifyContent: 'center' }}
            onClick={async () => {
              const next = await api.toggleAutoStart(!snap.auto_start_enabled);
              setSnap(next);
              showToast(`Windows Startup ${next.auto_start_enabled ? 'enabled' : 'disabled'}`);
            }}
          >
            Startup: {snap.auto_start_enabled ? 'ON' : 'OFF'}
          </button>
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
          <div className="row">
            <span className={`pill ${statePillClass}`}>{snap.tracker_state}</span>
            <span className={`pill ${snap.online ? 'pill-success' : 'pill-warning'}`}>
              {snap.online ? 'Online' : 'Offline — Queued'}
            </span>
            <span style={{ color: 'var(--muted)', fontSize: 12 }}>
              Queue: {snap.pending_queue} &nbsp;•&nbsp; Last Sync: {snap.last_sync_at || '-'}
            </span>
          </div>
          <div className="row">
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
            <div className="kpi-card" style={{ borderTopColor: snap.tracker_state === 'Active' ? 'var(--success)' : 'var(--warning)' }}>
              <div className="kpi-label">Workstation State</div>
              <div className="kpi-value">{snap.tracker_state}</div>
              <div className="kpi-sub">
                Idle threshold: {policy?.idle_threshold_seconds}s • Cutoff {policy?.shift_cutoff_time}
              </div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">Active Time Today</div>
              <div className="kpi-value">{formatHms(snap.daily_active_seconds)}</div>
              <div className="kpi-sub">{(snap.daily_active_seconds / 3600).toFixed(2)} hrs recorded</div>
            </div>
            <div className="kpi-card" style={{ borderTopColor: 'var(--warning)' }}>
              <div className="kpi-label">Idle Time Today</div>
              <div className="kpi-value">{formatHms(snap.daily_idle_seconds)}</div>
              <div className="kpi-sub">{(snap.daily_idle_seconds / 3600).toFixed(2)} hrs idle</div>
            </div>
            <div className="kpi-card" style={{ borderTopColor: 'var(--success)' }}>
              <div className="kpi-label">Screenshot Policy</div>
              <div className="kpi-value">
                {Number(policy?.screenshot_interval_minutes || 0) > 0
                  ? `Every ${policy.screenshot_interval_minutes}m`
                  : 'Disabled'}
              </div>
              <div className="kpi-sub">Last: {snap.last_capture_label || '-'}</div>
            </div>
          </div>

          {activeTab === 'workboard' && (
            <>
              <form className="two-col" onSubmit={handleSaveRecord}>
                <div className="card">
                  <div className="card-header">
                    <h3 className="card-title">Shift & Project Entry</h3>
                  </div>
                  <div className="form-grid">
                    <label>Work Date</label>
                    <div className="row">
                      <input value={workDate} onChange={(e) => setWorkDate(e.target.value)} />
                      <button type="button" className="btn btn-secondary" onClick={handleLoadDate}>
                        Load Date
                      </button>
                    </div>

                    <label>Project / Client</label>
                    <input value={project} onChange={(e) => setProject(e.target.value)} placeholder="Project name" />

                    <label>Office In</label>
                    <div className="row">
                      <input value={officeIn} onChange={(e) => setOfficeIn(e.target.value)} placeholder="09:30" />
                      <select style={{ width: 80 }} value={officeInAmPm} onChange={(e) => setOfficeInAmPm(e.target.value)}>
                        <option>AM</option>
                        <option>PM</option>
                      </select>
                      <button type="button" className="btn btn-ghost" onClick={() => handleFillNow('office_in')}>
                        Now
                      </button>
                    </div>

                    <label>Desktop Start</label>
                    <div className="row">
                      <input value={desktopIn} onChange={(e) => setDesktopIn(e.target.value)} placeholder="09:35" />
                      <select style={{ width: 80 }} value={desktopInAmPm} onChange={(e) => setDesktopInAmPm(e.target.value)}>
                        <option>AM</option>
                        <option>PM</option>
                      </select>
                      <button type="button" className="btn btn-ghost" onClick={() => handleFillNow('desktop_in')}>
                        Now
                      </button>
                    </div>

                    <label>System Exit</label>
                    <div className="row">
                      <input value={systemOut} onChange={(e) => setSystemOut(e.target.value)} placeholder="06:30" />
                      <select style={{ width: 80 }} value={systemOutAmPm} onChange={(e) => setSystemOutAmPm(e.target.value)}>
                        <option>AM</option>
                        <option>PM</option>
                      </select>
                      <button type="button" className="btn btn-ghost" onClick={() => handleFillNow('system_out')}>
                        Now
                      </button>
                    </div>

                    <label>Lunch (Included)</label>
                    <input value="0.5" readOnly style={{ width: 90 }} />
                  </div>
                </div>

                <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div className="card-header" style={{ marginBottom: 4 }}>
                    <h3 className="card-title">Task Progress & Remarks</h3>
                  </div>

                  <div className="row">
                    <label style={{ width: 50 }}>Status</label>
                    <select value={status} onChange={(e) => setStatus(e.target.value)} style={{ flex: 1 }}>
                      {['Not Started', 'In Progress', 'Completed', 'On Hold', 'Blocked'].map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                    <label>Quality</label>
                    <input style={{ width: 65 }} value={quality} onChange={(e) => setQuality(e.target.value)} placeholder="1-5" />
                    <label>Prod</label>
                    <input style={{ width: 65 }} value={productivity} onChange={(e) => setProductivity(e.target.value)} placeholder="1-5" />
                  </div>

                  <label>Daily Task / Progress</label>
                  <textarea rows={3} value={task} onChange={(e) => setTask(e.target.value)} />

                  <label>Remarks / Follow-up</label>
                  <textarea rows={2} value={remarks} onChange={(e) => setRemarks(e.target.value)} />

                  <div className="between" style={{ marginTop: 'auto' }}>
                    <button type="button" className="btn btn-ghost" onClick={clearWorkForm}>
                      Clear
                    </button>
                    <div className="row">
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={async () => {
                          const res = await api.uploadManualScreenshots({ work_date: workDate, project });
                          setSnap(res.snapshot);
                          if (res.count > 0) showToast(`Saved ${res.count} screenshot(s)`);
                        }}
                      >
                        Upload Screenshot
                      </button>
                      <button type="submit" className="btn btn-primary">
                        Save Daily Entry
                      </button>
                    </div>
                  </div>
                </div>
              </form>

              <div className="card">
                <div className="between" style={{ marginBottom: 10 }}>
                  <div>
                    <h3 className="card-title">Saved Daily Entries</h3>
                    <p className="card-subtitle">Double-click any row to load it into the editor above</p>
                  </div>
                  <input
                    style={{ width: 260 }}
                    placeholder="Filter entries..."
                    value={workSearch}
                    onChange={(e) => setWorkSearch(e.target.value)}
                  />
                </div>
                <div className="table-wrap" style={{ maxHeight: 240 }}>
                  <table>
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Project / Client</th>
                        <th>Office In</th>
                        <th>Desktop Start</th>
                        <th>System Exit</th>
                        <th>Work Hrs</th>
                        <th>Status</th>
                        <th>Updated By</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredRecords.map((r) => (
                        <tr key={r.record_id || r.work_date} onDoubleClick={() => applyRecordToForm(r)}>
                          <td>{r.work_date}</td>
                          <td>{r.project || '-'}</td>
                          <td>{r.office_in || '-'}</td>
                          <td>{r.desktop_in || '-'}</td>
                          <td>{r.system_out || '-'}</td>
                          <td>{r.work_hours ?? '-'}</td>
                          <td>{r.status || '-'}</td>
                          <td>{r.updated_by || 'employee'}</td>
                        </tr>
                      ))}
                      {!filteredRecords.length && (
                        <tr>
                          <td colSpan={8} style={{ textAlign: 'center', color: 'var(--muted)' }}>
                            No saved entries yet.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {activeTab === 'screenshots' && (
            <>
              <div className="between">
                <span style={{ color: 'var(--muted)' }}>
                  Folder: screenshot/{sanitizeUsername(profile.name)}/
                </span>
                <div className="row">
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => selectedShot?.local_path && api.openFilePath(selectedShot.local_path)}
                  >
                    Open Full Image
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={async () => {
                      const res = await api.uploadManualScreenshots({ work_date: workDate, project });
                      setSnap(res.snapshot);
                      if (res.count > 0) showToast(`Saved ${res.count} screenshot(s)`);
                    }}
                  >
                    Upload Screenshot
                  </button>
                </div>
              </div>
              <div className="two-col" style={{ gridTemplateColumns: '3fr 2fr' }}>
                <div className="card">
                  <div className="card-header">
                    <h3 className="card-title">Captured & Uploaded Screenshots</h3>
                  </div>
                  <div className="table-wrap" style={{ maxHeight: 420 }}>
                    <table>
                      <thead>
                        <tr>
                          <th>Captured At</th>
                          <th>Source</th>
                          <th>Project</th>
                          <th>Sync Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(snap.screenshots || []).map((sh) => (
                          <tr
                            key={sh.screenshot_id}
                            className={selectedShotId === sh.screenshot_id ? 'selected' : ''}
                            onClick={() => setSelectedShotId(sh.screenshot_id)}
                          >
                            <td>{sh.captured_at}</td>
                            <td>{sh.source}</td>
                            <td>{sh.project || '-'}</td>
                            <td>{sh.uploaded ? 'Synced' : 'Queued'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
                <div className="card">
                  <div className="card-header">
                    <h3 className="card-title">Preview</h3>
                  </div>
                  {previewDataUrl ? (
                    <div>
                      <img
                        src={previewDataUrl}
                        alt="Preview"
                        style={{ width: '100%', borderRadius: 6, border: '1px solid var(--border)' }}
                      />
                      <div style={{ marginTop: 8, fontSize: 11, color: 'var(--muted)' }}>
                        {selectedShot?.rel_path}
                      </div>
                    </div>
                  ) : (
                    <div style={{ padding: 36, textAlign: 'center', color: 'var(--muted)' }}>
                      Select a screenshot on the left to inspect
                    </div>
                  )}
                </div>
              </div>
            </>
          )}

          {activeTab === 'sessions' && (
            <div className="card">
              <div className="between" style={{ marginBottom: 10 }}>
                <div>
                  <h3 className="card-title">Session, Login & Shutdown History</h3>
                  <p className="card-subtitle">
                    Closing the window minimizes to System Tray. PC shutdown/restart logs Logout Time automatically.
                  </p>
                </div>
              </div>
              <div className="table-wrap" style={{ maxHeight: 460 }}>
                <table>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Login At</th>
                      <th>Logout / Shutdown At</th>
                      <th>Logout Reason</th>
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
                        <td>{s.logout_at || 'Active'}</td>
                        <td>{s.logout_reason || '-'}</td>
                        <td>{(Number(s.active_seconds || 0) / 60).toFixed(1)}</td>
                        <td>{(Number(s.idle_seconds || 0) / 60).toFixed(1)}</td>
                        <td>{s.sync_status || 'pending'}</td>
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
