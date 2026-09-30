# Global Hospitals Public Prototype

This is a static, browser-only patient appointment prototype. It does not connect to the PHP/MySQL system or store real account or health information. Use made-up demo credentials only.

## Live demo

https://makki-q.github.io/hospital-ssd/

GitHub Pages publishes this site from the `main` branch at the repository root. The first deployment may take a few minutes; check the Actions tab for `pages build and deployment`.

## Interactions

- Demo patient sign-in and sign-out
- Password show/hide
- Department-based doctor filtering and fee display
- Future-date validation and session-only appointment requests

## Safety

This repository should contain only the static prototype files. Do not upload the parent PHP project, SQL dump, database credentials, real patient records, or real login details.# Global Hospitals Public Prototype

This folder is a static, browser-only version of the patient prototype for free hosting on GitHub Pages. It is intentionally separate from the PHP/MySQL project. It contains no database export, patient records, backend code, or real authentication.

## Local test

Open `index.html` in a browser, or visit `http://localhost/Hospital-Management-System-master/public-prototype/` while XAMPP is running.

Use a made-up email and a password of at least six characters on the demo login page. The appointment request is stored only in the current browser tab and disappears when that tab is closed. Do not enter real credentials or health information.

## Publish free with GitHub Pages

1. Sign in to GitHub and create a new **public** repository named `global-hospitals-prototype`.
2. Upload only the files inside this `public-prototype` folder: `index.html`, `login.html`, `appointments.html`, `styles.css`, `prototype.js`, and `hospital.jpg`. Do not upload the parent Hospital Management System folder or its PHP files, SQL dump, or database credentials.
3. Commit the files to the repository's `main` branch at the repository root.
4. Open the repository's **Settings**, then **Pages**. Under **Build and deployment**, choose **Deploy from a branch**, select `main` and `/(root)`, then save.
5. Wait for the Pages deployment to finish. The public address will be `https://YOUR-GITHUB-USERNAME.github.io/global-hospitals-prototype/`.
6. Open the public address in a private/incognito window and test Home, Patient login, password visibility, appointment specialty/doctor/fee selection, date validation, booking confirmation, and sign-out.
7. Put the resulting public address in `ACTIVITY-1-REPORT.md` in the original project. Keep the report's demo-only/security notes; this static site does not connect to the PHP/MySQL system.
