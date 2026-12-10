import cors from 'cors';
import express from 'express';
import { createAdminRouter } from './routes/admin.js';
import { asyncHandler, createEmployeeRouter } from './routes/employee.js';
import { getStudioTimeZone } from './security.js';
import { HttpError } from './service.js';

export function createApp(service) {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '10mb' }));

  app.get(
    '/health',
    asyncHandler(async (_req, res) => {
      res.json({
        status: 'ok',
        admin_configured: await service.isAdminConfigured(),
        server_now_ms: Date.now(),
        studio_timezone: getStudioTimeZone(),
      });
    })
  );

  app.use('/api/employee', createEmployeeRouter(service));
  app.use('/api/admin', createAdminRouter(service));

  app.use((err, _req, res, _next) => {
    if (err instanceof HttpError) {
      return res.status(err.status).json({ detail: err.message });
    }
    if (err?.name === 'MulterError') {
      return res.status(400).json({ detail: err.message });
    }
    console.error('[TRIPOLY API ERROR]', err);
    return res.status(500).json({ detail: 'Internal server error.' });
  });

  return app;
}
