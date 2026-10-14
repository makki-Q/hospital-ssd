# Global Hospitals Public Prototype

A static, browser-only, role-based prototype of the Global Hospitals Hospital Management System (Activities 1-4). It does not connect to the PHP/MySQL system and contains no real accounts or health information.

**Group:** M. Makki (22F-3631), Ali Anjum (22F-3734)

## Live demo

https://makki-q.github.io/hospital-ssd/

GitHub Pages publishes this site from the `main` branch at the repository root.

## Demo accounts (fictional)

| Role    | Name             | Email                      | Password      | Opens               |
|---------|------------------|----------------------------|---------------|---------------------|
| Patient | Ali Raza         | `ali.raza@patient.demo`    | `Patient@123` | `appointments.html` |
| Doctor  | Dr. Leena Joseph | `leena.joseph@doctor.demo` | `Doctor@123`  | `doctor.html`       |

The JavaScript stores only salted SHA-256 hashes of these passwords, not the passwords themselves.

## What was built in each activity

| Activity | What it added | Where |
|----------|---------------|-------|
| 1 | Static prototype: home, login, appointment booking with doctor/fee selection and date validation | `index.html`, `login.html`, `appointments.html` |
| 2 | Real demo login, Patient and Doctor roles, permission table, Access Denied page, prescriptions, phone masking, log out and 15-minute timeout | `prototype.js`, `doctor.html`, `docs/ACTIVITY-2-REPORT.md` |
| 3 | Module 1 **Patient Registration** and Module 2 **Patient Records**, integrated as doctor-only pages | `register.html`, `records.html`, `modules.js`, `docs/ACTIVITY-3-REPORT.html/.pdf` |
| 4 | Dependency matrix and failure analysis; the proposed failure handling (safe storage with fallback and warning) is implemented | `prototype.js` (`readJSON`/`writeJSON`), `docs/ACTIVITY-4-REPORT.html/.pdf` |

Screenshots of every module are in `docs/screenshots/`.

## What each role can do

- **Patient:** book an appointment, view own appointments, cancel own appointment, view own prescriptions, view own details (full contact number).
- **Doctor:** view assigned appointments, search a patient by contact number, write a prescription (doctor only), cancel an assigned appointment, **register a patient** (Module 1), **search patient records** (Module 2). Patient contact numbers are masked.

Opening the other role's page shows **Access Denied**. Calling `GlobalHospitalsDemo.writePrescription('A-1001', 'x', 'y')` from the browser console as a patient is also refused.

## Pages

- `index.html`: home
- `login.html`: sign-in for both roles
- `appointments.html`: patient dashboard
- `doctor.html`: doctor dashboard
- `register.html`: Module 1, Patient Registration (doctor only)
- `records.html`: Module 2, Patient Records (doctor only)
- `prototype.js`: demo users, login, role checks, dashboards, safe storage, log out
- `modules.js`: Activity 3 modules
- `styles.css`: styles

## Local test

Open `index.html` directly in a browser (no internet or server needed), or serve the folder from XAMPP/localhost. Sign-in uses the browser's Web Crypto API, which works on `https://`, `localhost`, and local files.

Demo records are kept in `sessionStorage`. They survive log out / log in within the same tab, so a booking made by the patient appears on the doctor's dashboard and a registered patient appears on the Records page. They disappear when the tab is closed.

### Demo script (about 5 minutes)

1. Open `index.html` and click **Sign in**. Try a wrong password: "Invalid email or password."
2. Sign in as the **patient**. Book an appointment, cancel it, and read the prescription.
3. Type `register.html` in the address bar: **Access Denied** (patients cannot use the staff modules). Log out.
4. Sign in as the **doctor**. Use **Register patient** in the menu: submit the empty form (error), then register a patient (PT-1004), then register the same patient again (duplicate rejected).
5. Open **Patient records**: the new patient is listed. Search `PT-1002`, filter by Cardiology, click **View details** (phone is masked), click **Clear**.
6. Activity 4 failure test: open the browser console (F12) on the Records page, run
   `sessionStorage.setItem('global-hospitals-demo-patients', '{corrupted')`, and reload. The page still works and shows a storage warning instead of crashing.

## Safety

These checks run in the browser and can be bypassed by anyone who edits the JavaScript. They demonstrate the design; real enforcement belongs on the PHP server. This repository should contain only the static prototype files. Do not upload the parent PHP project, SQL dump, database credentials, real patient records, or real login details.
