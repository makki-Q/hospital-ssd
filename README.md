# Global Hospitals Public Prototype

A static, browser-only, role-based prototype of the Global Hospitals Hospital Management System. It does not connect to the PHP/MySQL system and contains no real accounts or health information.

## Live demo

https://makki-q.github.io/hospital-ssd/

GitHub Pages publishes this site from the `main` branch at the repository root.

## Demo accounts (fictional)

| Role    | Name             | Email                      | Password     | Opens              |
|---------|------------------|----------------------------|--------------|--------------------|
| Patient | Ali Raza         | `ali.raza@patient.demo`    | `Patient@123`| `appointments.html`|
| Doctor  | Dr. Leena Joseph | `leena.joseph@doctor.demo` | `Doctor@123` | `doctor.html`      |

The JavaScript stores only salted SHA-256 hashes of these passwords, not the passwords themselves.

## What each role can do

- **Patient:** book an appointment, view own appointments, cancel own appointment, view own prescriptions, view own details (full contact number).
- **Doctor:** view assigned appointments, search a patient by contact number, write a prescription (doctor only), cancel an assigned appointment. Patient contact numbers are masked.

Opening the other role's page shows **Access Denied**. Calling `GlobalHospitalsDemo.writePrescription('A-1001', 'x', 'y')` from the browser console as a patient is also refused.

## Pages

- `index.html`: home
- `login.html`: sign-in for both roles
- `appointments.html`: patient dashboard
- `doctor.html`: doctor dashboard
- `prototype.js`: demo users, login, role checks, dashboards, logout
- `styles.css`: styles

## Local test

Open `index.html` directly in a browser (no internet or server needed), or serve the folder from XAMPP/localhost. Sign-in uses the browser's Web Crypto API, which works on `https://`, `localhost`, and local files.

Demo records are kept in `sessionStorage`. They survive log out / log in within the same tab, so a booking made by the patient appears on the doctor's dashboard, and they disappear when the tab is closed. Sessions expire after 15 minutes of inactivity.

## Safety

These checks run in the browser and can be bypassed by anyone who edits the JavaScript. They demonstrate the design; real enforcement belongs on the PHP server. This repository should contain only the static prototype files. Do not upload the parent PHP project, SQL dump, database credentials, real patient records, or real login details.
