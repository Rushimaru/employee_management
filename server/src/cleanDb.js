import fs from 'node:fs';
import { loadServerConfig } from './config.js';
import { MongoDatabase } from './db.js';

export async function cleanDatabaseAndStorage({ db, storageRoot }) {
  const collections = [
    ['employees', db.employees],
    ['settings', db.settings],
    ['admin_auth', db.adminAuth],
    ['sessions', db.sessions],
    ['activity_daily', db.activityDaily],
    ['work_records', db.workRecords],
    ['work_screenshots', db.workScreenshots],
  ];

  const counts = {};
  for (const [name, col] of collections) {
    const res = await col.deleteMany({});
    counts[name] = res?.deletedCount ?? 0;
  }

  if (storageRoot && fs.existsSync(storageRoot)) {
    fs.rmSync(storageRoot, { recursive: true, force: true });
    fs.mkdirSync(storageRoot, { recursive: true });
  }

  return counts;
}

if (process.argv[1] && (import.meta.url === `file://${process.argv[1].replace(/\\/g, '/')}` || process.argv[1].endsWith('cleanDb.js'))) {
  const cfg = loadServerConfig();
  const db = new MongoDatabase(cfg.mongoUri, cfg.mongoDb);
  try {
    await db.connect();
    const counts = await cleanDatabaseAndStorage({ db, storageRoot: cfg.storageRoot });
    console.log(`Cleared database "${cfg.mongoDb}" and storage "${cfg.storageRoot}":`, counts);
  } finally {
    await db.close().catch(() => {});
  }
}
