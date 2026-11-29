// Run with: npm test   (uses a temporary in-memory database, so your real data is untouched)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const jwt = require('jsonwebtoken');
const { openDatabase } = require('../src/db');
const { createApp } = require('../src/app');
const limiter = require('../src/middleware/loginLimiter');

const uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gh-test-uploads-'));
const config = { jwtSecret: 'x'.repeat(48), jwtExpiresIn: '30m', bcryptRounds: 4, frontendDir: __dirname, uploadDir };
let server, base, db;

test.before(async () => {
  db = openDatabase(':memory:', 4);
  server = createApp(db, config).listen(0);
  base = 'http://127.0.0.1:' + server.address().port;
});
test.after(() => { server.close(); fs.rmSync(uploadDir, { recursive: true, force: true }); });
test.beforeEach(() => limiter.clearAll());

async function call(method, urlPath, { token, body, headers, raw } = {}) {
  const h = { ...(headers || {}) };
  if (token) h.Authorization = 'Bearer ' + token;
  if (body !== undefined) h['Content-Type'] = 'application/json';
  const payload = raw !== undefined ? raw : body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body));
  const res = await fetch(base + urlPath, { method, headers: h, body: payload });
  const buf = Buffer.from(await res.arrayBuffer());
  const text = buf.toString('utf8');
  let json = null; try { json = JSON.parse(text); } catch (e) { /* not json */ }
  return { status: res.status, json, text, buf, headers: res.headers };
}
const login = async (email, password) => (await call('POST', '/api/auth/login', { body: { email, password } }));
let doctorToken, patientToken, otherDoctorToken;
const futureDate = (n) => { const d = new Date(Date.now() + n * 86400000); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };

test('Task 4: login returns a signed JWT and never the hash', async () => {
  const r = await login('leena.joseph@doctor.demo', 'Doctor@123');
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.token.split('.').length, 3);
  const payload = jwt.verify(r.json.token, config.jwtSecret, { algorithms: ['HS256'] });
  assert.strictEqual(payload.role, 'doctor');
  assert.ok(payload.exp > payload.iat);
  assert.ok(!/password|hash/i.test(r.text));
  doctorToken = r.json.token;
  patientToken = (await login('ali.raza@patient.demo', 'Patient@123')).json.token;
  otherDoctorToken = (await login('maya.patel@doctor.demo', 'Doctor@123')).json.token;
});

test('Task 4: passwords are stored as bcrypt hashes, not plain text', () => {
  const rows = db.prepare('SELECT password_hash FROM users').all();
  assert.ok(rows.length > 0 && rows.every((r) => /^\$2[aby]\$\d\d\$/.test(r.password_hash)));
});

test('Task 4: wrong password and unknown email give the same generic 401', async () => {
  const a = await login('leena.joseph@doctor.demo', 'wrong-password');
  const b = await login('nobody@doctor.demo', 'Doctor@123');
  assert.strictEqual(a.status, 401); assert.strictEqual(b.status, 401);
  assert.strictEqual(a.json.error, b.json.error);
});

test('Task 4: protected endpoint accepts a valid token', async () => {
  const r = await call('GET', '/api/auth/me', { token: doctorToken });
  assert.strictEqual(r.status, 200); assert.strictEqual(r.json.role, 'doctor');
});

