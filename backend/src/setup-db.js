// npm run setup-db [-- --reset]   creates the tables (database/schema.sql) and the demo data.
const fs = require('fs');
const config = require('./config');
const { openDatabase } = require('./db');

if (process.argv.includes('--reset')) {
  for (const suffix of ['', '-wal', '-shm']) if (fs.existsSync(config.dbPath + suffix)) fs.unlinkSync(config.dbPath + suffix);
  console.log('Existing database removed.');
}
const db = openDatabase(config.dbPath, config.bcryptRounds);
for (const t of ['users', 'doctors', 'patients', 'appointments', 'prescriptions']) {
  console.log(t.padEnd(14), db.prepare('SELECT COUNT(*) AS n FROM ' + t).get().n, 'rows');
}
console.log('Database ready:', config.dbPath);
