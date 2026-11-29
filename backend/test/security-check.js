// Final Activity (Part B) - repeatable security test run.
//
//   npm run security-check                         tests this backend
//   node test/security-check.js <backendDir> --out results.json   tests another copy (used for the "before" run)
//
// Every check starts the real Express app on a fresh in-memory database, sends real HTTP requests
// and compares the actual response with the expected secure behaviour. Nothing touches data/hospital.db.
const fs = require('fs');
const os = require('os');
const path = require('path');

const args = process.argv.slice(2);
const outIndex = args.indexOf('--out');
const outFile = outIndex >= 0 ? path.resolve(args[outIndex + 1]) : null;
const positional = args.filter((a, i) => !a.startsWith('--') && (outIndex < 0 || i !== outIndex + 1));
const backendDir = path.resolve(positional[0] || path.join(__dirname, '..'));
const load = (p) => require(path.join(backendDir, p));

const { openDatabase } = load('src/db');
const { createApp } = load('src/app');
const limiter = load('src/middleware/loginLimiter');
const jwt = load('node_modules/jsonwebtoken');

const SECRET = 's'.repeat(48);
const uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gh-uploads-'));
const config = { jwtSecret: SECRET, jwtExpiresIn: '30m', bcryptRounds: 4, frontendDir: path.join(backendDir, '..', 'frontend'), uploadDir };