test('Task 4: missing, malformed, tampered, re-signed, alg=none and expired tokens are rejected', async () => {
  assert.strictEqual((await call('GET', '/api/auth/me')).status, 401);
  assert.strictEqual((await call('GET', '/api/auth/me', { token: 'not.a.jwt' })).status, 401);
  assert.strictEqual((await call('GET', '/api/auth/me', { headers: { Authorization: 'Basic abc' } })).status, 401);
  const [h, , s] = patientToken.split('.');
  const forgedPayload = Buffer.from(JSON.stringify({ sub: 1, role: 'doctor', tv: 0, iat: 1, exp: 9999999999 })).toString('base64url');
  assert.strictEqual((await call('GET', '/api/patients', { token: [h, forgedPayload, s].join('.') })).status, 401);
  assert.strictEqual((await call('GET', '/api/patients', { token: jwt.sign({ sub: 1, role: 'doctor', tv: 0 }, 'attacker-secret-attacker-secret-attacker!') })).status, 401);
  const none = [Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url'), Buffer.from('{"sub":1,"role":"doctor","tv":0}').toString('base64url'), ''].join('.');
  assert.strictEqual((await call('GET', '/api/patients', { token: none })).status, 401);
  const expired = jwt.sign({ sub: 1, role: 'doctor', tv: 0 }, config.jwtSecret, { algorithm: 'HS256', expiresIn: -10 });
  assert.strictEqual((await call('GET', '/api/patients', { token: expired })).status, 401);
});

test('Task 5: role-based authorization (patient cannot use doctor-only endpoints)', async () => {
  assert.strictEqual((await call('GET', '/api/patients', { token: patientToken })).status, 403);
  assert.strictEqual((await call('POST', '/api/patients', { token: patientToken, body: {} })).status, 403);
  assert.strictEqual((await call('GET', '/api/appointments/search?phone=03217654321', { token: patientToken })).status, 403);
  assert.strictEqual((await call('GET', '/api/patients', { token: doctorToken })).status, 200);
  assert.strictEqual((await call('POST', '/api/appointments', { token: doctorToken, body: { doctorId: 1, date: futureDate(5), time: '8:00 AM' } })).status, 403);
});

test('Module 1: register a patient, then retrieve it', async () => {
  const body = { name: '  Sara   Khan ', age: '29', phone: '03451234567', department: 'Cardiology', reason: '  Routine   check-up ', document: 'report.pdf' };
  const created = await call('POST', '/api/patients', { token: doctorToken, body });
  assert.strictEqual(created.status, 201);
  assert.strictEqual(created.json.patient.name, 'Sara Khan');
  assert.strictEqual(created.json.patient.reason, 'Routine check-up');
  assert.strictEqual(created.json.patient.phone, '03\u2022\u2022\u2022\u2022\u20224567');
  const list = await call('GET', '/api/patients?q=sara', { token: doctorToken });
  assert.strictEqual(list.status, 200);
  assert.ok(list.json.patients.some((p) => p.name === 'Sara Khan'));
  assert.strictEqual((await call('GET', '/api/patients/' + created.json.patient.id, { token: doctorToken })).status, 200);
  assert.strictEqual((await call('POST', '/api/patients', { token: doctorToken, body })).status, 409);
});

test('Task 5: server-side validation rejects bad input with field messages', async () => {
  const r = await call('POST', '/api/patients', { token: doctorToken, body: { name: 'Jo', age: '150', phone: '12345', department: 'Magic', reason: 'x'.repeat(130), document: 'virus.exe' } });
  assert.strictEqual(r.status, 422);
  for (const f of ['name', 'age', 'phone', 'department', 'reason', 'document']) assert.ok(r.json.errors[f], f + ' should have an error');
  const empty = await call('POST', '/api/patients', { token: doctorToken, body: {} });
  assert.strictEqual(empty.status, 422);
  assert.ok(empty.json.errors.name.includes('required'));
  const wrongType = await call('POST', '/api/patients', { token: doctorToken, body: { name: { $gt: '' }, age: [1], phone: true } });
  assert.strictEqual(wrongType.status, 422);
});

test('Task 5: SQL injection attempts are treated as plain data', async () => {
  const before = db.prepare('SELECT COUNT(*) AS n FROM patients').get().n;
  const s1 = await call('GET', '/api/patients?q=' + encodeURIComponent("' OR 1=1 --"), { token: doctorToken });
  assert.strictEqual(s1.status, 200); assert.strictEqual(s1.json.patients.length, 0);
  const s2 = await call('GET', '/api/patients?q=' + encodeURIComponent('%'), { token: doctorToken });
  assert.strictEqual(s2.json.patients.length, 0);
  const l = await login("' OR '1'='1", "' OR '1'='1");
  assert.strictEqual(l.status, 422);
  const l2 = await login("admin@doctor.demo' --", 'x');
  assert.ok([401, 422].includes(l2.status));
  const n = await call('POST', '/api/patients', { token: doctorToken, body: { name: "Robert'); DROP TABLE patients;--", age: 20, phone: '03001112222', department: 'Cardiology', reason: 'ok reason' } });
  assert.strictEqual(n.status, 422);
  const r = await call('POST', '/api/patients', { token: doctorToken, body: { name: 'Bobby Tables', age: 20, phone: '03001112223', department: 'Cardiology', reason: "x'); DROP TABLE patients;-- " } });
  assert.strictEqual(r.status, 201);
  assert.strictEqual(r.json.patient.reason, "x'); DROP TABLE patients;--");
  assert.strictEqual(db.prepare('SELECT COUNT(*) AS n FROM patients').get().n, before + 1);
});

test('Module 2: patient books, sees only own data; doctor sees only assigned data', async () => {
  const docs = (await call('GET', '/api/doctors', { token: patientToken })).json.doctors;
  const leena = docs.find((d) => d.name === 'Dr. Leena Joseph');
  const booked = await call('POST', '/api/appointments', { token: patientToken, body: { doctorId: leena.id, date: futureDate(10), time: '4:00 PM', patientId: 5 } });
  assert.strictEqual(booked.status, 201);
  assert.strictEqual(booked.json.appointment.fee, leena.fee);
  const row = db.prepare('SELECT patient_id FROM appointments WHERE id = ?').get(booked.json.appointment.id);
  assert.strictEqual(row.patient_id, 4, 'patientId in the body must be ignored');
  assert.strictEqual((await call('POST', '/api/appointments', { token: patientToken, body: { doctorId: leena.id, date: futureDate(10), time: '4:00 PM' } })).status, 409);
  assert.strictEqual((await call('POST', '/api/appointments', { token: patientToken, body: { doctorId: leena.id, date: '2020-01-01', time: '4:00 PM' } })).status, 422);
  assert.strictEqual((await call('POST', '/api/appointments', { token: patientToken, body: { doctorId: 999, date: futureDate(10), time: '8:00 AM' } })).status, 422);
  const mine = (await call('GET', '/api/appointments', { token: patientToken })).json.appointments;
  assert.ok(mine.length >= 2 && mine.every((a) => a.patient === undefined));
  const leenaList = (await call('GET', '/api/appointments', { token: doctorToken })).json.appointments;
  const mayaList = (await call('GET', '/api/appointments', { token: otherDoctorToken })).json.appointments;
  assert.ok(leenaList.every((a) => a.doctor.name === 'Dr. Leena Joseph'));
  assert.ok(mayaList.every((a) => a.doctor.name === 'Dr. Maya Patel'));
});

test('Task 5: users cannot act on other people\'s appointments', async () => {
  const leenaList = (await call('GET', '/api/appointments', { token: doctorToken })).json.appointments;
  const active = leenaList.find((a) => a.status === 'Active');
  const rx = { medicine: 'Amoxicillin 500 mg', instructions: 'One capsule three times daily for 5 days.' };
  assert.strictEqual((await call('POST', `/api/appointments/${active.id}/prescription`, { token: otherDoctorToken, body: rx })).status, 403);
  assert.strictEqual((await call('POST', `/api/appointments/${active.id}/prescription`, { token: patientToken, body: rx })).status, 403);
  assert.strictEqual((await call('PATCH', `/api/appointments/${active.id}/cancel`, { token: otherDoctorToken })).status, 403);
  const hinas = db.prepare("SELECT id FROM appointments WHERE patient_id = 5 LIMIT 1").get().id;
  assert.strictEqual((await call('PATCH', `/api/appointments/${hinas}/cancel`, { token: patientToken })).status, 403);
  assert.strictEqual((await call('POST', `/api/appointments/${active.id}/prescription`, { token: doctorToken, body: { medicine: 'ab', instructions: 'short' } })).status, 422);
  const ok = await call('POST', `/api/appointments/${active.id}/prescription`, { token: doctorToken, body: rx });
  assert.strictEqual(ok.status, 201); assert.strictEqual(ok.json.appointment.status, 'Completed');
  assert.strictEqual((await call('POST', `/api/appointments/${active.id}/prescription`, { token: doctorToken, body: rx })).status, 409);
});

test('Module 2: doctor patient search and patient cancel', async () => {
  const found = await call('GET', '/api/appointments/search?phone=' + encodeURIComponent('0321 7654321'), { token: doctorToken });
  assert.strictEqual(found.json.patient.name, 'Hina Malik');
  assert.strictEqual((await call('GET', '/api/appointments/search?phone=abc', { token: doctorToken })).status, 422);
  const mine = (await call('GET', '/api/appointments', { token: patientToken })).json.appointments.find((a) => a.status === 'Active');
  const c = await call('PATCH', `/api/appointments/${mine.id}/cancel`, { token: patientToken });
  assert.strictEqual(c.status, 200); assert.strictEqual(c.json.appointment.status, 'Cancelled by patient');
  assert.strictEqual((await call('PATCH', `/api/appointments/${mine.id}/cancel`, { token: patientToken })).status, 409);
});

test('Task 5: error responses do not leak technical details', async () => {
  const bad = await call('POST', '/api/auth/login', { body: '{"email": ', headers: {} });
  assert.strictEqual(bad.status, 400);
  const big = await call('POST', '/api/auth/login', { body: { email: 'a@b.co', password: 'x'.repeat(20000) } });
  assert.strictEqual(big.status, 413);
  const missing = await call('GET', '/api/nothing-here', { token: doctorToken });
  assert.strictEqual(missing.status, 404);
  const badId = await call('GET', '/api/patients/1;DROP', { token: doctorToken });
  assert.strictEqual(badId.status, 400);
  for (const r of [bad, big, missing, badId]) assert.ok(!/\bat\s.+\(|node_modules|SQLITE|\.js:\d+|stack/i.test(r.text), r.text);
});

test('Task 4: repeated failed logins are rate limited', async () => {
  for (let i = 0; i < 5; i++) assert.strictEqual((await login('ali.raza@patient.demo', 'bad' + i)).status, 401);
  assert.strictEqual((await login('ali.raza@patient.demo', 'Patient@123')).status, 429);
});

test('Task 4: logout revokes the token on the server', async () => {
  const t = (await login('farah.khan@doctor.demo', 'Doctor@123')).json.token;
  assert.strictEqual((await call('GET', '/api/auth/me', { token: t })).status, 200);
  assert.strictEqual((await call('POST', '/api/auth/logout', { token: t })).status, 200);
  assert.strictEqual((await call('GET', '/api/auth/me', { token: t })).status, 401);
});

test('Task 4: changing the password enforces strength and revokes the old token', async () => {
  const t = (await login('arun.rao@doctor.demo', 'Doctor@123')).json.token;
  assert.strictEqual((await call('POST', '/api/auth/change-password', { token: t, body: { currentPassword: 'nope', newPassword: 'Tr0ub4dor&Horse-Battery9' } })).status, 400);
  assert.strictEqual((await call('POST', '/api/auth/change-password', { token: t, body: { currentPassword: 'Doctor@123', newPassword: 'abcdefgh' } })).status, 422);
  const ok = await call('POST', '/api/auth/change-password', { token: t, body: { currentPassword: 'Doctor@123', newPassword: 'Tr0ub4dor&Horse-Battery9' } });
  assert.strictEqual(ok.status, 200);
  assert.strictEqual((await call('GET', '/api/auth/me', { token: t })).status, 401);
  assert.strictEqual((await call('GET', '/api/auth/me', { token: ok.json.token })).status, 200);
  assert.strictEqual((await login('arun.rao@doctor.demo', 'Tr0ub4dor&Horse-Battery9')).status, 200);
});

// ---------------- Final activity: completed module features ----------------

test('Final / Module 1: a patient can create an account and then book an appointment', async () => {
  const body = { name: 'Zara Ahmed', age: 26, phone: '03123456789', email: 'Zara.Ahmed@patient.demo', password: 'Blue-Kettle-42!' };
  const r = await call('POST', '/api/auth/register', { body });
  assert.strictEqual(r.status, 201);
  assert.strictEqual(r.json.user.role, 'patient');
  assert.ok(!/password|hash/i.test(r.text));
  const me = await call('GET', '/api/auth/me', { token: r.json.token });
  assert.strictEqual(me.json.patient.name, 'Zara Ahmed');
  const user = db.prepare('SELECT email, password_hash FROM users WHERE email = ?').get('zara.ahmed@patient.demo');
  assert.ok(user && /^\$2[aby]\$/.test(user.password_hash), 'email stored in lower case, password hashed');
  const booked = await call('POST', '/api/appointments', { token: r.json.token, body: { doctorId: 1, date: futureDate(12), time: '8:00 AM' } });
  assert.strictEqual(booked.status, 201);
  assert.strictEqual((await login('zara.ahmed@patient.demo', 'Blue-Kettle-42!')).status, 200);
  // Same email again, or an existing name + phone: one generic 409.
  const again = await call('POST', '/api/auth/register', { body: { ...body, phone: '03123456780' } });
  const samePerson = await call('POST', '/api/auth/register', { body: { ...body, email: 'other@patient.demo' } });
  assert.strictEqual(again.status, 409); assert.strictEqual(samePerson.status, 409);
  assert.strictEqual(again.json.error, samePerson.json.error);
});

test('Final / Module 1: sign-up validates input, refuses weak passwords and is rate limited', async () => {
  const empty = await call('POST', '/api/auth/register', { body: {} });
  assert.strictEqual(empty.status, 422);
  for (const f of ['name', 'age', 'phone', 'email', 'password']) assert.ok(empty.json.errors[f], f);
  const weak = await call('POST', '/api/auth/register', { body: { name: 'Weak Pass', age: 30, phone: '03120000001', email: 'weak@patient.demo', password: 'password' } });
  assert.strictEqual(weak.status, 422); assert.ok(weak.json.errors.password);
  const long = await call('POST', '/api/auth/register', { body: { name: 'Long Pass', age: 30, phone: '03120000002', email: 'long@patient.demo', password: 'Aa1!' + 'ü'.repeat(40) } });
  assert.strictEqual(long.status, 422);
  const statuses = [];
  for (let i = 0; i < 6; i++) {
    statuses.push((await call('POST', '/api/auth/register', { body: { name: 'Flood User', age: 30, phone: '0313000000' + i, email: 'flood' + i + '@patient.demo', password: 'Blue-Kettle-42!' } })).status);
  }
  assert.deepStrictEqual(statuses, [201, 201, 201, 201, 201, 429]);
});

test('Final / Module 1: doctors can update a patient record', async () => {
  const created = (await call('POST', '/api/patients', { token: doctorToken, body: { name: 'Edit Me', age: 40, phone: '03007778888', department: 'Cardiology', reason: 'First visit' } })).json.patient;
  const r = await call('PUT', '/api/patients/' + created.id, { token: otherDoctorToken, body: { name: 'Edited Name', age: 41, phone: '', department: 'Pediatrics', reason: 'Follow-up visit' } });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.patient.name, 'Edited Name');
  assert.strictEqual(r.json.patient.department, 'Pediatrics');
  assert.strictEqual(db.prepare('SELECT phone FROM patients WHERE id = ?').get(created.id).phone, '03007778888', 'empty phone keeps the stored number');
  const bad = await call('PUT', '/api/patients/' + created.id, { token: doctorToken, body: { name: '<b>x</b>', age: 999, department: 'X', reason: '' } });
  assert.strictEqual(bad.status, 422);
  assert.strictEqual((await call('PUT', '/api/patients/' + created.id, { token: patientToken, body: {} })).status, 403);
  assert.strictEqual((await call('PUT', '/api/patients/99999', { token: doctorToken, body: {} })).status, 404);
  assert.strictEqual((await call('PUT', '/api/patients/' + created.id, { body: {} })).status, 401);
});

test('Final / Module 1: delete is limited to the registering doctor and records without history', async () => {
  const created = (await call('POST', '/api/patients', { token: doctorToken, body: { name: 'Delete Me', age: 40, phone: '03007779999', department: 'Cardiology', reason: 'Wrong entry' } })).json.patient;
  assert.strictEqual(created.canDelete, true);
  assert.strictEqual((await call('DELETE', '/api/patients/' + created.id, { token: otherDoctorToken })).status, 403);
  assert.strictEqual((await call('DELETE', '/api/patients/' + created.id, { token: patientToken })).status, 403);
  assert.strictEqual((await call('DELETE', '/api/patients/' + created.id, { token: doctorToken })).status, 200);
  assert.strictEqual((await call('GET', '/api/patients/' + created.id, { token: doctorToken })).status, 404);
  // Hina Malik (#5) has appointments, Ali Raza (#4) has a login account: both are protected.
  assert.strictEqual((await call('DELETE', '/api/patients/5', { token: doctorToken })).status, 409);
  assert.strictEqual((await call('DELETE', '/api/patients/4', { token: doctorToken })).status, 409);
});

test('Final / Module 1: supporting documents are checked, stored outside the web root and downloaded by doctors only', async () => {
  const pdf = Buffer.from('%PDF-1.4\n1 0 obj << >> endobj\n%%EOF');
  const up = (raw, type, name, token) => call('POST', '/api/patients/2/document', { token: token || doctorToken, raw, headers: { 'Content-Type': type, 'X-File-Name': name } });
  const ok = await up(pdf, 'application/pdf', encodeURIComponent('lab report.pdf'));
  assert.strictEqual(ok.status, 201);
  assert.strictEqual(ok.json.patient.document, 'lab report.pdf'); assert.strictEqual(ok.json.patient.hasFile, true);
  const stored = db.prepare('SELECT document_file FROM patients WHERE id = 2').get().document_file;
  assert.match(stored, /^[0-9a-f-]{36}\.pdf$/);
  assert.ok(fs.existsSync(path.join(uploadDir, stored)));
  assert.strictEqual((await call('GET', '/' + stored)).status, 404, 'uploads are not served as static files');
  const dl = await call('GET', '/api/patients/2/document', { token: doctorToken });
  assert.strictEqual(dl.status, 200); assert.ok(dl.buf.equals(pdf));
  assert.match(dl.headers.get('content-disposition'), /^attachment/);
  assert.strictEqual((await call('GET', '/api/patients/2/document', { token: patientToken })).status, 403);
  assert.strictEqual((await call('GET', '/api/patients/2/document')).status, 401);
  assert.strictEqual((await up(Buffer.from([0x4d, 0x5a, 0x90, 0x00]), 'application/pdf', 'scan.pdf')).status, 415, 'content must match the type');
  assert.strictEqual((await up(pdf, 'application/x-msdownload', 'tool.exe')).status, 415);
  assert.strictEqual((await up(pdf, 'application/pdf', 'scan.png')).status, 415, 'extension must match the type');
  assert.strictEqual((await up(Buffer.alloc(0), 'application/pdf', 'empty.pdf')).status, 422);
  assert.strictEqual((await up(Buffer.alloc(2 * 1024 * 1024 + 1, 0x25), 'application/pdf', 'big.pdf')).status, 413);
  assert.strictEqual((await up(pdf, 'application/pdf', 'x.pdf', patientToken)).status, 403);
});

test('Final / Module 2: a patient can reschedule their own upcoming appointment', async () => {
  const booked = (await call('POST', '/api/appointments', { token: patientToken, body: { doctorId: 2, date: futureDate(15), time: '8:00 AM' } })).json.appointment;
  const r = await call('PATCH', '/api/appointments/' + booked.id + '/reschedule', { token: patientToken, body: { date: futureDate(16), time: '12:00 PM' } });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.appointment.date, futureDate(16)); assert.strictEqual(r.json.appointment.time, '12:00 PM');
  assert.strictEqual((await call('PATCH', '/api/appointments/' + booked.id + '/reschedule', { token: patientToken, body: { date: '2020-01-01', time: '8:00 AM' } })).status, 422);
  assert.strictEqual((await call('PATCH', '/api/appointments/' + booked.id + '/reschedule', { token: patientToken, body: { date: futureDate(16), time: '12:00 PM' } })).status, 422, 'same slot');
  // A slot of Dr Leena that another patient holds is taken; and nobody may move other people's appointments.
  const taken = db.prepare("SELECT appt_date, appt_time FROM appointments WHERE doctor_id = 1 AND status = 'Active' AND patient_id <> 4 LIMIT 1").get();
  const mine = (await call('POST', '/api/appointments', { token: patientToken, body: { doctorId: 1, date: futureDate(17), time: '8:00 AM' } })).json.appointment;
  assert.strictEqual((await call('PATCH', '/api/appointments/' + mine.id + '/reschedule', { token: patientToken, body: { date: taken.appt_date, time: taken.appt_time } })).status, 409);
  assert.strictEqual((await call('PATCH', '/api/appointments/1/reschedule', { token: patientToken, body: { date: futureDate(20), time: '8:00 AM' } })).status, 403);
  assert.strictEqual((await call('PATCH', '/api/appointments/' + booked.id + '/reschedule', { token: doctorToken, body: { date: futureDate(20), time: '8:00 AM' } })).status, 403);
});

