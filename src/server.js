import { createServer } from 'node:http';
import { createApp } from './http/app.js';
import { port } from './config.js';
import { createDatabase } from './db/connection.js';
import { createSqliteRepository } from './repositories/sqlite.js';
import { createServices } from './services/index.js';

const tokenSecret = process.env.JWT_SECRET;
const ticketTokenSecret = process.env.TICKET_TOKEN_SECRET;
if (typeof tokenSecret !== 'string' || tokenSecret.length < 32) {
  throw new Error('Set JWT_SECRET to a secret of at least 32 characters before starting the server');
}
if (typeof ticketTokenSecret !== 'string' || ticketTokenSecret.length < 32) {
  throw new Error('Set TICKET_TOKEN_SECRET to a secret of at least 32 characters before starting the server');
}
if (tokenSecret === ticketTokenSecret) {
  throw new Error('TICKET_TOKEN_SECRET must be different from JWT_SECRET');
}

const database = createDatabase();
const repository = createSqliteRepository(database);
const services = createServices(repository, { ticketTokenSecret });
const server = createServer(createApp({ repository, services, tokenSecret, ticketTokenSecret }));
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
