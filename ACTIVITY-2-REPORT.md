# Development Activity 2 Report: Role-Based Functional Prototype

**Project Name:** Global Hospitals - Hospital Management System
**Group Members:** M. MAKKI (22F-3631), ALI ANJUM (22F-3734)
**Live/Local Project:** https://makki-q.github.io/hospital-ssd/ (local: open `index.html` from the project folder)

This activity continues the Activity 1 static prototype (`index.html`, `login.html`, `appointments.html`, `prototype.js`, `styles.css`). One new page was added: `doctor.html`.

---

## Part 1: Selected User Roles

**Role 1:** Patient
**Role 2:** Doctor

These are two of the roles identified in the project proposal. A patient manages their own care; a doctor manages the appointments booked with them and treats those patients.

## Part 2: Role Functions

| Role    | Functions |
|---------|-----------|
| Patient | 1. Book an appointment (department, doctor, date, time; fee shown automatically)<br>2. View my appointments<br>3. Cancel my own appointment<br>4. View my prescriptions<br>5. View my details (including my full contact number) |
| Doctor  | 1. View assigned appointments (only appointments booked with this doctor)<br>2. Search a patient by contact number<br>3. Write a prescription<br>4. Cancel an assigned appointment |

These match the Patient and Doctor permissions in Section 4 of the proposal. In `prototype.js` they are defined as a permission table:

```js
var permissions = {
  patient: ['bookAppointment', 'viewOwnAppointments', 'cancelOwnAppointment', 'viewOwnPrescriptions', 'viewOwnContact'],
  doctor: ['viewAssignedAppointments', 'searchPatientByContact', 'writePrescription', 'cancelAssignedAppointment']
};
```

## Part 3: Demo Users

Defined in `prototype.js` (no database):

| User | Name             | Role    | Email                      | Password      |
|------|------------------|---------|----------------------------|---------------|
| 1    | Ali Raza         | Patient | `ali.raza@patient.demo`    | `Patient@123` |
| 2    | Dr. Leena Joseph | Doctor  | `leena.joseph@doctor.demo` | `Doctor@123`  |

The code stores only a salted SHA-256 hash of each password, never the plain text (proposal requirement SR-1). Two more fictional patients, Hina Malik and Usman Tariq, have seeded appointments so the doctor's list is not empty; they cannot sign in.

## Part 4: Functional Login

`login.html` now checks the entered email and password against the demo users:

```
Login -> find user by email -> hash entered password with the user's salt and compare
      -> identify role from the user record -> open that role's dashboard
```

- Patient → `appointments.html`
- Doctor → `doctor.html`
- A wrong email or a wrong password both show the same message, *"Invalid email or password."*, so the page does not reveal which accounts exist.
- The session stores only the user ID and timestamps. The role is always read from the user record, not from the session.

## Part 5: Role-Specific Dashboards

**Patient dashboard (`appointments.html`)**
```
Welcome, Ali Raza
[Book appointment] [My appointments] [My prescriptions] [My details] [Log out]
```

**Doctor dashboard (`doctor.html`)**
```
Welcome, Dr. Leena Joseph
[Assigned appointments] [Search patient] [Write prescription] [Log out]
```