test('Final / Module 2: booking rules - strict doctor id, 180-day window, no double-booking, no cancelling past visits', async () => {
  assert.strictEqual((await call('POST', '/api/appointments', { token: patientToken, body: { doctorId: true, date: futureDate(30), time: '8:00 AM' } })).status, 422);
  assert.strictEqual((await call('POST', '/api/appointments', { token: patientToken, body: { doctorId: [1], date: futureDate(30), time: '8:00 AM' } })).status, 422);
  assert.strictEqual((await call('POST', '/api/appointments', { token: patientToken, body: { doctorId: '1', date: futureDate(181), time: '8:00 AM' } })).status, 422);
  assert.strictEqual((await call('POST', '/api/appointments', { token: patientToken, body: { doctorId: '1', date: futureDate(180), time: '8:00 AM' } })).status, 201);
  assert.strictEqual((await call('POST', '/api/appointments', { token: patientToken, body: { doctorId: 2, date: futureDate(180), time: '8:00 AM' } })).status, 409);
  const past = db.prepare("INSERT INTO appointments (patient_id, doctor_id, appt_date, appt_time, fee, status) VALUES (4, 1, ?, '2:00 PM', 500, 'Active')").run(futureDate(-2)).lastInsertRowid;
  assert.strictEqual((await call('PATCH', '/api/appointments/' + past + '/cancel', { token: patientToken })).status, 409);
  assert.strictEqual((await call('PATCH', '/api/appointments/' + past + '/cancel', { token: doctorToken })).status, 200, 'the doctor can still close a visit that never happened');
});

