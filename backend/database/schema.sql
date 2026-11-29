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
