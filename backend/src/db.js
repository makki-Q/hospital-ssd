const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');

const schemaFile = path.join(__dirname, '..', 'database', 'schema.sql');

function openDatabase(dbPath, bcryptRounds) {
  if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(fs.readFileSync(schemaFile, 'utf8'));
  migrate(db);
  if (db.prepare('SELECT COUNT(*) AS n FROM users').get().n === 0) seed(db, bcryptRounds);
  return db;
}

// Databases created before the final activity lack the upload columns; add them in place (data is kept).
function migrate(db) {
  const have = db.prepare('PRAGMA table_info(patients)').all().map((c) => c.name);
  const add = {
    document_file: 'TEXT',
    document_type: "TEXT CHECK (document_type IS NULL OR document_type IN ('application/pdf', 'image/jpeg', 'image/png'))",
    document_size: 'INTEGER CHECK (document_size IS NULL OR document_size BETWEEN 1 AND 2097152)'
  };
  for (const [column, type] of Object.entries(add)) {
    if (have.indexOf(column) === -1) db.exec('ALTER TABLE patients ADD COLUMN ' + column + ' ' + type);
  }
}

function dateOffset(days) {
  const d = new Date(Date.now() + days * 86400000);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

// Fictional demo data. Passwords are hashed with bcrypt before they reach the database.
function seed(db, rounds) {
  const hash = (pw) => bcrypt.hashSync(pw, rounds);
  const addUser = db.prepare('INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)');
  const addDoctor = db.prepare('INSERT INTO doctors (user_id, specialty, fee) VALUES (?, ?, ?)');
  const addPatient = db.prepare(
    'INSERT INTO patients (user_id, name, age, phone, department, reason, registered_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  const addAppt = db.prepare(
    'INSERT INTO appointments (patient_id, doctor_id, appt_date, appt_time, fee, status) VALUES (?, ?, ?, ?, ?, ?)');

  db.transaction(() => {
    const doctorHash = hash('Doctor@123');
    const doctors = [
      ['Dr. Leena Joseph', 'leena.joseph@doctor.demo', 'General Medicine', 500],
      ['Dr. Maya Patel', 'maya.patel@doctor.demo', 'Cardiology', 700],
      ['Dr. Arun Rao', 'arun.rao@doctor.demo', 'Cardiology', 650],
      ['Dr. Farah Khan', 'farah.khan@doctor.demo', 'Pediatrics', 550]
    ];
    const doctorIds = doctors.map(([name, email, specialty, fee]) => {
      const userId = addUser.run(name, email, doctorHash, 'doctor').lastInsertRowid;
      return addDoctor.run(userId, specialty, fee).lastInsertRowid;
    });
    const aliUser = addUser.run('Ali Raza', 'ali.raza@patient.demo', hash('Patient@123'), 'patient').lastInsertRowid;

    addPatient.run(null, 'Ayesha Malik', 34, '03001234567', 'Cardiology', 'Chest discomfort follow-up', 1, '2026-10-01');
    addPatient.run(null, 'Hassan Raza', 8, '03111234567', 'Pediatrics', 'Seasonal fever', 1, '2026-10-03');
    addPatient.run(null, 'Sana Iqbal', 52, '03211234567', 'General Medicine', 'Routine check-up', 1, '2026-10-05');
    addPatient.run(aliUser, 'Ali Raza', 41, '03001234568', 'General Medicine', 'Registered through the patient portal', 1, '2026-10-06');
    addPatient.run(null, 'Hina Malik', 29, '03217654321', 'Cardiology', 'Palpitations review', 1, '2026-10-07');
    addPatient.run(null, 'Usman Tariq', 47, '03335550198', 'General Medicine', 'Blood pressure check', 1, '2026-10-08');

    const [leena, maya] = doctorIds;
    addAppt.run(5, leena, dateOffset(1), '10:00 AM', 500, 'Active');
    addAppt.run(6, leena, dateOffset(2), '12:00 PM', 500, 'Active');
    addAppt.run(5, maya, dateOffset(3), '8:00 AM', 700, 'Active');
    const done = addAppt.run(4, leena, dateOffset(-6), '2:00 PM', 500, 'Completed').lastInsertRowid;
    db.prepare('INSERT INTO prescriptions (appointment_id, medicine, instructions, written_by, written_on) VALUES (?, ?, ?, ?, ?)')
      .run(done, 'Paracetamol 500 mg', 'One tablet twice daily after meals for 3 days.', leena, dateOffset(-6));
  })();
}

module.exports = { openDatabase, dateOffset };
