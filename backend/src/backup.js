// npm run backup   writes database/hospital-backup.sql (schema + data as INSERT statements).
const fs = require('fs');
const path = require('path');
const config = require('./config');
const { openDatabase } = require('./db');

const db = openDatabase(config.dbPath, config.bcryptRounds);
const q = (v) => (v === null ? 'NULL' : typeof v === 'number' ? String(v) : "'" + String(v).replace(/'/g, "''") + "'");
let out = '-- Global Hospitals database backup (' + new Date().toISOString() + ')\n';
out += fs.readFileSync(path.join(__dirname, '..', 'database', 'schema.sql'), 'utf8') + '\nBEGIN TRANSACTION;\n';
for (const t of ['users', 'doctors', 'patients', 'appointments', 'prescriptions']) {
  for (const row of db.prepare('SELECT * FROM ' + t).all()) {
    const cols = Object.keys(row);
    out += 'INSERT INTO ' + t + ' (' + cols.join(', ') + ') VALUES (' + cols.map((c) => q(row[c])).join(', ') + ');\n';
  }
}
out += 'COMMIT;\n';
const file = path.join(__dirname, '..', 'database', 'hospital-backup.sql');
fs.writeFileSync(file, out);
console.log('Backup written to', file);
