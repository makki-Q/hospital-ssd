-- Global Hospitals database backup (2026-11-29T13:08:18.061Z)
-- Global Hospitals - database setup script (SQLite). Safe to run more than once.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT    NOT NULL,
  email         TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT    NOT NULL,                       -- bcrypt hash, never the password
  role          TEXT    NOT NULL CHECK (role IN ('patient', 'doctor')),
  token_version INTEGER NOT NULL DEFAULT 0,             -- bumped on password change to revoke old JWTs
  created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS doctors (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id   INTEGER NOT NULL UNIQUE REFERENCES users(id),
  specialty TEXT    NOT NULL,
  fee       INTEGER NOT NULL CHECK (fee > 0)
);

-- Module 1 (Patient Registration and Records)
CREATE TABLE IF NOT EXISTS patients (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id       INTEGER UNIQUE REFERENCES users(id),    -- set only for patients who can log in
  name          TEXT    NOT NULL CHECK (length(name) BETWEEN 3 AND 60),
  age           INTEGER NOT NULL CHECK (age BETWEEN 0 AND 120),
  phone         TEXT    NOT NULL CHECK (length(phone) = 11),
  department    TEXT    NOT NULL,
  reason        TEXT    NOT NULL CHECK (length(reason) BETWEEN 5 AND 120),
  document      TEXT,                                   -- original file name of the supporting document
  document_file TEXT,                                   -- random stored file name in backend/uploads (never user input)
  document_type TEXT CHECK (document_type IS NULL OR document_type IN ('application/pdf', 'image/jpeg', 'image/png')),
  document_size INTEGER CHECK (document_size IS NULL OR document_size BETWEEN 1 AND 2097152),
  registered_by INTEGER REFERENCES users(id),
  created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_patients_phone_name ON patients (phone, name COLLATE NOCASE);

-- Module 2 (Appointments and Prescriptions)
CREATE TABLE IF NOT EXISTS appointments (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  patient_id INTEGER NOT NULL REFERENCES patients(id),
  doctor_id  INTEGER NOT NULL REFERENCES doctors(id),
  appt_date  TEXT    NOT NULL,
  appt_time  TEXT    NOT NULL,
  fee        INTEGER NOT NULL CHECK (fee > 0),
  status     TEXT    NOT NULL DEFAULT 'Active'
             CHECK (status IN ('Active', 'Completed', 'Cancelled by patient', 'Cancelled by doctor')),
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_active_slot ON appointments (doctor_id, appt_date, appt_time) WHERE status = 'Active';
CREATE INDEX IF NOT EXISTS ix_appt_patient ON appointments (patient_id);
CREATE INDEX IF NOT EXISTS ix_appt_doctor  ON appointments (doctor_id);

CREATE TABLE IF NOT EXISTS prescriptions (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  appointment_id INTEGER NOT NULL UNIQUE REFERENCES appointments(id),
  medicine       TEXT    NOT NULL CHECK (length(medicine) BETWEEN 3 AND 80),
  instructions   TEXT    NOT NULL CHECK (length(instructions) BETWEEN 10 AND 240),
  written_by     INTEGER NOT NULL REFERENCES doctors(id),
  written_on     TEXT    NOT NULL
);

BEGIN TRANSACTION;
INSERT INTO users (id, name, email, password_hash, role, token_version, created_at) VALUES (1, 'Dr. Leena Joseph', 'leena.joseph@doctor.demo', '$2b$12$14x7GsqIw8n498DTv.fr4ejntPymZDhQwV72.A1EwZUHVsFW4uhr.', 'doctor', 0, '2026-11-29 13:08:16');
INSERT INTO users (id, name, email, password_hash, role, token_version, created_at) VALUES (2, 'Dr. Maya Patel', 'maya.patel@doctor.demo', '$2b$12$14x7GsqIw8n498DTv.fr4ejntPymZDhQwV72.A1EwZUHVsFW4uhr.', 'doctor', 0, '2026-11-29 13:08:16');
INSERT INTO users (id, name, email, password_hash, role, token_version, created_at) VALUES (3, 'Dr. Arun Rao', 'arun.rao@doctor.demo', '$2b$12$14x7GsqIw8n498DTv.fr4ejntPymZDhQwV72.A1EwZUHVsFW4uhr.', 'doctor', 0, '2026-11-29 13:08:16');
INSERT INTO users (id, name, email, password_hash, role, token_version, created_at) VALUES (4, 'Dr. Farah Khan', 'farah.khan@doctor.demo', '$2b$12$14x7GsqIw8n498DTv.fr4ejntPymZDhQwV72.A1EwZUHVsFW4uhr.', 'doctor', 0, '2026-11-29 13:08:16');
INSERT INTO users (id, name, email, password_hash, role, token_version, created_at) VALUES (5, 'Ali Raza', 'ali.raza@patient.demo', '$2b$12$0qm1K29zx7QiwXXXRaE5ge5zABZ5bYOuAAd0UbTX34aojJF.OfUFK', 'patient', 0, '2026-11-29 13:08:16');
INSERT INTO doctors (id, user_id, specialty, fee) VALUES (1, 1, 'General Medicine', 500);
INSERT INTO doctors (id, user_id, specialty, fee) VALUES (2, 2, 'Cardiology', 700);
INSERT INTO doctors (id, user_id, specialty, fee) VALUES (3, 3, 'Cardiology', 650);
INSERT INTO doctors (id, user_id, specialty, fee) VALUES (4, 4, 'Pediatrics', 550);
INSERT INTO patients (id, user_id, name, age, phone, department, reason, document, document_file, document_type, document_size, registered_by, created_at) VALUES (1, NULL, 'Ayesha Malik', 34, '03001234567', 'Cardiology', 'Chest discomfort follow-up', NULL, NULL, NULL, NULL, 1, '2026-10-01');
INSERT INTO patients (id, user_id, name, age, phone, department, reason, document, document_file, document_type, document_size, registered_by, created_at) VALUES (2, NULL, 'Hassan Raza', 8, '03111234567', 'Pediatrics', 'Seasonal fever', NULL, NULL, NULL, NULL, 1, '2026-10-03');
INSERT INTO patients (id, user_id, name, age, phone, department, reason, document, document_file, document_type, document_size, registered_by, created_at) VALUES (3, NULL, 'Sana Iqbal', 52, '03211234567', 'General Medicine', 'Routine check-up', NULL, NULL, NULL, NULL, 1, '2026-10-05');
INSERT INTO patients (id, user_id, name, age, phone, department, reason, document, document_file, document_type, document_size, registered_by, created_at) VALUES (4, 5, 'Ali Raza', 41, '03001234568', 'General Medicine', 'Registered through the patient portal', NULL, NULL, NULL, NULL, 1, '2026-10-06');
INSERT INTO patients (id, user_id, name, age, phone, department, reason, document, document_file, document_type, document_size, registered_by, created_at) VALUES (5, NULL, 'Hina Malik', 29, '03217654321', 'Cardiology', 'Palpitations review', NULL, NULL, NULL, NULL, 1, '2026-10-07');
INSERT INTO patients (id, user_id, name, age, phone, department, reason, document, document_file, document_type, document_size, registered_by, created_at) VALUES (6, NULL, 'Usman Tariq', 47, '03335550198', 'General Medicine', 'Blood pressure check', NULL, NULL, NULL, NULL, 1, '2026-10-08');
INSERT INTO appointments (id, patient_id, doctor_id, appt_date, appt_time, fee, status, created_at) VALUES (1, 5, 1, '2026-11-30', '10:00 AM', 500, 'Active', '2026-11-29 13:08:16');
INSERT INTO appointments (id, patient_id, doctor_id, appt_date, appt_time, fee, status, created_at) VALUES (2, 6, 1, '2026-12-01', '12:00 PM', 500, 'Active', '2026-11-29 13:08:16');
INSERT INTO appointments (id, patient_id, doctor_id, appt_date, appt_time, fee, status, created_at) VALUES (3, 5, 2, '2026-12-02', '8:00 AM', 700, 'Active', '2026-11-29 13:08:16');
INSERT INTO appointments (id, patient_id, doctor_id, appt_date, appt_time, fee, status, created_at) VALUES (4, 4, 1, '2026-11-23', '2:00 PM', 500, 'Completed', '2026-11-29 13:08:16');
INSERT INTO prescriptions (id, appointment_id, medicine, instructions, written_by, written_on) VALUES (1, 4, 'Paracetamol 500 mg', 'One tablet twice daily after meals for 3 days.', 1, '2026-11-23');
COMMIT;
