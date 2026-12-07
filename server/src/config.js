import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const DEFAULT_POLICY = {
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

function loadDotenvCandidates() {
  const candidates = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(__dirname, '..', '.env'),
    path.resolve(__dirname, '..', '..', '.env'),
    '/opt/tripoly/.env',
  ];
  for (const envPath of candidates) {
    if (fs.existsSync(envPath) && fs.statSync(envPath).isFile()) {
      dotenv.config({ path: envPath, override: false });
      break;
    }
  }
}

export function loadServerConfig() {
  loadDotenvCandidates();

  const storageRoot = path.resolve(
    process.env.TRIPOLY_SERVER_STORAGE || './tripoly_server_data'
  );
  fs.mkdirSync(storageRoot, { recursive: true });

  const secretFile = path.join(storageRoot, '.jwt_secret');
  let secretKey = (process.env.TRIPOLY_SECRET_KEY || '').trim();
  if (!secretKey) {
    if (fs.existsSync(secretFile)) {
      secretKey = fs.readFileSync(secretFile, 'utf8').trim();
    } else {
      secretKey = crypto.randomBytes(32).toString('hex');
      fs.writeFileSync(secretFile, secretKey, 'utf8');
    }
  }

  return {
    mongoUri: process.env.TRIPOLY_MONGO_URI || 'mongodb://127.0.0.1:27017',
    mongoDb: process.env.TRIPOLY_MONGO_DB || 'tripoly',
    secretKey,
    storageRoot,
    host: process.env.HOST || '127.0.0.1',
    port: Number(process.env.PORT || 8000),
    adminTokenTtlSeconds: 86400 * 7,
  };
}
