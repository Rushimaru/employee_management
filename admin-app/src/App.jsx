import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ADDITIONAL_ADMIN_EMAIL,
  ADMIN_EMAIL,
  ADMIN_PHONE,
  COMPANY_EMAIL,
  COMPANY_PHONE,
  DESIGNATIONS,
  REPORT_EMAILS,
  todayIso,
  yesterdayIso,
} from './constants';
import logoImg from '../assets/tripoly_logo_72_v2.png';

const api = window.tripolyAdmin;

function SplitAuthLayout({ subtitle, children }) {
  return (
    <div className="split-shell">
      <aside className="brand-panel">
        <div>
          <img src={logoImg} alt="TRIPOLY" className="brand-logo" />
          <h1 className="brand-title">TRIPOLY STUDIO</h1>
          <div className="brand-sub">{subtitle}</div>
          <div className="brand-divider" />
          <ul className="brand-bullets">
            <li>✓ Approve & revoke workstation PC IDs</li>
            <li>✓ Live global & per-employee tracking policy</li>
            <li>✓ View & edit employee work records</li>
            <li>✓ Screenshot gallery & Excel exports</li>
          </ul>
        </div>
        <div className="brand-footer">
          <div>Admin: {ADMIN_EMAIL}</div>
          <div>Phone: {COMPANY_PHONE}</div>
        </div>
      </aside>
      <main className="split-main">{children}</main>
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
  const [toast, setToast] = useState('');

  const [activePage, setActivePage] = useState('approvals');
  const [employees, setEmployees] = useState([]);
  const [records, setRecords] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [screenshots, setScreenshots] = useState([]);
  const [policy, setPolicy] = useState({
    idle_threshold_seconds: 60,
    screenshot_interval_minutes: 10,
    pause_screenshots_when_idle: true,
    shift_cutoff_time: '19:00',
  });

  // Page 1: Approvals
  const [reqSearch, setReqSearch] = useState('');
  const [reqFilter, setReqFilter] = useState('all');
  const [selectedReqId, setSelectedReqId] = useState('');

  // Page 2: Employees & Work Data
  const [empSearch, setEmpSearch] = useState('');
  const [selectedEmpId, setSelectedEmpId] = useState('');
  const [editEmpModal, setEditEmpModal] = useState(null);
  const [workModal, setWorkModal] = useState(null);

  // Page 4: Sessions
  const [sessDate, setSessDate] = useState(todayIso());

  // Page 5: Screenshots
  const [shotDate, setShotDate] = useState(todayIso());
  const [selectedShotId, setSelectedShotId] = useState('');
  const [shotPreviewUrl, setShotPreviewUrl] = useState('');

  // Page 6: Reports & Excel
  const [excelDir, setExcelDir] = useState('');
  const [repDate, setRepDate] = useState(todayIso());
  const [repEmpName, setRepEmpName] = useState('All Employees');
  const [repText, setRepText] = useState('');

  // Password modal
  const [pwModalOpen, setPwModalOpen] = useState(false);
  const [newAdminPw, setNewAdminPw] = useState('');

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3200);
  };

  const refreshAll = useCallback(async () => {
    try {
      const data = await api.fetchDashboardData();
      setEmployees(data.employees || []);
      setRecords(data.records || []);
      setSessions(data.sessions || []);
      setScreenshots(data.screenshots || []);
      if (data.policy) setPolicy(data.policy);
    } catch (err) {
      if (String(err.message || '').includes('Invalid or expired') || String(err.message || '').includes('401')) {
        await api.logout();
        setLoggedIn(false);
      } else {
        showToast(err.message || 'Failed to load dashboard data');
      }
    }
  }, []);

  useEffect(() => {
    (async () => {
      const settings = await api.getSettings();
      if (settings.server_url) setServerUrl(settings.server_url);
      if (settings.excel_output_dir) setExcelDir(settings.excel_output_dir);

      if (settings.admin_token) {
        try {
          const data = await api.fetchDashboardData();
          setEmployees(data.employees || []);
          setRecords(data.records || []);
          setSessions(data.sessions || []);
          setScreenshots(data.screenshots || []);
          if (data.policy) setPolicy(data.policy);
          setLoggedIn(true);
          setAuthReady(true);
          return;
        } catch {
          await api.logout();
        }
      }

      try {
        const h = await api.checkHealth(settings.server_url);
        setAdminConfigured(Boolean(h.admin_configured));
      } catch {
        setAdminConfigured(true);
      }
      setAuthReady(true);
    })();
  }, []);

  useEffect(() => {
    if (!selectedShotId) {
      setShotPreviewUrl('');
      return;
    }
    api
      .fetchScreenshotDataUrl(selectedShotId)
      .then((url) => setShotPreviewUrl(url))
      .catch(() => setShotPreviewUrl(''));
  }, [selectedShotId]);

  const kpis = useMemo(() => {
    const today = todayIso();
    const pendingCnt = employees.filter((e) => e.approval_status === 'pending').length;
    const approvedCnt = employees.filter((e) => e.approval_status === 'approved').length;
    const todaySess = sessions.filter((s) => s.work_date === today);
    const actH = todaySess.reduce((acc, s) => acc + Number(s.active_seconds || 0), 0) / 3600;
    const idleH = todaySess.reduce((acc, s) => acc + Number(s.idle_seconds || 0), 0) / 3600;
    const todayShots = screenshots.filter((sh) => sh.work_date === today).length;
    return { pendingCnt, approvedCnt, todaySessCount: todaySess.length, actH, idleH, todayShots };
  }, [employees, sessions, screenshots]);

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
        if (!q) return true;
        return `${e.name || ''} ${e.pc_id || ''} ${e.hostname || ''} ${e.last_ip || ''}`
          .toLowerCase()
          .includes(q);
      });
  }, [employees, reqSearch, reqFilter]);

  const filteredEmployees = useMemo(() => {
    const q = empSearch.trim().toLowerCase();
    if (!q) return employees;
    return employees.filter((e) =>
      `${e.name || ''} ${e.role || ''} ${e.pc_id || ''}`.toLowerCase().includes(q)
    );
  }, [employees, empSearch]);

  if (!authReady) {
    return <div style={{ padding: 30 }}>Connecting to TRIPOLY Server...</div>;
  }

  // ---- Login / First-time Setup ----
  if (!loggedIn) {
    const handleCheckServer = async () => {
      setAuthError('');
      try {
        const h = await api.checkHealth(serverUrl);
        setAdminConfigured(Boolean(h.admin_configured));
        showToast(h.admin_configured ? 'Server connected — enter Admin password' : 'Server connected — create Admin password');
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
        setLoggedIn(true);
        await refreshAll();
      } catch (err) {
        setAuthError(err.message || 'Authentication failed');
      }
    };

    return (
      <SplitAuthLayout subtitle="ADMIN CONSOLE">
        <div className="card" style={{ width: '100%', maxWidth: 520 }}>
          <div className="card-header">
            <h2 className="card-title">{adminConfigured ? 'Admin Sign In' : 'First-Time Admin Setup'}</h2>
            <p className="card-subtitle">
              {adminConfigured
                ? 'Connect to your VPS API to manage employees, policies, and reports.'
                : 'Create your Admin console password (minimum 8 characters).'}
            </p>
          </div>

          <form onSubmit={handleAuthSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="form-grid" style={{ gridTemplateColumns: '140px 1fr' }}>
              <label>VPS Server URL</label>
              <div className="row">
                <input value={serverUrl} onChange={(e) => setServerUrl(e.target.value)} required />
                <button type="button" className="btn btn-secondary" onClick={handleCheckServer}>
                  Check
                </button>
              </div>

              <label>{adminConfigured ? 'Admin Password' : 'New Password'}</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />

              {!adminConfigured && (
                <>
                  <label>Confirm Password</label>
                  <input
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    required
                  />
                </>
              )}
            </div>

            {authError && <div className="pill pill-danger">{authError}</div>}

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="submit" className="btn btn-primary">
                {adminConfigured ? 'Sign In →' : 'Create Admin Password →'}
              </button>
            </div>
          </form>
        </div>
        {toast && <div className="toast">{toast}</div>}
      </SplitAuthLayout>
    );
  }

  // ---- Handlers ----
  const handleApprove = async (empId) => {
    if (!empId) return showToast('Select a device request first');
    try {
      await api.approveEmployee(empId);
      await refreshAll();
      showToast('Employee PC approved');
    } catch (err) {
      showToast(err.message);
    }
  };

  const handleReject = async (empId, mode) => {
    if (!empId) return showToast('Select a device request first');
    try {
      await api.rejectEmployee(empId, mode);
      await refreshAll();
      showToast(`Access marked as ${mode}`);
    } catch (err) {
      showToast(err.message);
    }
  };

  const openEditEmployeeModal = (emp) => {
    const ov = emp.policy_override || {};
    setEditEmpModal({
      employee_id: emp.employee_id,
      name: emp.name || '',
      role: emp.role || DESIGNATIONS[0],
      pc_id: emp.pc_id || '',
      useOverride: Boolean(emp.policy_override),
      idle_threshold_seconds: String(ov.idle_threshold_seconds ?? 60),
      screenshot_interval_minutes: String(ov.screenshot_interval_minutes ?? 10),
    });
  };

  const openWorkModal = (empId, initialRec = null) => {
    const emp = employees.find((e) => e.employee_id === empId);
    if (!emp) return showToast('Select an employee first');
    const r = initialRec || {};
    setWorkModal({
      employee_id: emp.employee_id,
      employee_name: emp.name,
      work_date: r.work_date || todayIso(),
      project: r.project || '',
      office_in: r.office_in || '',
      desktop_in: r.desktop_in || '',
      system_out: r.system_out || '',
      work_hours: r.work_hours ?? '',
      status: r.status || 'Completed',
      quality: r.quality || '',
      productivity: r.productivity || '',
      task: r.task || '',
      remarks: r.remarks || '',
    });
  };

  const loadSessionsByDate = async (dateVal) => {
    setSessDate(dateVal);
    try {
      const list = await api.listSessions({ workDate: dateVal.trim() });
      setSessions(list);
    } catch (err) {
      showToast(err.message);
    }
  };

  const loadScreenshotsByDate = async (dateVal) => {
    setShotDate(dateVal);
    try {
      const list = await api.listScreenshots({ workDate: dateVal.trim() });
      setScreenshots(list);
    } catch (err) {
      showToast(err.message);
    }
  };

  const generateTextReport = async () => {
    const emp = employees.find((e) => e.name === repEmpName) || null;
    const empId = emp?.employee_id || '';
    const [sessList, shotList] = await Promise.all([
      api.listSessions({ workDate: repDate, employeeId: empId }),
      api.listScreenshots({ workDate: repDate, employeeId: empId }),
    ]);
    const recList = records.filter(
      (r) => r.work_date === repDate && (!empId || r.employee_id === empId)
    );

    const lines = [
      'TRIPOLY STUDIO — DAILY ATTENDANCE, IDLE & WORK REPORT',
      `Date: ${repDate} | Scope: ${repEmpName}`,
      '='.repeat(74),
    ];
    const targetEmps = emp ? [emp] : [...employees].sort((a, b) => String(a.name).localeCompare(String(b.name)));
    for (const e of targetEmps) {
      const eSess = sessList.filter((s) => s.employee_id === e.employee_id);
      const eRec = recList.find((r) => r.employee_id === e.employee_id);
      const eShots = shotList.filter((sh) => sh.employee_id === e.employee_id);
      const actH = (eSess.reduce((a, s) => a + Number(s.active_seconds || 0), 0) / 3600).toFixed(2);
      const idleH = (eSess.reduce((a, s) => a + Number(s.idle_seconds || 0), 0) / 3600).toFixed(2);
      lines.push(`EMPLOYEE: ${e.name} (${e.role || '-'}) | PC: ${e.pc_id}`);
      lines.push(`Sessions: ${eSess.length} | Active: ${actH}h | Idle: ${idleH}h | Screenshots: ${eShots.length}`);
      for (const s of eSess) {
        lines.push(`  - Login: ${s.login_at} | Logout: ${s.logout_at || 'Active'} (${s.logout_reason || '-'})`);
      }
      if (eRec) {
        lines.push(`  Work: ${eRec.project || '-'} | Status: ${eRec.status} | Hours: ${eRec.work_hours ?? '-'}`);
        lines.push(`  Task: ${eRec.task || '-'}`);
      }
      lines.push('-'.repeat(74));
    }
    lines.push(`Admin: ${ADMIN_EMAIL} | ${ADMIN_PHONE}   Additional: ${ADDITIONAL_ADMIN_EMAIL}`);
    setRepText(lines.join('\n'));
  };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-brand">
          <img src={logoImg} alt="TRIPOLY" />
          <div>
            <div style={{ fontWeight: 700, fontSize: 14 }}>TRIPOLY ADMIN</div>
            <div style={{ fontSize: 11, color: '#60a5fa' }}>Control Center</div>
          </div>
        </div>

        <nav className="sidebar-nav">
          <button
            type="button"
            className={`nav-item ${activePage === 'approvals' ? 'active' : ''}`}
            onClick={() => setActivePage('approvals')}
          >
            <span>PC Approvals</span>
            {kpis.pendingCnt > 0 && <span className="badge">{kpis.pendingCnt}</span>}
          </button>
          <button
            type="button"
            className={`nav-item ${activePage === 'employees' ? 'active' : ''}`}
            onClick={() => setActivePage('employees')}
          >
            <span>Employees & Work</span>
          </button>
          <button
            type="button"
            className={`nav-item ${activePage === 'policy' ? 'active' : ''}`}
            onClick={() => setActivePage('policy')}
          >
            <span>Tracking Policy</span>
          </button>
          <button
            type="button"
            className={`nav-item ${activePage === 'sessions' ? 'active' : ''}`}
            onClick={() => setActivePage('sessions')}
          >
            <span>Sessions & Shutdowns</span>
          </button>
          <button
            type="button"
            className={`nav-item ${activePage === 'screenshots' ? 'active' : ''}`}
            onClick={() => setActivePage('screenshots')}
          >
            <span>Screenshots Gallery</span>
          </button>
          <button
            type="button"
            className={`nav-item ${activePage === 'reports' ? 'active' : ''}`}
            onClick={() => setActivePage('reports')}
          >
            <span>Excel & Reports</span>
          </button>
        </nav>

        <div className="sidebar-footer">
          <button
            type="button"
            className="btn btn-secondary"
            style={{ justifyContent: 'center' }}
            onClick={() => setPwModalOpen(true)}
          >
            Change Password
          </button>
          <button
            type="button"
            className="btn btn-danger"
            style={{ justifyContent: 'center' }}
            onClick={async () => {
              await api.logout();
              setLoggedIn(false);
            }}
          >
            Sign Out
          </button>
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <div>
            <strong>{serverUrl}</strong>
          </div>
          <button type="button" className="btn btn-primary" onClick={refreshAll}>
            Refresh All Data
          </button>
        </header>

        <div className="content-scroll">
          <div className="kpi-grid">
            <div className="kpi-card" style={{ borderTopColor: kpis.pendingCnt ? 'var(--warning)' : 'var(--success)' }}>
              <div className="kpi-label">Pending Approvals</div>
              <div className="kpi-value">{kpis.pendingCnt}</div>
              <div className="kpi-sub">{kpis.pendingCnt ? 'Action needed' : 'All requests reviewed'}</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">Approved Workstations</div>
              <div className="kpi-value">{kpis.approvedCnt}</div>
              <div className="kpi-sub">{employees.length} total registered PCs</div>
            </div>
            <div className="kpi-card" style={{ borderTopColor: 'var(--success)' }}>
              <div className="kpi-label">Active / Idle Today</div>
              <div className="kpi-value">
                {kpis.actH.toFixed(1)}h / {kpis.idleH.toFixed(1)}h
              </div>
              <div className="kpi-sub">{kpis.todaySessCount} session(s) today</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">Screenshots Today</div>
              <div className="kpi-value">{kpis.todayShots}</div>
              <div className="kpi-sub">Date: {todayIso()}</div>
            </div>
          </div>

          {activePage === 'approvals' && (
            <div className="card">
              <div className="between" style={{ marginBottom: 12 }}>
                <div className="row">
                  <input
                    style={{ width: 230 }}
                    placeholder="Search name, PC ID, IP..."
                    value={reqSearch}
                    onChange={(e) => setReqSearch(e.target.value)}
                  />
                  <select
                    style={{ width: 140 }}
                    value={reqFilter}
                    onChange={(e) => setReqFilter(e.target.value)}
                  >
                    <option value="all">All Status</option>
                    <option value="pending">Pending</option>
                    <option value="approved">Approved</option>
                    <option value="rejected">Rejected</option>
                    <option value="disabled">Disabled</option>
                  </select>
                </div>
                <div className="row">
                  <button type="button" className="btn btn-danger" onClick={() => handleReject(selectedReqId, 'rejected')}>
                    Reject
                  </button>
                  <button type="button" className="btn btn-secondary" onClick={() => handleReject(selectedReqId, 'disabled')}>
                    Disable
                  </button>
                  <button type="button" className="btn btn-success" onClick={() => handleApprove(selectedReqId)}>
                    Approve Selected PC
                  </button>
                </div>
              </div>

              <div className="table-wrap" style={{ maxHeight: 460 }}>
                <table>
                  <thead>
                    <tr>
                      <th>Employee Name</th>
                      <th>Designation</th>
                      <th>Auto-Fetched PC ID</th>
                      <th>Hostname</th>
                      <th>IP Address</th>
                      <th>Status</th>
                      <th>Requested At</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredRequests.map((e) => (
                      <tr
                        key={e.employee_id}
                        className={selectedReqId === e.employee_id ? 'selected' : ''}
                        onClick={() => setSelectedReqId(e.employee_id)}
                      >
                        <td>{e.name}</td>
                        <td>{e.role}</td>
                        <td>{e.pc_id}</td>
                        <td>{e.hostname}</td>
                        <td>{e.last_ip}</td>
                        <td>
                          <span
                            className={`pill ${
                              e.approval_status === 'approved'
                                ? 'pill-success'
                                : e.approval_status === 'pending'
                                ? 'pill-warning'
                                : 'pill-danger'
                            }`}
                          >
                            {String(e.approval_status || '').toUpperCase()}
                          </span>
                        </td>
                        <td>{e.created_at}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activePage === 'employees' && (
            <>
              <div className="card">
                <div className="between" style={{ marginBottom: 10 }}>
                  <input
                    style={{ width: 250 }}
                    placeholder="Search employees..."
                    value={empSearch}
                    onChange={(e) => setEmpSearch(e.target.value)}
                  />
                  <div className="row">
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => {
                        const emp = employees.find((e) => e.employee_id === selectedEmpId);
                        if (!emp) return showToast('Select an employee first');
                        openEditEmployeeModal(emp);
                      }}
                    >
                      Edit Profile / Policy Override
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => openWorkModal(selectedEmpId)}
                    >
                      Add / Edit Work Data
                    </button>
                  </div>
                </div>
                <div className="table-wrap" style={{ maxHeight: 240 }}>
                  <table>
                    <thead>
                      <tr>
                        <th>Employee Name</th>
                        <th>Designation</th>
                        <th>PC ID</th>
                        <th>Last IP</th>
                        <th>Status</th>
                        <th>Idle Override (s)</th>
                        <th>Screenshot Int (m)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredEmployees.map((e) => {
                        const ov = e.policy_override || {};
                        return (
                          <tr
                            key={e.employee_id}
                            className={selectedEmpId === e.employee_id ? 'selected' : ''}
                            onClick={() => setSelectedEmpId(e.employee_id)}
                            onDoubleClick={() => openEditEmployeeModal(e)}
                          >
                            <td>{e.name}</td>
                            <td>{e.role}</td>
                            <td>{e.pc_id}</td>
                            <td>{e.last_ip}</td>
                            <td>{e.approval_status}</td>
                            <td>{ov.idle_threshold_seconds ?? 'Global'}</td>
                            <td>{ov.screenshot_interval_minutes ?? 'Global'}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="card">
                <div className="card-header">
                  <h3 className="card-title">Recent Daily Work Records</h3>
                  <p className="card-subtitle">Double-click any row to edit with Admin attribution</p>
                </div>
                <div className="table-wrap" style={{ maxHeight: 260 }}>
                  <table>
                    <thead>
                      <tr>
                        <th>Employee</th>
                        <th>Date</th>
                        <th>Project / Client</th>
                        <th>Hours</th>
                        <th>Status</th>
                        <th>Quality</th>
                        <th>Productivity</th>
                        <th>Updated By</th>
                      </tr>
                    </thead>
                    <tbody>
                      {records.slice(0, 120).map((r) => (
                        <tr
                          key={`${r.employee_id}|${r.work_date}`}
                          onDoubleClick={() => openWorkModal(r.employee_id, r)}
                        >
                          <td>{r.employee_name}</td>
                          <td>{r.work_date}</td>
                          <td>{r.project || '-'}</td>
                          <td>{r.work_hours ?? '-'}</td>
                          <td>{r.status || '-'}</td>
                          <td>{r.quality || '-'}</td>
                          <td>{r.productivity || '-'}</td>
                          <td>{r.updated_by || 'employee'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {activePage === 'policy' && (
            <div className="card" style={{ maxWidth: 760 }}>
              <div className="card-header">
                <h3 className="card-title">Global Idle & Screenshot Policy</h3>
                <p className="card-subtitle">
                  Changes save to MongoDB Atlas and propagate to all Employee workstations on next sync
                </p>
              </div>
              <div className="row" style={{ marginBottom: 16, flexWrap: 'wrap' }}>
                <strong>Quick Presets:</strong>
                {[
                  ['Strict (30s / 5m)', 30, 5],
                  ['Standard (60s / 10m)', 60, 10],
                  ['Relaxed (180s / 15m)', 180, 15],
                  ['No Screenshots (60s / 0m)', 60, 0],
                ].map(([lbl, iSec, sMin]) => (
                  <button
                    key={lbl}
                    type="button"
                    className="btn btn-secondary"
                    onClick={() =>
                      setPolicy((p) => ({
                        ...p,
                        idle_threshold_seconds: iSec,
                        screenshot_interval_minutes: sMin,
                      }))
                    }
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              <div className="form-grid" style={{ gridTemplateColumns: '280px 180px' }}>
                <label>Idle Threshold (seconds)</label>
                <input
                  type="number"
                  min={5}
                  value={policy.idle_threshold_seconds}
                  onChange={(e) =>
                    setPolicy((p) => ({ ...p, idle_threshold_seconds: Number(e.target.value) }))
                  }
                />

                <label>Screenshot Capture Interval (minutes, 0=off)</label>
                <input
                  type="number"
                  min={0}
                  value={policy.screenshot_interval_minutes}
                  onChange={(e) =>
                    setPolicy((p) => ({ ...p, screenshot_interval_minutes: Number(e.target.value) }))
                  }
                />

                <label>Daily Shift Cutoff Time (24-hr HH:MM)</label>
                <input
                  value={policy.shift_cutoff_time}
                  onChange={(e) => setPolicy((p) => ({ ...p, shift_cutoff_time: e.target.value }))}
                />
              </div>

              <label className="row" style={{ marginTop: 14, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  style={{ width: 16 }}
                  checked={Boolean(policy.pause_screenshots_when_idle)}
                  onChange={(e) =>
                    setPolicy((p) => ({ ...p, pause_screenshots_when_idle: e.target.checked }))
                  }
                />
                Pause scheduled screenshots while workstation is Idle
              </label>

              <div className="between" style={{ marginTop: 18 }}>
                <span className="pill pill-info">
                  Idle after {policy.idle_threshold_seconds}s •{' '}
                  {Number(policy.screenshot_interval_minutes) > 0
                    ? `screenshots every ${policy.screenshot_interval_minutes} min`
                    : 'screenshots disabled'}{' '}
                  • Cutoff {policy.shift_cutoff_time}
                </span>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={async () => {
                    try {
                      const saved = await api.savePolicy(policy);
                      setPolicy(saved);
                      showToast('Global policy saved & pushed');
                    } catch (err) {
                      showToast(err.message);
                    }
                  }}
                >
                  Save & Push Policy
                </button>
              </div>
            </div>
          )}

          {activePage === 'sessions' && (
            <div className="card">
              <div className="between" style={{ marginBottom: 12 }}>
                <div className="row">
                  <label>Date:</label>
                  <input style={{ width: 135 }} value={sessDate} onChange={(e) => setSessDate(e.target.value)} />
                  <button type="button" className="btn btn-ghost" onClick={() => loadSessionsByDate(todayIso())}>
                    Today
                  </button>
                  <button type="button" className="btn btn-ghost" onClick={() => loadSessionsByDate(yesterdayIso())}>
                    Yesterday
                  </button>
                  <button type="button" className="btn btn-ghost" onClick={() => loadSessionsByDate('')}>
                    All Dates
                  </button>
                  <button type="button" className="btn btn-primary" onClick={() => loadSessionsByDate(sessDate)}>
                    Load
                  </button>
                </div>
                <span className="pill pill-info">
                  {sessions.length} sessions • Active:{' '}
                  {(sessions.reduce((a, s) => a + Number(s.active_seconds || 0), 0) / 3600).toFixed(2)}h • Idle:{' '}
                  {(sessions.reduce((a, s) => a + Number(s.idle_seconds || 0), 0) / 3600).toFixed(2)}h
                </span>
              </div>
              <div className="table-wrap" style={{ maxHeight: 460 }}>
                <table>
                  <thead>
                    <tr>
                      <th>Employee</th>
                      <th>Date</th>
                      <th>PC ID</th>
                      <th>IP</th>
                      <th>Login At</th>
                      <th>Shutdown / Logout At</th>
                      <th>Logout Reason</th>
                      <th>Active (hrs)</th>
                      <th>Idle (hrs)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sessions.map((s) => (
                      <tr key={s.session_id}>
                        <td>{s.employee_name}</td>
                        <td>{s.work_date}</td>
                        <td>{s.pc_id}</td>
                        <td>{s.ip}</td>
                        <td>{s.login_at}</td>
                        <td>{s.logout_at || 'Active'}</td>
                        <td>{s.logout_reason || '-'}</td>
                        <td>{(Number(s.active_seconds || 0) / 3600).toFixed(2)}</td>
                        <td>{(Number(s.idle_seconds || 0) / 3600).toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activePage === 'screenshots' && (
            <>
              <div className="between">
                <div className="row">
                  <label>Date (blank = all):</label>
                  <input style={{ width: 135 }} value={shotDate} onChange={(e) => setShotDate(e.target.value)} />
                  <button type="button" className="btn btn-primary" onClick={() => loadScreenshotsByDate(shotDate)}>
                    Load Screenshots
                  </button>
                </div>
                <div className="row">
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={async () => {
                      if (!selectedShotId) return;
                      const sh = screenshots.find((x) => x.screenshot_id === selectedShotId);
                      const dest = await api.saveScreenshotCopy(
                        selectedShotId,
                        sh?.rel_path?.split('/').pop() || `${selectedShotId}.jpg`
                      );
                      if (dest) showToast('Saved copy');
                    }}
                  >
                    Save Copy
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger"
                    onClick={async () => {
                      if (!selectedShotId) return;
                      await api.deleteScreenshot(selectedShotId);
                      setSelectedShotId('');
                      await loadScreenshotsByDate(shotDate);
                      showToast('Screenshot deleted');
                    }}
                  >
                    Delete Selected
                  </button>
                </div>
              </div>

              <div className="two-col">
                <div className="card">
                  <div className="card-header">
                    <h3 className="card-title">Screenshot Register (screenshot/&lt;username&gt;/)</h3>
                  </div>
                  <div className="table-wrap" style={{ maxHeight: 420 }}>
                    <table>
                      <thead>
                        <tr>
                          <th>Employee</th>
                          <th>Date</th>
                          <th>Captured At</th>
                          <th>Source</th>
                          <th>Project</th>
                          <th>VPS Path</th>
                        </tr>
                      </thead>
                      <tbody>
                        {screenshots.map((sh) => (
                          <tr
                            key={sh.screenshot_id}
                            className={selectedShotId === sh.screenshot_id ? 'selected' : ''}
                            onClick={() => setSelectedShotId(sh.screenshot_id)}
                          >
                            <td>{sh.employee_name}</td>
                            <td>{sh.work_date}</td>
                            <td>{sh.captured_at}</td>
                            <td>{sh.source}</td>
                            <td>{sh.project || '-'}</td>
                            <td>{sh.rel_path}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
                <div className="card">
                  <div className="card-header">
                    <h3 className="card-title">Live VPS Preview</h3>
                  </div>
                  {shotPreviewUrl ? (
                    <img
                      src={shotPreviewUrl}
                      alt="Screenshot"
                      style={{ width: '100%', borderRadius: 6, border: '1px solid var(--border)' }}
                    />
                  ) : (
                    <div style={{ padding: 40, textAlign: 'center', color: 'var(--muted)' }}>
                      Select a row to load preview from VPS
                    </div>
                  )}
                </div>
              </div>
            </>
          )}

          {activePage === 'reports' && (
            <>
              <div className="card">
                <div className="card-header">
                  <h3 className="card-title">Excel Workbook Exports</h3>
                  <p className="card-subtitle">
                    Generates TRIPOLY_Master_Report.xlsx plus per-user screenshots.&lt;username&gt;.xlsx
                  </p>
                </div>
                <div className="row">
                  <label>Output Folder:</label>
                  <input value={excelDir} readOnly style={{ flex: 1 }} />
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={async () => setExcelDir(await api.chooseExcelDir())}
                  >
                    Browse
                  </button>
                  <button
                    type="button"
                    className="btn btn-success"
                    onClick={async () => {
                      const res = await api.generateAllExcel();
                      showToast(`Generated Master + ${res.perUserPaths.length} user workbook(s)`);
                      await api.openPath(res.masterPath);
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
                <div className="between" style={{ marginBottom: 10 }}>
                  <div className="row">
                    <label>Date:</label>
                    <input style={{ width: 130 }} value={repDate} onChange={(e) => setRepDate(e.target.value)} />
                    <label>Employee:</label>
                    <select
                      style={{ width: 210 }}
                      value={repEmpName}
                      onChange={(e) => setRepEmpName(e.target.value)}
                    >
                      <option>All Employees</option>
                      {employees
                        .map((e) => e.name)
                        .filter(Boolean)
                        .sort()
                        .map((name) => (
                          <option key={name}>{name}</option>
                        ))}
                    </select>
                    <button type="button" className="btn btn-primary" onClick={generateTextReport}>
                      Generate Report
                    </button>
                  </div>
                  <div className="row">
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => {
                        navigator.clipboard.writeText(repText);
                        showToast('Report copied');
                      }}
                    >
                      Copy
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost"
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
                      className="btn btn-ghost"
                      onClick={() => {
                        const subj = encodeURIComponent(`TRIPOLY Daily Report - ${repDate}`);
                        api.openExternal(`mailto:${REPORT_EMAILS.join(';')}?subject=${subj}&body=${encodeURIComponent(repText)}`);
                      }}
                    >
                      Email
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() =>
                        api.openExternal(`https://wa.me/${ADMIN_PHONE}?text=${encodeURIComponent(repText)}`)
                      }
                    >
                      WhatsApp
                    </button>
                  </div>
                </div>
                <textarea
                  rows={14}
                  value={repText}
                  onChange={(e) => setRepText(e.target.value)}
                  style={{ fontFamily: 'Consolas, monospace', fontSize: 12 }}
                />
              </div>
            </>
          )}
        </div>
      </div>

      {/* Edit Employee Modal */}
      {editEmpModal && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <h3 style={{ marginTop: 0 }}>Edit Employee — {editEmpModal.name}</h3>
            <div className="form-grid" style={{ marginBottom: 12 }}>
              <label>Name</label>
              <input
                value={editEmpModal.name}
                onChange={(e) => setEditEmpModal((m) => ({ ...m, name: e.target.value }))}
              />
              <label>Designation</label>
              <select
                value={editEmpModal.role}
                onChange={(e) => setEditEmpModal((m) => ({ ...m, role: e.target.value }))}
              >
                {DESIGNATIONS.map((d) => (
                  <option key={d}>{d}</option>
                ))}
              </select>
              <label>PC ID</label>
              <input
                value={editEmpModal.pc_id}
                onChange={(e) => setEditEmpModal((m) => ({ ...m, pc_id: e.target.value.toUpperCase() }))}
              />
            </div>

            <label className="row" style={{ marginBottom: 10 }}>
              <input
                type="checkbox"
                style={{ width: 16 }}
                checked={editEmpModal.useOverride}
                onChange={(e) => setEditEmpModal((m) => ({ ...m, useOverride: e.target.checked }))}
              />
              Use Custom Per-Employee Policy Override
            </label>

            {editEmpModal.useOverride && (
              <div className="form-grid" style={{ marginBottom: 12 }}>
                <label>Idle Threshold (s)</label>
                <input
                  type="number"
                  value={editEmpModal.idle_threshold_seconds}
                  onChange={(e) =>
                    setEditEmpModal((m) => ({ ...m, idle_threshold_seconds: e.target.value }))
                  }
                />
                <label>Screenshot Interval (m)</label>
                <input
                  type="number"
                  value={editEmpModal.screenshot_interval_minutes}
                  onChange={(e) =>
                    setEditEmpModal((m) => ({ ...m, screenshot_interval_minutes: e.target.value }))
                  }
                />
              </div>
            )}

            <div className="between">
              <button type="button" className="btn btn-secondary" onClick={() => setEditEmpModal(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={async () => {
                  const payload = {
                    name: editEmpModal.name,
                    role: editEmpModal.role,
                    pc_id: editEmpModal.pc_id,
                  };
                  if (editEmpModal.useOverride) {
                    payload.policy_override = {
                      idle_threshold_seconds: Math.max(5, Number(editEmpModal.idle_threshold_seconds || 60)),
                      screenshot_interval_minutes: Math.max(0, Number(editEmpModal.screenshot_interval_minutes || 10)),
                      pause_screenshots_when_idle: true,
                      shift_cutoff_time: '19:00',
                    };
                  } else {
                    payload.clear_policy_override = true;
                  }
                  await api.updateEmployee(editEmpModal.employee_id, payload);
                  setEditEmpModal(null);
                  await refreshAll();
                  showToast('Employee profile updated');
                }}
              >
                Save Changes
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add/Edit Work Data Modal */}
      {workModal && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <h3 style={{ marginTop: 0 }}>Daily Work Data — {workModal.employee_name}</h3>
            <div className="form-grid" style={{ marginBottom: 12 }}>
              <label>Date (YYYY-MM-DD)</label>
              <input
                value={workModal.work_date}
                onChange={(e) => setWorkModal((m) => ({ ...m, work_date: e.target.value }))}
              />
              <label>Project / Client</label>
              <input
                value={workModal.project}
                onChange={(e) => setWorkModal((m) => ({ ...m, project: e.target.value }))}
              />
              <label>Office In</label>
              <input
                value={workModal.office_in}
                onChange={(e) => setWorkModal((m) => ({ ...m, office_in: e.target.value }))}
                placeholder="09:30 AM"
              />
              <label>Desktop Start</label>
              <input
                value={workModal.desktop_in}
                onChange={(e) => setWorkModal((m) => ({ ...m, desktop_in: e.target.value }))}
                placeholder="09:35 AM"
              />
              <label>System Exit</label>
              <input
                value={workModal.system_out}
                onChange={(e) => setWorkModal((m) => ({ ...m, system_out: e.target.value }))}
                placeholder="06:30 PM"
              />
              <label>Work Hours</label>
              <input
                value={workModal.work_hours}
                onChange={(e) => setWorkModal((m) => ({ ...m, work_hours: e.target.value }))}
              />
              <label>Status</label>
              <select
                value={workModal.status}
                onChange={(e) => setWorkModal((m) => ({ ...m, status: e.target.value }))}
              >
                {['Not Started', 'In Progress', 'Completed', 'On Hold', 'Blocked'].map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
              <label>Quality (1-5)</label>
              <input
                value={workModal.quality}
                onChange={(e) => setWorkModal((m) => ({ ...m, quality: e.target.value }))}
              />
              <label>Productivity (1-5)</label>
              <input
                value={workModal.productivity}
                onChange={(e) => setWorkModal((m) => ({ ...m, productivity: e.target.value }))}
              />
              <label>Task / Progress</label>
              <textarea
                rows={3}
                value={workModal.task}
                onChange={(e) => setWorkModal((m) => ({ ...m, task: e.target.value }))}
              />
              <label>Admin Remarks</label>
              <textarea
                rows={2}
                value={workModal.remarks}
                onChange={(e) => setWorkModal((m) => ({ ...m, remarks: e.target.value }))}
              />
            </div>

            <div className="between">
              <button type="button" className="btn btn-secondary" onClick={() => setWorkModal(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={async () => {
                  const wh = String(workModal.work_hours || '').trim();
                  await api.upsertRecord(workModal.employee_id, {
                    work_date: workModal.work_date.trim(),
                    project: workModal.project.trim(),
                    office_in: workModal.office_in.trim(),
                    desktop_in: workModal.desktop_in.trim(),
                    system_out: workModal.system_out.trim(),
                    break_hours: 0.5,
                    work_hours: wh ? Number(wh) : null,
                    status: workModal.status,
                    quality: workModal.quality.trim(),
                    productivity: workModal.productivity.trim(),
                    task: workModal.task.trim(),
                    remarks: workModal.remarks.trim(),
                    updated_by: 'admin',
                  });
                  setWorkModal(null);
                  await refreshAll();
                  showToast(`Saved work data for ${workModal.employee_name}`);
                }}
              >
                Save User Data
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Change Password Modal */}
      {pwModalOpen && (
        <div className="modal-backdrop">
          <div className="modal-card" style={{ maxWidth: 420 }}>
            <h3 style={{ marginTop: 0 }}>Change Admin Password</h3>
            <input
              type="password"
              placeholder="New password (min 8 chars)"
              value={newAdminPw}
              onChange={(e) => setNewAdminPw(e.target.value)}
              style={{ marginBottom: 14 }}
            />
            <div className="between">
              <button type="button" className="btn btn-secondary" onClick={() => setPwModalOpen(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={async () => {
                  if (newAdminPw.length < 8) return showToast('Use at least 8 characters');
                  await api.changePassword(newAdminPw);
                  setNewAdminPw('');
                  setPwModalOpen(false);
                  showToast('Admin password updated');
                }}
              >
                Update Password
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