test('Final / security: password spraying from one address is blocked', async () => {
  const statuses = [];
  for (let i = 0; i < 22; i++) statuses.push((await login('spray' + i + '@patient.demo', 'Summer@2026')).status);
  assert.deepStrictEqual(statuses.slice(0, 20), Array(20).fill(401));
  assert.deepStrictEqual(statuses.slice(20), [429, 429]);
});

test('Final / security: a stolen token cannot be used to guess the current password', async () => {
  const t = (await login('maya.patel@doctor.demo', 'Doctor@123')).json.token;
  const statuses = [];
  for (let i = 0; i < 7; i++) statuses.push((await call('POST', '/api/auth/change-password', { token: t, body: { currentPassword: 'guess' + i, newPassword: 'N3w-Secure-Pass!' } })).status);
  assert.deepStrictEqual(statuses, [400, 400, 400, 400, 400, 429, 429]);
  // Even the right current password is refused while the block lasts.
  assert.strictEqual((await call('POST', '/api/auth/change-password', { token: t, body: { currentPassword: 'Doctor@123', newPassword: 'N3w-Secure-Pass!' } })).status, 429);
});

test('Final / security: passwords over 72 bytes cannot be set and never match', async () => {
  const t = (await login('leena.joseph@doctor.demo', 'Doctor@123')).json.token;
  const r = await call('POST', '/api/auth/change-password', { token: t, body: { currentPassword: 'Doctor@123', newPassword: 'Aa1!' + 'ü'.repeat(40) } });
  assert.strictEqual(r.status, 422);
  assert.match(r.json.errors.newPassword, /72 bytes/);
  assert.strictEqual((await login('leena.joseph@doctor.demo', 'Doctor@123' + 'x'.repeat(70))).status, 401);
});

