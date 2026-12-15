import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../src/app.js';
import { InMemoryMongoDatabase } from '../src/db.js';
import { TripolyService } from '../src/service.js';

describe('TRIPOLY Express API end-to-end', () => {
  let server;
  let baseUrl;
  let tmpDir;
  let adminToken;
  let employeeId;
  let claimSecret;
  let deviceToken;

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tripoly-server-test-'));
    const db = new InMemoryMongoDatabase();
    const service = new TripolyService(db, tmpDir, 'test-secret-key');
    await service.init();
    const app = createApp(service);
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('health & admin setup / login', async () => {
    const h1 = await fetch(`${baseUrl}/health`).then((r) => r.json());
    assert.equal(h1.status, 'ok');
    assert.equal(h1.admin_configured, false);
    assert.ok(Number(h1.server_now_ms) > 1700000000000);
    assert.equal(h1.studio_timezone, 'Asia/Kolkata');

    const setupRes = await fetch(`${baseUrl}/api/admin/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'AdminPassword123' }),
    });
    assert.equal(setupRes.status, 200);
    const setupData = await setupRes.json();
    assert.ok(setupData.token);

    const loginRes = await fetch(`${baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'AdminPassword123' }),
    });
    assert.equal(loginRes.status, 200);
    adminToken = (await loginRes.json()).token;

    // Previous session token must be invalidated when another device logs in
    const staleRes = await fetch(`${baseUrl}/api/admin/requests`, {
      headers: { Authorization: `Bearer ${setupData.token}` },
    });
    assert.equal(staleRes.status, 401);

    const activeRes = await fetch(`${baseUrl}/api/admin/requests`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(activeRes.status, 200);

    const h2 = await fetch(`${baseUrl}/health`).then((r) => r.json());
    assert.equal(h2.admin_configured, true);
  });

  it('employee enrollment, admin approval, and device token claim', async () => {
    const enrollRes = await fetch(`${baseUrl}/api/employee/enroll`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Rahul Patel',
        role: '3D Visualizer – Exterior',
        branch: 'Surat',
        pc_id: 'PC-AABBCCDDEEFF',
        hostname: 'WS-01',
        ip: '192.168.1.50',
      }),
    });
    assert.equal(enrollRes.status, 200);
    const enrolled = await enrollRes.json();
    assert.equal(enrolled.approval_status, 'pending');
    assert.equal(enrolled.branch, 'Surat');
    employeeId = enrolled.employee_id;
    claimSecret = enrolled.claim_secret;

    const approveRes = await fetch(`${baseUrl}/api/admin/requests/${employeeId}/approve`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({}),
    });
    assert.equal(approveRes.status, 200);
    const approved = await approveRes.json();
    assert.equal(approved.approval_status, 'approved');

    const statusRes = await fetch(
      `${baseUrl}/api/employee/status?pc_id=PC-AABBCCDDEEFF&claim_secret=${encodeURIComponent(claimSecret)}`
    );
    assert.equal(statusRes.status, 200);
    const st = await statusRes.json();
    assert.equal(st.approval_status, 'approved');
    assert.equal(st.branch, 'Surat');
    assert.ok(st.device_token);
    deviceToken = st.device_token;

    // Subsequent status call should not leak device_token again
    const st2 = await fetch(
      `${baseUrl}/api/employee/status?pc_id=PC-AABBCCDDEEFF&claim_secret=${encodeURIComponent(claimSecret)}`
    ).then((r) => r.json());
    assert.equal(st2.device_token, undefined);
  });

  it('policy update, batch sync, screenshot upload, and admin export bundle', async () => {
    const polRes = await fetch(`${baseUrl}/api/admin/policy`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        idle_threshold_seconds: 15,
        screenshot_interval_seconds: 30,
        pause_screenshots_when_idle: true,
        shift_start_time: '09:30',
        shift_cutoff_time: '19:30',
        lunch_start_time: '13:30',
        lunch_end_time: '14:30',
      }),
    });
    assert.equal(polRes.status, 200);
    const polData = await polRes.json();
    assert.equal(polData.screenshot_interval_seconds, 30);
    assert.equal(polData.shift_start_time, '09:30');
    assert.equal(polData.lunch_start_time, '13:30');

    const polGet = await fetch(`${baseUrl}/api/admin/policy`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    }).then((r) => r.json());
    assert.equal(polGet.screenshot_interval_seconds, 30);
    assert.equal(polGet.idle_threshold_seconds, 15);
    assert.equal(polGet.shift_start_time, '09:30');

    const syncRes = await fetch(`${baseUrl}/api/employee/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${deviceToken}`,
      },
      body: JSON.stringify({
        ip: '192.168.1.51',
        tracker_state: 'Active',
        last_seen_at: '2026-12-02T18:00:00',
        sessions: [
          {
            session_id: 'sess-1',
            work_date: '2026-12-02',
            pc_id: 'PC-AABBCCDDEEFF',
            ip: '192.168.1.51',
            login_at: '2026-12-02T09:00:00',
            last_seen_at: '2026-12-02T18:00:00',
            logout_at: '2026-12-02T18:00:00',
            logout_reason: 'shutdown',
            active_seconds: 28800,
            idle_seconds: 600,
          },
        ],
        activity_daily: [
          {
            work_date: '2026-12-02',
            active_seconds: 28800,
            idle_seconds: 600,
          },
        ],
        work_records: [
          {
            record_id: 'rec-1',
            work_date: '2026-12-02',
            projects: ['Villa Render', 'Clubhouse Interior'],
            project: 'Villa Render, Clubhouse Interior',
            office_in: '09:00 AM',
            desktop_in: '09:05 AM',
            system_out: '06:00 PM',
            lunch_time: '1:30 PM to 2:30 PM',
            status: 'Completed',
            task: 'Final exterior lighting',
          },
          {
            record_id: 'rec-2',
            work_date: '2026-12-02',
            projects: ['Tower Walkthrough'],
            project: 'Tower Walkthrough',
            started_at: '2026-12-02T14:30:00',
            completed_at: '',
            office_in: '02:30 PM',
            desktop_in: '02:35 PM',
            system_out: '06:00 PM',
            lunch_time: '1:30 PM to 2:30 PM',
            status: 'In Progress',
            task: 'Camera path pass',
          },
        ],
      }),
    });
    assert.equal(syncRes.status, 200);
    const syncData = await syncRes.json();
    assert.equal(syncData.ok, true);
    assert.ok(Number(syncData.server_now_ms) > 1700000000000);
    assert.equal(syncData.studio_timezone, 'Asia/Kolkata');
    assert.equal(syncData.policy.idle_threshold_seconds, 15);
    assert.equal(syncData.policy.screenshot_interval_seconds, 30);
    assert.equal(syncData.policy.shift_start_time, '09:30');
    assert.equal(syncData.synced_records, 2);

    // Screenshot upload
    const form = new FormData();
    form.append('screenshot_id', 'shot-1');
    form.append('work_date', '2026-12-02');
    form.append('project', 'Villa Render');
    form.append('source', 'auto');
    form.append('captured_at', '2026-12-02T14:30:00');
    form.append('file', new Blob([Buffer.from('fake-jpeg-bytes')], { type: 'image/jpeg' }), '2026-12-02_14-30-00.jpg');

    const upRes = await fetch(`${baseUrl}/api/employee/screenshots/upload`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${deviceToken}` },
      body: form,
    });
    assert.equal(upRes.status, 200);
    const shotDoc = await upRes.json();
    assert.equal(shotDoc.rel_path, 'screenshot/Rahul_Patel/2026-12-02_14-30-00.jpg');

    // Fetch image as admin
    const imgRes = await fetch(`${baseUrl}/api/admin/screenshots/shot-1/image`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(imgRes.status, 200);
    const imgBuf = Buffer.from(await imgRes.arrayBuffer());
    assert.equal(imgBuf.toString(), 'fake-jpeg-bytes');

    // Re-sync rec-2 later as Completed without re-sending started_at -> original started_at must stay preserved
    const completeSync = await fetch(`${baseUrl}/api/employee/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${deviceToken}`,
      },
      body: JSON.stringify({
        work_records: [
          {
            record_id: 'rec-2',
            work_date: '2026-12-02',
            projects: ['Tower Walkthrough'],
            project: 'Tower Walkthrough',
            completed_at: '2026-12-02T18:10:00',
            status: 'Completed',
            task: 'Camera path pass done',
          },
        ],
      }),
    }).then((r) => r.json());
    assert.equal(completeSync.ok, true);

    // Export bundle
    const bundle = await fetch(`${baseUrl}/api/admin/export-bundle`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    }).then((r) => r.json());
    assert.equal(bundle.employees.length, 1);
    assert.ok(bundle.employees[0].last_seen_at);
    assert.equal(bundle.employees[0].system_status, 'Active');
    assert.equal(bundle.sessions.length, 1);
    assert.equal(bundle.work_records.length, 2);
    const updatedRec2 = bundle.work_records.find((r) => r.record_id === 'rec-2');
    assert.equal(updatedRec2.started_at, '2026-12-02T14:30:00');
    assert.equal(updatedRec2.completed_at, '2026-12-02T18:10:00');
    assert.equal(bundle.screenshots.length, 1);

    // Employee requests delete on rec-1 -> Admin approves -> removed from active records & flagged for client sync
    const reqDelRes = await fetch(`${baseUrl}/api/employee/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${deviceToken}`,
      },
      body: JSON.stringify({
        work_records: [
          {
            record_id: 'rec-1',
            work_date: '2026-12-02',
            projects: ['Villa Render', 'Clubhouse Interior'],
            project: 'Villa Render, Clubhouse Interior',
            delete_status: 'pending_delete',
            delete_requested_at: '2026-12-02T18:30:00',
            updated_at: '2026-12-02T18:30:00',
          },
        ],
      }),
    }).then((r) => r.json());
    assert.equal(reqDelRes.ok, true);

    const recsPending = await fetch(`${baseUrl}/api/admin/records`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    }).then((r) => r.json());
    const rec1Pending = recsPending.records.find((r) => r.record_id === 'rec-1');
    assert.equal(rec1Pending.delete_status, 'pending_delete');

    const appDel = await fetch(`${baseUrl}/api/admin/records/rec-1/approve-delete`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(appDel.status, 200);

    const bundleAfter = await fetch(`${baseUrl}/api/admin/export-bundle`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    }).then((r) => r.json());
    assert.equal(bundleAfter.work_records.length, 1);
    assert.equal(bundleAfter.work_records[0].record_id, 'rec-2');

    const postDelSync = await fetch(`${baseUrl}/api/employee/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${deviceToken}`,
      },
      body: JSON.stringify({ work_records: [] }),
    }).then((r) => r.json());
    assert.ok(postDelSync.deleted_record_ids.includes('rec-1'));
  });

  it('admin updates employee profile and sync returns updated profile', async () => {
    const updRes = await fetch(`${baseUrl}/api/admin/employees/${employeeId}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        name: 'Rahul K. Patel',
        branch: 'Gurgaon',
        role: 'Senior 3D Visualizer',
      }),
    });
    assert.equal(updRes.status, 200);
    const updated = await updRes.json();
    assert.equal(updated.name, 'Rahul K. Patel');
    assert.equal(updated.branch, 'Gurgaon');
    assert.equal(updated.role, 'Senior 3D Visualizer');

    const bundleRenamed = await fetch(`${baseUrl}/api/admin/export-bundle`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    }).then((r) => r.json());
    assert.equal(bundleRenamed.work_records[0].employee_name, 'Rahul K. Patel');
    assert.equal(bundleRenamed.sessions[0].employee_name, 'Rahul K. Patel');

    const profSync = await fetch(`${baseUrl}/api/employee/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${deviceToken}`,
      },
      body: JSON.stringify({ work_records: [] }),
    }).then((r) => r.json());
    assert.equal(profSync.employee_profile.name, 'Rahul K. Patel');
    assert.equal(profSync.employee_profile.branch, 'Gurgaon');
    assert.equal(profSync.employee_profile.role, 'Senior 3D Visualizer');
  });

  it('tracks VPS screenshot storage stats and deletes old month files from disk + DB', async () => {
    const upShot = async (id, workDate, bytesText) => {
      const form = new FormData();
      form.append('screenshot_id', id);
      form.append('work_date', workDate);
      form.append('captured_at', `${workDate}T11:00:00`);
      form.append('file', new Blob([Buffer.from(bytesText)], { type: 'image/jpeg' }), `${id}.jpg`);
      const r = await fetch(`${baseUrl}/api/employee/screenshots/upload`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${deviceToken}` },
        body: form,
      });
      assert.equal(r.status, 200);
      return r.json();
    };

    const nov1 = await upShot('shot-nov-1', '2026-11-18', 'NOV-DATA-BYTES');
    const jan1 = await upShot('shot-jan-1', '2027-01-05', 'JAN-DATA-BYTES');

    assert.ok(fs.existsSync(path.join(tmpDir, nov1.rel_path)));
    assert.ok(fs.existsSync(path.join(tmpDir, jan1.rel_path)));

    const statsBefore = await fetch(`${baseUrl}/api/admin/screenshots/storage-stats`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    }).then((r) => r.json());
    assert.equal(statsBefore.storage_mode, 'vps');
    assert.equal(statsBefore.total_count, 3);
    assert.ok(statsBefore.total_bytes > 0);
    assert.ok(statsBefore.by_month.some((m) => m.month === '2026-11' && m.count === 1));

    const bulkDel = await fetch(`${baseUrl}/api/admin/screenshots/bulk-delete`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ month: '2026-11' }),
    }).then((r) => r.json());

    assert.equal(bulkDel.ok, true);
    assert.equal(bulkDel.deleted_count, 1);
    assert.equal(bulkDel.freed_bytes, Buffer.from('NOV-DATA-BYTES').length);
    assert.equal(fs.existsSync(path.join(tmpDir, nov1.rel_path)), false);
    assert.equal(fs.existsSync(path.join(tmpDir, jan1.rel_path)), true);
  });
});
