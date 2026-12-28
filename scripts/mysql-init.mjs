// Verify the MySQL connection and create the database + tables if missing.
// Usage: npm run mysql:init   (set MYSQL_* in .env.local first — see .env.example)
import { pingDb } from '../api/db-client.js';

try {
  const r = await pingDb();
  console.log(`MySQL OK — database "${r.database}" ready at ${r.user}@${r.host}:${r.port} (tables created if missing)`);
  process.exit(0);
} catch (e) {
  console.error('MySQL connection failed:', e.message);
  console.error('Check MYSQL_HOST / MYSQL_PORT / MYSQL_USER / MYSQL_PASSWORD in .env.local, and that the MySQL service is running.');
  process.exit(1);
}