test('Deployment: CORS allows only the configured front-end origin', async () => {
  const cfg = { ...config, corsOrigins: ['https://makki-q.github.io'] };
  const srv = createApp(db, cfg).listen(0);
  const url = 'http://127.0.0.1:' + srv.address().port + '/api/auth/me';
  try {
    const ok = await fetch(url, { method: 'OPTIONS', headers: { Origin: 'https://makki-q.github.io', 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'authorization' } });
    assert.strictEqual(ok.status, 204);
    assert.strictEqual(ok.headers.get('access-control-allow-origin'), 'https://makki-q.github.io');
    assert.match(ok.headers.get('access-control-allow-headers'), /Authorization/);
    const evil = await fetch(url, { method: 'OPTIONS', headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'GET' } });
    assert.strictEqual(evil.status, 403);
    assert.strictEqual(evil.headers.get('access-control-allow-origin'), null);
    const get = await fetch(url, { headers: { Origin: 'https://evil.example' } });
    assert.strictEqual(get.status, 401);
    assert.strictEqual(get.headers.get('access-control-allow-origin'), null, 'the browser will not let another site read the reply');
  } finally { srv.close(); }
  // Locally (no CORS_ORIGINS) no cross-origin header is ever sent.
  assert.strictEqual((await fetch(base + '/api/health', { headers: { Origin: 'https://makki-q.github.io' } })).headers.get('access-control-allow-origin'), null);
});
