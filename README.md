# Global Hospitals - Hospital Management System (SSD Activities 1-8)

A role-based hospital web application: HTML/CSS/JavaScript front end, Node.js + Express backend, SQLite database,
bcrypt password hashing, JWT authentication and role-based authorization.

Group: M. Makki (22F-3631) and Ali Anjum (22F-3734).

**Final Activity 8** completed both modules (patient sign-up, record edit/delete, real document upload and download,
appointment rescheduling), then tested the integrated application and fixed the weaknesses found.
See `docs/FINAL-ACTIVITY-8-REPORT.pdf` and `docs/UPDATED-ACTIVITIES-1-7.pdf`.

## Run it

```
cd backend
npm install
npm start               # http://127.0.0.1:3000 (creates the database and demo data on first start)
```

Open **http://127.0.0.1:3000**. The backend serves the `frontend/` folder, so the pages and the API share one origin.
Opening the HTML files directly from disk will not work because the pages need the API.

| Command | What it does |
|---------|--------------|
| `npm test` | 26 automated API tests on a temporary in-memory database |
| `npm run security-check` | 22 security test cases (Part B) with expected and actual results |
| `npm run setup-db` | Creates the tables (`database/schema.sql`), migrates an older database in place, adds demo data if empty |
| `npm run setup-db -- --reset` | Deletes and re-creates the database (fresh demo data, appointment dates relative to today) |
| `npm run backup` | Rewrites `database/hospital-backup.sql` (schema + data as SQL) |

Node.js 20 or newer. `better-sqlite3` is pinned to 12.11.1, which ships prebuilt binaries for Node 20-26
(version 13 needs Visual Studio C++ build tools on Windows).

Configuration (environment variables, all optional): `PORT`, `HOST`, `DB_PATH`, `UPLOAD_DIR`, `JWT_SECRET`, `BCRYPT_ROUNDS`.
If `JWT_SECRET` is not set, a random secret is generated on first start and kept in `backend/data/.jwt-secret` (not in source control).

## Online demo

- Front end (GitHub Pages): https://makki-q.github.io/hospital-ssd/
- API (Vercel, deployed from the `backend/` folder of this repository): https://global-hospitals-api.vercel.app

GitHub Pages can only host static files, so the pages served from `github.io` call the backend on Vercel
(`frontend/config.js`); run locally, they use the same-origin API. The backend accepts cross-origin requests only from
`https://makki-q.github.io` (`CORS_ORIGINS`). On Vercel the database lives in `/tmp` (`backend/api/index.js`), so the
online demo starts with fresh demo data and resets when the server instance is recycled; the first request after a
quiet period can take a few seconds.

## Demo accounts (fictional)

| Role | Email | Password |
|------|-------|----------|
| Patient | ali.raza@patient.demo | Patient@123 |
| Doctor | leena.joseph@doctor.demo | Doctor@123 |
| Doctor | maya.patel@doctor.demo, arun.rao@doctor.demo, farah.khan@doctor.demo | Doctor@123 |

New patients can create their own account on `signup.html`. Doctor accounts are created by the hospital (seed data).

## Modules (group work)

| Module | Member | Front end | Backend |
|--------|--------|-----------|---------|
| 1. Patient Registration and Patient Records | M. Makki | `signup.html`, `register.html`, `records.html`, `modules.js` | `routes/patients.js`, `POST /api/auth/register` |
| 2. Appointments and Prescriptions | Ali Anjum | `appointments.html`, `doctor.html`, `prototype.js` | `routes/appointments.js` |

Shared: `routes/auth.js`, JWT middleware, rate limiter, validation, database, `api.js`, `security.js`.

## API summary

| Method and path | Who | Purpose |
|-----------------|-----|---------|
| POST `/api/auth/login` | public | Verify credentials, return a signed JWT |
| POST `/api/auth/register` | public | Patient self-registration (account + linked patient record) |
| GET `/api/auth/me` | signed in | Current user (and own patient profile) |
| POST `/api/auth/logout` | signed in | Revoke the token on the server |
| POST `/api/auth/change-password` | signed in | Change password (current password, strength, 72-byte limit; revokes old tokens) |
| GET `/api/doctors` | signed in | Doctors, departments and fees |
| GET `/api/patients?q=&department=` | doctor | Search patient records |
| POST `/api/patients` | doctor | Register a patient |
| GET / PUT `/api/patients/:id` | doctor | Read / update one record |
| DELETE `/api/patients/:id` | registering doctor | Delete a record that has no appointments and no portal account |
| POST / GET `/api/patients/:id/document` | doctor | Upload (PDF/JPG/PNG, max 2 MB, content checked) / download the supporting document |
| GET `/api/appointments` | patient / doctor | Own appointments (patient) or assigned appointments (doctor) |
| POST `/api/appointments` | patient | Book (today to 180 days ahead; no double-booking) |
| PATCH `/api/appointments/:id/reschedule` | owning patient | Move an upcoming appointment |
| PATCH `/api/appointments/:id/cancel` | owning patient (upcoming only) / assigned doctor | Cancel |
| POST `/api/appointments/:id/prescription` | assigned doctor | Write a prescription |
| GET `/api/appointments/search?phone=` | doctor | Find a patient who has an appointment with the doctor |

Protected endpoints need the header `Authorization: Bearer <token>`.

## Security controls

- bcrypt (cost 12) password hashes; passwords over 72 bytes are refused (bcrypt would silently ignore the rest).
- Login errors never reveal whether an email exists. Rate limits: 5 failed logins per account and address, 20 per address
  (password spraying), 5 wrong current passwords per user (stolen-token guessing), 5 sign-ups per address per hour.
- JWT (HS256, 30 minutes). Missing, malformed, expired, re-signed, tampered and `alg: none` tokens get 401.
  The role is read from the database, not trusted from the token. Logout and password change revoke old tokens.
- Role checks on every route plus ownership checks (own appointments only, assigned doctor only, registering doctor for delete).
- Server-side validation of every field (types, lengths, formats, allowed values, real dates in a 180-day window);
  all SQL uses bound parameters.
- Uploads: declared type, extension and first bytes must agree; 2 MB limit; random server-side file names in
  `backend/uploads` (outside the web root); downloads only through the authenticated API, always as attachments.
- Generic JSON errors (no stack traces or SQL), `Cache-Control: no-store` on API replies, helmet headers with a CSP.
- Phone numbers are masked for doctors; output is rendered with `textContent` only. The only item in browser storage is the session JWT.

## Known limits

- The JWT lives in `sessionStorage`, so an XSS bug would expose it (mitigated by the CSP and `textContent` rendering).
  An `httpOnly` cookie plus CSRF protection would be the next step.
- SQLite and in-memory rate limiters suit a single-server demo, not production. Serve over HTTPS in real use.
- Uploaded files are not scanned for malware (only type, content signature and size are checked).

## Project layout

```
backend/   src/ (server, routes, middleware, validation, db)  database/ (schema.sql, hospital-backup.sql)
           data/hospital.db  uploads/ (created on first upload)  test/ (api.test.js, security-check.js)
frontend/  HTML pages, styles.css, api.js, security.js, prototype.js, modules.js, password_strength_helper.js (unchanged)
docs/      activity reports; docs/a8 = final activity screenshots and docs/a8/evidence = test outputs
```
