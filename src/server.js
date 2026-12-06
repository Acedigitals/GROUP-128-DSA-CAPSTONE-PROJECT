import { createServer } from 'node:http';
import { createApp } from './http/app.js';
import { port } from './config.js';
import { createDatabase } from './db/connection.js';
import { createSqliteRepository } from './repositories/sqlite.js';
import { createServices } from './services/index.js';

if (typeof process.env.JWT_SECRET !== 'string' || process.env.JWT_SECRET.length < 32) {
  throw new Error('Set JWT_SECRET to a secret of at least 32 characters before starting the server');
}

const database = createDatabase();
const repository = createSqliteRepository(database);
const services = createServices(repository);
const server = createServer(createApp({ repository, services }));
const maintenanceTimer = setInterval(() => {
  services.maintenance.run().catch((error) => {
    console.error('Scheduled maintenance failed:', error);
  });
}, 30_000);
maintenanceTimer.unref();

server.listen(port, () => {
  console.log(`Event Ticketing server listening on port ${port}`);
});

process.on('SIGINT', () => {
  clearInterval(maintenanceTimer);
  database.close();
  server.close(() => process.exit(0));
});
