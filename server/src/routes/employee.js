import { Router } from 'express';
import multer from 'multer';
import { getStudioTimeZone } from '../security.js';
import { HttpError } from '../service.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
});

export function extractBearer(authHeader) {
  if (!authHeader || !String(authHeader).toLowerCase().startsWith('bearer ')) {
    throw new HttpError(401, 'Missing bearer token.');
  }
  return String(authHeader).slice(7).trim();
}

export function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

export function createEmployeeRouter(service) {
  const router = Router();

  const requireDevice = asyncHandler(async (req, _res, next) => {
    const token = extractBearer(req.headers.authorization);
    req.employee = await service.authenticateDevice(token);
    next();
  });

  router.post(
    '/enroll',
    asyncHandler(async (req, res) => {
      const result = await service.enrollEmployee(req.body || {});
      res.json(result);
    })
  );

  router.get(
    '/status',
    asyncHandler(async (req, res) => {
      const pcId = String(req.query.pc_id || '');
      const claimSecret = String(req.query.claim_secret || '');
      const result = await service.checkEnrollmentStatus(pcId, claimSecret);
      res.json({
        ...result,
        server_now_ms: Date.now(),
        studio_timezone: getStudioTimeZone(),
      });
    })
  );

  router.get(
    '/policy',
    requireDevice,
    asyncHandler(async (req, res) => {
      const policy = await service.getEffectivePolicy(req.employee);
      res.json({
        ...policy,
        server_now_ms: Date.now(),
        studio_timezone: getStudioTimeZone(),
      });
    })
  );

  router.post(
    '/sync',
    requireDevice,
    asyncHandler(async (req, res) => {
      res.json(await service.syncEmployeeBatch(req.employee, req.body || {}));
    })
  );

  router.post(
    '/screenshots/upload',
    requireDevice,
    upload.single('file'),
    asyncHandler(async (req, res) => {
      if (!req.file || !req.file.buffer || req.file.buffer.length === 0) {
        throw new HttpError(400, 'Empty screenshot file.');
      }
      const { screenshot_id, work_date, project = '', source = 'auto', captured_at = '', note = '' } =
        req.body || {};
      if (!screenshot_id || !work_date) {
        throw new HttpError(400, 'screenshot_id and work_date are required.');
      }
      const doc = await service.saveScreenshot({
        emp: req.employee,
        screenshot_id,
        work_date,
        project,
        source,
        captured_at,
        note,
        original_filename: req.file.originalname || `${screenshot_id}.jpg`,
        file_buffer: req.file.buffer,
      });
      res.json(doc);
    })
  );

  router.get(
    '/my-data',
    requireDevice,
    asyncHandler(async (req, res) => {
      const empId = req.employee.employee_id;
      const [policy, sessions, work_records, screenshots] = await Promise.all([
        service.getEffectivePolicy(req.employee),
        service.listSessions({ employeeId: empId }),
        service.listWorkRecords({ employeeId: empId }),
        service.listScreenshots({ employeeId: empId }),
      ]);
      res.json({
        employee: {
          employee_id: empId,
          name: req.employee.name,
          role: req.employee.role || '',
        },
        policy,
        sessions: sessions.slice(0, 30),
        work_records: work_records.slice(0, 30),
        screenshots: screenshots.slice(0, 50),
      });
    })
  );

  return router;
}
