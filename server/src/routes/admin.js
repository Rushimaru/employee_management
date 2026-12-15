import fs from 'node:fs';
import { Router } from 'express';
import { HttpError } from '../service.js';
import { asyncHandler, extractBearer } from './employee.js';

export function createAdminRouter(service) {
  const router = Router();

  const requireAdmin = asyncHandler(async (req, _res, next) => {
    const token = extractBearer(req.headers.authorization);
    const valid = await service.verifyAdminBearer(token);
    if (!valid) {
      throw new HttpError(401, 'Session expired or signed in on another device.');
    }
    next();
  });

  router.post(
    '/setup',
    asyncHandler(async (req, res) => {
      const token = await service.setupAdmin(req.body?.password);
      res.json({ token });
    })
  );

  router.post(
    '/login',
    asyncHandler(async (req, res) => {
      const token = await service.loginAdmin(req.body?.password);
      res.json({ token });
    })
  );

  router.post(
    '/change-password',
    requireAdmin,
    asyncHandler(async (req, res) => {
      await service.changeAdminPassword(req.body?.new_password);
      res.json({ ok: true });
    })
  );

  router.get(
    '/requests',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const status = req.query.status ? String(req.query.status) : null;
      res.json({ employees: await service.listEmployees(status) });
    })
  );

  router.post(
    '/requests/:employeeId/approve',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const body = req.body || {};
      const updated = await service.approveEmployee(req.params.employeeId, {
        role: body.role ?? null,
        policy_override: body.policy_override ?? null,
      });
      res.json(updated);
    })
  );

  router.post(
    '/requests/:employeeId/reject',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const mode = String(req.query.mode || 'rejected');
      res.json(await service.rejectEmployee(req.params.employeeId, mode));
    })
  );

  router.put(
    '/employees/:employeeId',
    requireAdmin,
    asyncHandler(async (req, res) => {
      res.json(await service.updateEmployee(req.params.employeeId, req.body || {}));
    })
  );

  router.get(
    '/policy',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      res.json(await service.getGlobalPolicy());
    })
  );

  router.put(
    '/policy',
    requireAdmin,
    asyncHandler(async (req, res) => {
      res.json(await service.updateGlobalPolicy(req.body || {}));
    })
  );

  router.get(
    '/sessions',
    requireAdmin,
    asyncHandler(async (req, res) => {
      res.json({
        sessions: await service.listSessions({
          workDate: req.query.work_date ? String(req.query.work_date) : null,
          employeeId: req.query.employee_id ? String(req.query.employee_id) : null,
        }),
      });
    })
  );

  router.get(
    '/activity',
    requireAdmin,
    asyncHandler(async (req, res) => {
      res.json({
        activity: await service.listActivity({
          workDate: req.query.work_date ? String(req.query.work_date) : null,
          employeeId: req.query.employee_id ? String(req.query.employee_id) : null,
        }),
      });
    })
  );

  router.get(
    '/records',
    requireAdmin,
    asyncHandler(async (req, res) => {
      res.json({
        records: await service.listWorkRecords({
          workDate: req.query.work_date ? String(req.query.work_date) : null,
          employeeId: req.query.employee_id ? String(req.query.employee_id) : null,
        }),
      });
    })
  );

  router.post(
    '/records/:employeeId',
    requireAdmin,
    asyncHandler(async (req, res) => {
      res.json(await service.adminUpsertWorkRecord(req.params.employeeId, req.body || {}));
    })
  );

  router.post(
    '/records/:recordId/approve-delete',
    requireAdmin,
    asyncHandler(async (req, res) => {
      res.json(await service.approveWorkRecordDelete(req.params.recordId));
    })
  );

  router.post(
    '/records/:recordId/reject-delete',
    requireAdmin,
    asyncHandler(async (req, res) => {
      res.json(await service.rejectWorkRecordDelete(req.params.recordId));
    })
  );

  router.get(
    '/screenshots',
    requireAdmin,
    asyncHandler(async (req, res) => {
      res.json({
        screenshots: await service.listScreenshots({
          workDate: req.query.work_date ? String(req.query.work_date) : null,
          employeeId: req.query.employee_id ? String(req.query.employee_id) : null,
        }),
      });
    })
  );

  router.get(
    '/screenshots/storage-stats',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      res.json(await service.getScreenshotStorageStats());
    })
  );

  router.post(
    '/screenshots/bulk-delete',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const body = req.body || {};
      res.json(
        await service.bulkDeleteScreenshots({
          screenshotIds: body.screenshot_ids || null,
          month: body.month || null,
          workDate: body.work_date || null,
          employeeId: body.employee_id || null,
          branch: body.branch || null,
          deleteAll: Boolean(body.delete_all),
        })
      );
    })
  );

  router.get(
    '/screenshots/:screenshotId/image',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const filePath = await service.getScreenshotPath(req.params.screenshotId);
      if (!filePath || !fs.existsSync(filePath)) {
        throw new HttpError(404, 'Screenshot file not found.');
      }
      res.sendFile(filePath);
    })
  );

  router.delete(
    '/screenshots/:screenshotId',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const ok = await service.deleteScreenshot(req.params.screenshotId);
      if (!ok) {
        throw new HttpError(404, 'Screenshot not found.');
      }
      res.json({ ok: true });
    })
  );

  router.get(
    '/export-bundle',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const employeeId = req.query.employee_id ? String(req.query.employee_id) : null;
      res.json(await service.getExportBundle(employeeId));
    })
  );

  return router;
}