let server, base, db;
async function call(method, p, { token, body, headers, raw } = {}) {
  const h = { ...(headers || {}) };
  if (token) h.Authorization = 'Bearer ' + token;
  let payload;
  if (raw !== undefined) payload = raw;
  else if (body !== undefined) { h['Content-Type'] = h['Content-Type'] || 'application/json'; payload = typeof body === 'string' ? body : JSON.stringify(body); }
  const res = await fetch(base + p, { method, headers: h, body: payload });
  const buf = Buffer.from(await res.arrayBuffer());
  const text = buf.toString('utf8');
  let json = null; try { json = JSON.parse(text); } catch (e) { /* not JSON */ }
  return { status: res.status, json, text, headers: res.headers, buf };
}
const login = (email, password) => call('POST', '/api/auth/login', { body: { email, password } });
const tok = async (email, pw) => (await login(email, pw || (email.includes('doctor') ? 'Doctor@123' : 'Patient@123'))).json.token;
const day = (n) => { const d = new Date(Date.now() + n * 86400000); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const codes = (list) => list.map((r) => r.status).join(', ');
const all = (list, code) => list.every((r) => r.status === code);
const NA = { na: true, actual: 'Endpoint not present in this version (404).' };

const checks = [
  // ---------------- Part B Task 1: authentication and authorization ----------------
  { id: 'AUTH-01', area: 'Authentication', title: 'Protected API without logging in',
    steps: 'GET /api/patients, GET /api/appointments, POST /api/patients, GET /api/auth/me with no Authorization header',
    expected: '401 for every request; no data returned',
    run: async () => {
      const r = [await call('GET', '/api/patients'), await call('GET', '/api/appointments'), await call('POST', '/api/patients', { body: {} }), await call('GET', '/api/auth/me')];
      return { pass: all(r, 401) && !r.some((x) => /patients"\s*:\s*\[/.test(x.text)), actual: 'Status codes: ' + codes(r) + '. Body: ' + r[0].text };
    } },
  { id: 'AUTH-02', area: 'Authentication', title: 'Invalid or modified JWT',
    steps: 'Patient token with payload edited to role "doctor"; token re-signed with another secret; alg "none" token; expired token; signature removed',
    expected: '401 "Invalid or expired token." for all five',
    run: async () => {
      const t = await tok('ali.raza@patient.demo');
      const [h, , s] = t.split('.');
      const edited = Buffer.from(JSON.stringify({ sub: 1, role: 'doctor', tv: 0, iat: 1, exp: 9999999999 })).toString('base64url');
      const none = [Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url'), edited, ''].join('.');
      const tokens = [[h, edited, s].join('.'), jwt.sign({ sub: 1, role: 'doctor', tv: 0 }, 'attacker-secret-attacker-secret-attacker'), none,
        jwt.sign({ sub: 1, role: 'doctor', tv: 0 }, SECRET, { algorithm: 'HS256', expiresIn: -10 }), t.split('.').slice(0, 2).join('.') + '.'];
      const r = [];
      for (const x of tokens) r.push(await call('GET', '/api/patients', { token: x }));
      return { pass: all(r, 401), actual: 'Status codes: ' + codes(r) + '. Body: ' + r[0].text };
    } },
  { id: 'AUTH-03', area: 'Authorization', title: 'Functionality restricted to another role',
    steps: 'Patient token calls the doctor-only endpoints (list/register patients, phone search, write prescription); doctor token tries to book an appointment',
    expected: '403 "You do not have permission to perform this action." for every request',
    run: async () => {
      const p = await tok('ali.raza@patient.demo'), d = await tok('leena.joseph@doctor.demo');
      const r = [await call('GET', '/api/patients', { token: p }), await call('POST', '/api/patients', { token: p, body: {} }),
        await call('GET', '/api/appointments/search?phone=03217654321', { token: p }),
        await call('POST', '/api/appointments/1/prescription', { token: p, body: { medicine: 'Test 1 mg', instructions: 'Ten characters at least' } }),
        await call('POST', '/api/appointments', { token: d, body: { doctorId: 1, date: day(5), time: '10:00 AM' } })];
      return { pass: all(r, 403), actual: 'Status codes: ' + codes(r) + '. Body: ' + r[0].text };
    } },
  { id: 'AUTH-04', area: 'Authorization', title: "Another user's records by changing the record ID",
    steps: 'Patient Ali cancels appointment #1 (belongs to another patient); Dr Maya prescribes for and cancels appointment #2 (Dr Leena\'s); patient opens /api/patients/5',
    expected: '403 for every request and the appointments stay unchanged',
    run: async () => {
      const p = await tok('ali.raza@patient.demo'), maya = await tok('maya.patel@doctor.demo');
      const r = [await call('PATCH', '/api/appointments/1/cancel', { token: p }),
        await call('POST', '/api/appointments/2/prescription', { token: maya, body: { medicine: 'Test 1 mg', instructions: 'Ten characters at least' } }),
        await call('PATCH', '/api/appointments/2/cancel', { token: maya }), await call('GET', '/api/patients/5', { token: p })];
      const unchanged = db.prepare("SELECT COUNT(*) AS n FROM appointments WHERE id IN (1, 2) AND status = 'Active'").get().n === 2;
      return { pass: all(r, 403) && unchanged, actual: 'Status codes: ' + codes(r) + '; appointments #1 and #2 still Active: ' + unchanged + '. Body: ' + r[0].text };
    } },
  { id: 'AUTH-05', area: 'Authentication', title: 'Logout ends the session',
    steps: 'Log in as Dr Maya, call /api/auth/me (works), POST /api/auth/logout, call /api/auth/me again with the same token',
    expected: '200 before logout, 401 afterwards (token revoked on the server, not only deleted in the browser)',
    run: async () => {
      const t = await tok('maya.patel@doctor.demo');
      const a = await call('GET', '/api/auth/me', { token: t }), l = await call('POST', '/api/auth/logout', { token: t }), b = await call('GET', '/api/auth/me', { token: t });
      return { pass: a.status === 200 && l.status === 200 && b.status === 401, actual: 'Before logout ' + a.status + ', logout ' + l.status + ', same token afterwards ' + b.status };
    } },
  { id: 'AUTH-06', area: 'Authentication', title: 'Brute force on one account',
    steps: '5 wrong passwords for Dr Leena, then the correct password, then again with a spoofed X-Forwarded-For header',
    expected: 'Attempt 6 is refused with 429 even with the right password; the spoofed header does not reset the limit',
    run: async () => {
      const r = [];
      for (let i = 0; i < 5; i++) r.push(await login('leena.joseph@doctor.demo', 'Wrong-' + i));
      const sixth = await login('leena.joseph@doctor.demo', 'Doctor@123');
      const spoof = await call('POST', '/api/auth/login', { headers: { 'X-Forwarded-For': '10.9.8.7' }, body: { email: 'leena.joseph@doctor.demo', password: 'Doctor@123' } });
      return { pass: all(r, 401) && sixth.status === 429 && spoof.status === 429, actual: 'Attempts 1-5: ' + codes(r) + '; attempt 6: ' + sixth.status + '; spoofed IP: ' + spoof.status };
    } },
  { id: 'AUTH-07', area: 'Authentication', title: 'Password spraying across many accounts',
    steps: 'From one address, try one wrong password against 30 different email addresses (the per-account limit never triggers)',
    expected: 'The address is blocked (429) before all 30 guesses are processed',
    run: async () => {
      const r = [];
      for (let i = 0; i < 30; i++) r.push(await login('user' + i + '@spray.demo', 'Summer@2026'));
      const blockedAt = r.findIndex((x) => x.status === 429);
      return { pass: blockedAt > 0, actual: blockedAt > 0 ? 'Blocked with 429 from attempt ' + (blockedAt + 1) + ' of 30' : 'All 30 attempts processed (' + [...new Set(r.map((x) => x.status))].join('/') + '); never blocked' };
    } },
  { id: 'AUTH-08', area: 'Authentication', title: 'Guessing the current password with a stolen token',
    steps: 'With a valid token for Dr Arun, send 8 change-password requests with wrong current passwords',
    expected: 'Requests 6-8 are refused with 429, so a stolen token cannot be used to guess the password and take over the account',
    run: async () => {
      const t = await tok('arun.rao@doctor.demo'), r = [];
      for (let i = 0; i < 8; i++) r.push(await call('POST', '/api/auth/change-password', { token: t, body: { currentPassword: 'Guess-' + i, newPassword: 'N3w-Secure-Pass!' } }));
      return { pass: r.slice(5).every((x) => x.status === 429), actual: 'Status codes: ' + codes(r) };
    } },
  { id: 'AUTH-09', area: 'Authentication', title: 'Passwords longer than 72 bytes (bcrypt limit)',
    steps: 'Dr Farah changes her password to "Aa1!" + 40 x "ü" (84 bytes); then logs in with a DIFFERENT password that only shares the first 72 bytes',
    expected: 'The over-long password is refused with 422, and the different password cannot sign in',
    run: async () => {
      const t = await tok('farah.khan@doctor.demo');
      const set = await call('POST', '/api/auth/change-password', { token: t, body: { currentPassword: 'Doctor@123', newPassword: 'Aa1!' + 'ü'.repeat(40) } });
      const other = await login('farah.khan@doctor.demo', 'Aa1!' + 'ü'.repeat(34) + 'WRONG');
      return { pass: set.status === 422 && other.status !== 200, actual: 'Change password: ' + set.status + '; login with a different password: ' + other.status + (other.status === 200 ? ' (signed in!)' : '') };
    } },
  { id: 'AUTH-10', area: 'Authentication', title: 'Login error does not reveal which emails exist',
    steps: 'Wrong password for a real account vs. any password for an unknown email',
    expected: 'Both 401 with the same message',
    run: async () => {
      const a = await login('leena.joseph@doctor.demo', 'not-her-password'), b = await login('nobody@doctor.demo', 'Doctor@123');
      return { pass: a.status === 401 && b.status === 401 && a.json.error === b.json.error, actual: a.status + ' "' + a.json.error + '" vs ' + b.status + ' "' + b.json.error + '"' };
    } },

  // ---------------- Part B Task 2: input and application security ----------------
  { id: 'INP-01', area: 'Input validation', title: 'Empty input',
    steps: 'POST /api/patients {}, POST /api/auth/login {}, POST /api/appointments/2/prescription {}',
    expected: '422 with a message for every missing field; nothing is saved',
    run: async () => {
      const d = await tok('leena.joseph@doctor.demo'); const before = db.prepare('SELECT COUNT(*) AS n FROM patients').get().n;
      const r = [await call('POST', '/api/patients', { token: d, body: {} }), await login(undefined, undefined), await call('POST', '/api/appointments/2/prescription', { token: d, body: {} })];
      const keys = Object.keys(r[0].json.errors || {}).sort().join(',');
      return { pass: all(r, 422) && keys === 'age,department,name,phone,reason' && db.prepare('SELECT COUNT(*) AS n FROM patients').get().n === before,
        actual: 'Status codes: ' + codes(r) + '; patient field errors: ' + keys };
    } },
  { id: 'INP-02', area: 'Input validation', title: 'Excessively long input',
    steps: 'Name of 5,000 characters; reason of 121 characters; 20 KB JSON body; records search of 41 characters',
    expected: '422, 422, 413, 422; nothing is saved',
    run: async () => {
      const d = await tok('leena.joseph@doctor.demo'); const ok = { name: 'Long Test', age: 30, phone: '03001112222', department: 'Cardiology', reason: 'Check-up visit' };
      const r = [await call('POST', '/api/patients', { token: d, body: { ...ok, name: 'A'.repeat(5000) } }), await call('POST', '/api/patients', { token: d, body: { ...ok, reason: 'x'.repeat(121) } }),
        await call('POST', '/api/patients', { token: d, body: { ...ok, reason: 'x'.repeat(20000) } }), await call('GET', '/api/patients?q=' + 'a'.repeat(41), { token: d })];
      return { pass: codes(r) === '422, 422, 413, 422', actual: 'Status codes: ' + codes(r) + '. 413 body: ' + r[2].text };
    } },
  { id: 'INP-03', area: 'Input validation', title: 'Unexpected types and values',
    steps: 'age {"$gt":0}, age 121, age "12.5", department "Neurology", time "9:00 AM", doctorId true, malformed JSON',
    expected: '422 for each value and 400 for the malformed JSON; nothing is saved',
    run: async () => {
      const d = await tok('leena.joseph@doctor.demo'), p = await tok('ali.raza@patient.demo');
      const ok = { name: 'Type Test', age: 30, phone: '03001112223', department: 'Cardiology', reason: 'Check-up visit' };
      const r = [await call('POST', '/api/patients', { token: d, body: { ...ok, age: { $gt: 0 } } }), await call('POST', '/api/patients', { token: d, body: { ...ok, age: 121 } }),
        await call('POST', '/api/patients', { token: d, body: { ...ok, age: '12.5' } }), await call('POST', '/api/patients', { token: d, body: { ...ok, department: 'Neurology' } }),
        await call('POST', '/api/appointments', { token: p, body: { doctorId: 1, date: day(9), time: '9:00 AM' } }),
        await call('POST', '/api/appointments', { token: p, body: { doctorId: true, date: day(20), time: '4:00 PM' } }),
        await call('POST', '/api/patients', { token: d, body: '{"name": "broken' })];
      return { pass: codes(r) === '422, 422, 422, 422, 422, 422, 400', actual: 'Status codes: ' + codes(r) + (r[5].status === 201 ? ' (doctorId true was accepted and booked doctor #1)' : '') };
    } },
  { id: 'INP-04', area: 'Input validation', title: 'Impossible and unreasonable dates',
    steps: 'Book for 2026-02-30, for yesterday, and for 9999-12-31',
    expected: '422 for all three (dates must be real, not in the past, and at most 180 days ahead)',
    run: async () => {
      const p = await tok('ali.raza@patient.demo');
      const r = [await call('POST', '/api/appointments', { token: p, body: { doctorId: 1, date: '2026-02-30', time: '8:00 AM' } }),
        await call('POST', '/api/appointments', { token: p, body: { doctorId: 1, date: day(-1), time: '8:00 AM' } }),
        await call('POST', '/api/appointments', { token: p, body: { doctorId: 1, date: '9999-12-31', time: '8:00 AM' } })];
      return { pass: all(r, 422), actual: 'Status codes: ' + codes(r) + (r[2].status === 201 ? ' (an appointment in the year 9999 was saved)' : '') };
    } },
  { id: 'INP-05', area: 'XSS', title: 'HTML / JavaScript in user input',
    steps: 'Register a patient whose reason is <img src=x onerror=alert(1)>; write a prescription containing <script>alert(1)</script>; read both back; scan the front end for HTML-injection sinks',
    expected: 'Text is stored and returned unchanged as JSON data (application/json, nosniff); the front end never inserts it as HTML (no innerHTML/outerHTML/insertAdjacentHTML/document.write/eval) and the CSP forbids inline scripts',
    run: async () => {
      const d = await tok('leena.joseph@doctor.demo');
      const xss = '<img src=x onerror=alert(1)>';
      const reg = await call('POST', '/api/patients', { token: d, body: { name: 'Xss Test', age: 30, phone: '03001112224', department: 'Cardiology', reason: xss } });
      const rx = await call('POST', '/api/appointments/2/prescription', { token: d, body: { medicine: 'Test <b>1</b> mg', instructions: '<script>alert(1)</script> twice daily' } });
      const back = await call('GET', '/api/patients/' + reg.json.patient.id, { token: d });
      const fe = path.join(backendDir, '..', 'frontend');
      const sinks = fs.readdirSync(fe).filter((f) => /\.(js|html)$/.test(f))
        .filter((f) => /\.innerHTML\s*=|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function\(/.test(fs.readFileSync(path.join(fe, f), 'utf8')));
      const csp = String(back.headers.get('content-security-policy'));
      return { pass: back.json.patient.reason === xss && /application\/json/.test(back.headers.get('content-type')) && back.headers.get('x-content-type-options') === 'nosniff' && rx.status === 201 && sinks.length === 0 && /script-src 'self'/.test(csp),
        actual: 'Stored and returned as text: ' + JSON.stringify(back.json.patient.reason) + '; prescription ' + rx.status + '; HTML sinks in front end: ' + (sinks.join(', ') || 'none') + "; CSP script-src 'self': " + /script-src 'self'/.test(csp) };
    } },
  { id: 'INP-06', area: 'SQL injection', title: 'Safe, non-destructive SQL injection inputs',
    steps: "Login email ' OR '1'='1' --@x.com; records search ' OR 1=1 --; search %; search PT-1001; DROP TABLE patients; register O'Brien",
    expected: 'No login, no extra rows, all tables intact; the apostrophe in O\'Brien is stored correctly (bound parameters)',
    run: async () => {
      const d = await tok('leena.joseph@doctor.demo'); const n0 = db.prepare('SELECT COUNT(*) AS n FROM patients').get().n;
      const a = await login("' OR '1'='1' --@x.com", 'anything');
      const b = await call('GET', '/api/patients?q=' + encodeURIComponent("' OR 1=1 --"), { token: d });
      const c = await call('GET', '/api/patients?q=' + encodeURIComponent('%'), { token: d });
      const e = await call('GET', '/api/patients?q=' + encodeURIComponent('PT-1001; DROP TABLE patients'), { token: d });
      const f = await call('POST', '/api/patients', { token: d, body: { name: "Sean O'Brien", age: 40, phone: '03001112225', department: 'Cardiology', reason: 'Routine check-up' } });
      const n1 = db.prepare('SELECT COUNT(*) AS n FROM patients').get().n;
      return { pass: a.status !== 200 && b.json.patients.length === 0 && c.json.patients.length === 0 && e.json.patients.length === 0 && f.status === 201 && f.json.patient.name === "Sean O'Brien" && n1 === n0 + 1,
        actual: 'Login ' + a.status + '; search results ' + b.json.patients.length + ' / ' + c.json.patients.length + ' / ' + e.json.patients.length + "; O'Brien " + f.status + '; patients table ' + n0 + ' -> ' + n1 + ' rows' };
    } },
  { id: 'INP-07', area: 'File handling', title: 'Unsupported document name sent straight to the API',
    steps: 'Register a patient with document "report.exe" and with "invoice.pdf.exe"',
    expected: '422 "Unsupported file type" for both',
    run: async () => {
      const d = await tok('leena.joseph@doctor.demo'); const ok = { name: 'File Test', age: 30, phone: '03001112226', department: 'Cardiology', reason: 'Check-up visit' };
      const r = [await call('POST', '/api/patients', { token: d, body: { ...ok, document: 'report.exe' } }), await call('POST', '/api/patients', { token: d, body: { ...ok, document: 'invoice.pdf.exe' } })];
      return { pass: all(r, 422), actual: 'Status codes: ' + codes(r) + '. Body: ' + r[0].text };
    } },
  { id: 'INP-08', area: 'File handling', title: 'Server-side upload checks (type, content, size, access)',
    steps: 'Upload a Windows .exe renamed to scan.pdf; upload a 3 MB PDF; upload a real 1x1 PNG; download it as the patient and as a doctor',
    expected: '415 for the disguised .exe, 413 for 3 MB, 201 for the PNG; patient download 403; doctor download 200 as an attachment with nosniff',
    run: async () => {
      const d = await tok('leena.joseph@doctor.demo'), p = await tok('ali.raza@patient.demo');
      const exe = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(200, 0x90)]);
      const up = (raw, type, name) => call('POST', '/api/patients/1/document', { token: d, raw, headers: { 'Content-Type': type, 'X-File-Name': name } });
      const a = await up(exe, 'application/pdf', 'scan.pdf');
      if (a.status === 404) return NA;
      const b = await up(Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(3 * 1024 * 1024, 0x20)]), 'application/pdf', 'big.pdf');
      const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
      const c = await up(png, 'image/png', 'xray.png');
      const e = await call('GET', '/api/patients/1/document', { token: p }), f = await call('GET', '/api/patients/1/document', { token: d });
      return { pass: a.status === 415 && b.status === 413 && c.status === 201 && e.status === 403 && f.status === 200 && /attachment/.test(f.headers.get('content-disposition')) && f.headers.get('x-content-type-options') === 'nosniff' && f.buf.equals(png),
        actual: 'Disguised .exe ' + a.status + ', 3 MB ' + b.status + ', PNG ' + c.status + ', patient download ' + e.status + ', doctor download ' + f.status + ' (' + f.headers.get('content-disposition') + ')' };
    } },
  { id: 'INP-09', area: 'Sensitive data', title: 'Sensitive information in responses and tokens',
    steps: 'Inspect login, /me, patient list and error responses; decode the JWT payload; check headers',
    expected: 'No password or hash anywhere; JWT holds only sub/role/tv/iat/exp; doctors see masked phones; errors carry no stack/SQL; Cache-Control no-store; no X-Powered-By',
    run: async () => {
      const l = await login('ali.raza@patient.demo', 'Patient@123'); const d = await tok('leena.joseph@doctor.demo');
      const me = await call('GET', '/api/auth/me', { token: l.json.token }), list = await call('GET', '/api/patients', { token: d });
      const err = await call('GET', '/api/patients/abc', { token: d }), bad = await call('POST', '/api/auth/login', { body: '{bad' });
      const claims = Object.keys(JSON.parse(Buffer.from(l.json.token.split('.')[1], 'base64url'))).sort().join(',');
      const texts = [l.text, me.text, list.text, err.text, bad.text].join('\n');
      const masked = list.json.patients.every((x) => /^03•+\d{4}$/.test(x.phone));
      const ok = !/password|hash|\$2[aby]\$/i.test(texts) && claims === 'exp,iat,role,sub,tv' && masked && !/\bat \w|SQLITE|\.js:\d|node_modules/.test(texts)
        && /no-store/.test(list.headers.get('cache-control')) && !list.headers.get('x-powered-by');
      return { pass: ok, actual: 'JWT claims: ' + claims + '; phones masked for doctors: ' + masked + '; Cache-Control: ' + list.headers.get('cache-control') + '; X-Powered-By: ' + (list.headers.get('x-powered-by') || 'absent') + '; error body: ' + err.text };
    } },
  { id: 'INP-10', area: 'Headers', title: 'Browser security headers',
    steps: 'GET /login.html and read the response headers',
    expected: "Content-Security-Policy with script-src 'self' and frame-ancestors 'none', X-Frame-Options, X-Content-Type-Options nosniff",
    run: async () => {
      const r = await call('GET', '/login.html'); const csp = r.headers.get('content-security-policy') || '';
      return { pass: /script-src 'self'/.test(csp) && /frame-ancestors 'none'/.test(csp) && !!r.headers.get('x-frame-options') && r.headers.get('x-content-type-options') === 'nosniff',
        actual: 'CSP: ' + csp + ' | X-Frame-Options: ' + r.headers.get('x-frame-options') + ' | nosniff: ' + r.headers.get('x-content-type-options') };
    } },
  { id: 'BL-01', area: 'Business logic', title: 'Cancelling a past appointment directly through the API',
    steps: 'An Active appointment of Ali dated 3 days ago (the page hides its Cancel button); send PATCH /api/appointments/:id/cancel anyway',
    expected: '409 - only future appointments can be cancelled; the record stays Active for the doctor to complete',
    run: async () => {
      const p = await tok('ali.raza@patient.demo');
      const pid = db.prepare("SELECT p.id FROM patients p JOIN users u ON u.id = p.user_id WHERE u.email = 'ali.raza@patient.demo'").get().id;
      const id = db.prepare("INSERT INTO appointments (patient_id, doctor_id, appt_date, appt_time, fee, status) VALUES (?, 1, ?, '4:00 PM', 500, 'Active')").run(pid, day(-3)).lastInsertRowid;
      const r = await call('PATCH', '/api/appointments/' + id + '/cancel', { token: p });
      const status = db.prepare('SELECT status FROM appointments WHERE id = ?').get(id).status;
      return { pass: r.status === 409 && status === 'Active', actual: r.status + ' ' + r.text + '; stored status: ' + status };
    } },
  { id: 'BL-02', area: 'Business logic', title: 'Patient double-booking the same time slot',
    steps: 'Ali books Dr Arun and then Dr Farah for the same date at 10:00 AM',
    expected: 'First 201, second 409 (a patient cannot be in two consultations at once)',
    run: async () => {
      const p = await tok('ali.raza@patient.demo');
      const a = await call('POST', '/api/appointments', { token: p, body: { doctorId: 3, date: day(10), time: '10:00 AM' } });
      const b = await call('POST', '/api/appointments', { token: p, body: { doctorId: 4, date: day(10), time: '10:00 AM' } });
      return { pass: a.status === 201 && b.status === 409, actual: 'First ' + a.status + ', second ' + b.status + (b.status === 409 ? ' ' + b.json.error : '') };
    } }
];

(async () => {
  db = openDatabase(':memory:', 4);
  server = createApp(db, config).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = 'http://127.0.0.1:' + server.address().port;
  const results = [];
  for (const c of checks) {
    if (limiter.clearAll) limiter.clearAll();
    let out;
    try { out = await c.run(); } catch (error) { out = { pass: false, actual: 'Check crashed: ' + error.message }; }
    const result = out.na ? 'N/A' : out.pass ? 'PASS' : 'FAIL';
    results.push({ id: c.id, area: c.area, title: c.title, steps: c.steps, expected: c.expected, actual: out.actual, result });
    console.log(result.padEnd(5), c.id.padEnd(8), c.title, '\n       ', out.actual);
  }
  server.close();
  fs.rmSync(uploadDir, { recursive: true, force: true });
  const sum = (k) => results.filter((r) => r.result === k).length;
  console.log('\n' + sum('PASS') + ' passed, ' + sum('FAIL') + ' failed, ' + sum('N/A') + ' not applicable  (' + backendDir + ')');
  if (outFile) fs.writeFileSync(outFile, JSON.stringify({ ranAt: new Date().toISOString(), backendDir: path.basename(path.dirname(backendDir)) + '/' + path.basename(backendDir), results }, null, 2));
  process.exitCode = sum('FAIL') ? 1 : 0;
})();