The two dashboards differ. The patient has no prescription form, and the doctor has no booking form. Each role sees only its own records: the patient sees only their own appointments, and the doctor sees only appointments booked with them (Dr. Maya Patel's appointments do not appear for Dr. Leena Joseph).

## Part 6: Testing the Difference Between the Roles

| Test | Expected Result | Actual |
|------|-----------------|--------|
| Role 1 (Patient) logs in | Redirected to `appointments.html` with "Welcome, Ali Raza" | Pass |
| Role 2 (Doctor) logs in | Redirected to `doctor.html` with "Welcome, Dr. Leena Joseph" | Pass |
| Role 1 views its dashboard | Booking form, own appointments only (with Cancel), own prescriptions, own details with full contact number. No prescription form. | Pass |
| Role 2 views its dashboard | Only appointments booked with this doctor, masked contact numbers, patient search, and the Write Prescription form. No booking form. | Pass |

## Part 7: Restricted Function

**Function Selected:** Write a prescription
**Authorized Role:** Doctor (and only for appointments booked with that doctor)

The rule is enforced in two places.

1. **Page level:** every protected page declares its required role. If a signed-in patient opens `doctor.html`, the dashboard is never shown. The page displays **"Access Denied: You are signed in as Ali Raza (patient). This page is only for doctors."** with a link back to the patient's own dashboard. A doctor opening `appointments.html` is refused in the same way.
2. **Function level:** the `writePrescription()` function checks the permission itself before doing anything:

```js
function writePrescription(appointmentId, medicine, instructions) {
  var user = currentUser();
  if (!can(user, 'writePrescription')) {
    return deny('Access Denied: only a doctor can write prescriptions.');
  }
  var appointment = ...;
  if (!appointment || appointment.doctor !== user.name) {
    return deny('Access Denied: you can only prescribe for your own appointments.');
  }
  // ...save prescription
}
```

So even if a patient calls the function directly from the browser console (`GlobalHospitalsDemo.writePrescription('A-1001', 'x', 'y')`), it is refused and a red "Access Denied" banner appears. A doctor trying to prescribe for another doctor's patient is also refused.

## Part 8: Security-Aware Data Display

**Selected Information:** Patient contact (phone) number
**Who should be allowed to see it?** The patient who owns it sees the full number. The doctor sees only a masked form showing the country code and last four digits (for example `+92 ••• •••4567`), which is enough to confirm identity with the patient.

The doctor can still search by contact number by typing the full number. The result shows the patient's name and the masked number, and the search only covers patients who have an appointment with that doctor. All user-entered text (for example prescription text) is displayed with `textContent`, so it cannot inject HTML or scripts (SR-3).

## Part 9: Logout

Both dashboards have a **Log out** button. It:

- removes the session from `sessionStorage`,
- returns to `login.html` using `location.replace`, so the dashboard is not kept as the previous page,
- leaves the dashboards blocked: opening `appointments.html` or `doctor.html` afterwards redirects to the login page. If the browser restores a dashboard from its back/forward cache, the page checks the session again and redirects.

Sessions also expire after 15 minutes of inactivity (SR-5).

## Part 10: Prototype Tests

All tests below were run in Chrome, and an automated browser script also ran them (32 checks, all passed, no JavaScript errors, no horizontal scrolling at 375 px).

**Test 1, Correct Role:** Signed in as Ali Raza (Patient).
**Result:** Opened the patient dashboard with "Welcome, Ali Raza". Ali saw only his own appointments and prescription, booked a new appointment with Dr. Leena Joseph, and saw his full contact number.

**Test 2, Different Role:** Logged out and signed in as Dr. Leena Joseph (Doctor).
**Result:** Opened the doctor dashboard. It listed only her 4 appointments, including Ali's new booking, with masked phone numbers. Searching `0321 7654321` found Hina Malik. A prescription was saved for Ali's appointment, and after logging back in as Ali, the prescription appeared in "My prescriptions".

**Test 3, Restricted Function:** As the Patient, opened `doctor.html` directly and called `writePrescription` from the console.
**Result:** The page showed "Access Denied" and no doctor data was loaded. The function call returned "Access Denied: only a doctor can write prescriptions." and showed a red banner. The doctor was also denied when prescribing for another doctor's appointment.

**Test 4, Logout:** Clicked Log out.
**Result:** Returned to the login page with the session removed. Opening the dashboard URL again redirected to login.

Wrong credentials were also tested and showed "Invalid email or password."

## Part 11: Security Development Note

**Security Concept Applied:** Role-Based Access Control (RBAC) with least privilege. Supporting measures: data masking, hashed credentials, and session clearing on logout or timeout.

**Where did you apply it?** In `prototype.js`, at three points: the login (role taken from the user record), the page guard on `appointments.html` and `doctor.html`, and inside the restricted functions (`writePrescription`, the cancel actions, and booking). Masking is applied on the doctor dashboard.

**What did you change in your project?** We replaced the "any email works" demo login with real checks against two demo users whose passwords are stored as salted hashes. We added a permission table per role, made the patient page role-aware, and added a new doctor dashboard (`doctor.html`). We added page-level and function-level role checks, an Access Denied page, ownership filtering (each user sees only their own records), phone number masking for doctors, and logout that clears the session.

**What happens when an unauthorized role attempts the restricted operation?** The operation is not performed. Opening the doctor page as a patient shows an "Access Denied" (403) screen instead of the dashboard, and calling `writePrescription` directly returns "Access Denied: only a doctor can write prescriptions." with a red alert banner. No prescription is saved.

**Limitation:** this prototype runs entirely in the browser, so a user who edits the JavaScript could bypass these checks. They demonstrate the access-control design. In the PHP application the same checks must be enforced on the server for every page and action (tracker task T-05).

---

## Submission Summary

| Item | Value |
|------|-------|
| Project Name | Global Hospitals - Hospital Management System |
| Group Members | M. MAKKI (22F-3631), ALI ANJUM (22F-3734) |
| Live/Local Project | https://makki-q.github.io/hospital-ssd/ (local: `index.html`) |
| Roles Implemented | Patient, Doctor |
| Restricted Function | Write prescription (Doctor only, own appointments only) |
| Protected Information | Patient contact number: full for the patient, masked for the doctor |
| Security Concept Applied | Role-Based Access Control (least privilege), plus data masking and secure logout |
