import { createApp } from './app.js';
import { loadServerConfig } from './config.js';
import { MongoDatabase } from './db.js';
import { TripolyService } from './service.js';

async function main() {
  const cfg = loadServerConfig();
  const db = new MongoDatabase(cfg.mongoUri, cfg.mongoDb);
  await db.connect();

  const service = new TripolyService(db, cfg.storageRoot, cfg.secretKey, cfg.adminTokenTtlSeconds);
  await service.init();

  const app = createApp(service);
  const server = app.listen(cfg.port, cfg.host, () => {
    console.log(`TRIPOLY Express API listening on http://${cfg.host}:${cfg.port} (DB: ${cfg.mongoDb})`);
  });

  const shutdown = async () => {
    server.close(async () => {
      await db.close();
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('Failed to start TRIPOLY server:', err);
  process.exit(1);
});
