const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const validate = require('../validate');
const limiter = require('../middleware/loginLimiter');
const { passwordLevel } = require('../passwordStrength');

module.exports = function (db, config, authenticate) {
  const router = express.Router();
  const byEmail = db.prepare('SELECT * FROM users WHERE email = ?');
  const patientOfUser = db.prepare('SELECT id, name, age, phone FROM patients WHERE user_id = ?');
  const setPassword = db.prepare('UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?');
  const getUser = db.prepare('SELECT id, token_version, password_hash FROM users WHERE id = ?');
  const addUser = db.prepare("INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, 'patient')");
  const addPatient = db.prepare(`INSERT INTO patients (user_id, name, age, phone, department, reason, registered_by)
    VALUES (?, ?, ?, ?, 'General Medicine', 'Registered through the patient portal', NULL)`);
  // Compared against when the email is unknown, so timing does not reveal which emails exist.
  const dummyHash = bcrypt.hashSync('not-a-real-password', config.bcryptRounds);

  const sign = (user) => jwt.sign({ sub: user.id, role: user.role, tv: user.token_version },
    config.jwtSecret, { algorithm: 'HS256', expiresIn: config.jwtExpiresIn });

  // POST /api/auth/login - verify credentials on the server and return a signed JWT.
  router.post('/login', async (req, res, next) => {
    try {
      const checked = validate.login(req.body || {});
      if (!checked.ok) return res.status(422).json({ error: 'Validation failed.', errors: checked.errors });
      const { email, password } = checked.value;
      if (limiter.isBlocked(req, email)) return res.status(429).json({ error: 'Too many failed sign-in attempts. Try again in 15 minutes.' });
      const user = byEmail.get(email);
      // bcrypt only uses the first 72 bytes. A longer password can never be a stored one, so it always fails
      // (instead of matching any password that merely shares the first 72 bytes).
      const tooLong = Buffer.byteLength(password, 'utf8') > validate.BCRYPT_MAX_BYTES;
      const ok = (await bcrypt.compare(tooLong ? '' : password, user ? user.password_hash : dummyHash)) && !tooLong;
      if (!user || !ok) {
        limiter.recordFailure(req, email);
        return res.status(401).json({ error: 'Invalid email or password.' });
      }
      limiter.reset(req, email);
      res.json({ token: sign(user), tokenType: 'Bearer', expiresIn: config.jwtExpiresIn, user: { id: user.id, name: user.name, role: user.role } });
    } catch (error) { next(error); }
  });

  // POST /api/auth/register - public patient self-registration (Module 1). Creates the login account and the
  // linked patient record in one transaction, so the new patient can book appointments straight away.
  router.post('/register', async (req, res, next) => {
    try {
      if (limiter.signup.isBlocked(req)) return res.status(429).json({ error: 'Too many accounts were created from this address. Try again later.' });
      const checked = validate.signup(req.body || {});
      if (!checked.ok) return res.status(422).json({ error: 'Validation failed.', errors: checked.errors });
      const v = checked.value;
      if (passwordLevel(v.password) === 'Weak') {
        return res.status(422).json({ error: 'Validation failed.', errors: { password: 'This password is too weak. Use a longer password with more variety.' } });
      }
      const hash = await bcrypt.hash(v.password, config.bcryptRounds);
      let user;
      try {
        user = db.transaction(() => {
          const id = addUser.run(v.name, v.email, hash).lastInsertRowid;
          addPatient.run(id, v.name, v.age, v.phone);
          return { id, name: v.name, role: 'patient', token_version: 0 };
        })();
      } catch (error) {
        // Same message for a used email and an existing name + phone, so the form cannot be used to look people up.
        if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') {
          return res.status(409).json({ error: 'An account could not be created with these details. If you already have an account, sign in; if you were registered at the front desk, ask staff for help.' });
        }
        throw error;
      }
      limiter.signup.record(req);
      res.status(201).json({ message: 'Account created.', token: sign(user), tokenType: 'Bearer', expiresIn: config.jwtExpiresIn, user: { id: user.id, name: user.name, role: user.role } });
    } catch (error) { next(error); }
  });

  // GET /api/auth/me - who the token belongs to (protected).
  router.get('/me', authenticate, (req, res) => {
    const out = { id: req.user.id, name: req.user.name, role: req.user.role, patient: null };
    if (req.user.role === 'patient') {
      const p = patientOfUser.get(req.user.id);
      if (p) out.patient = { ref: 'PT-' + (1000 + p.id), name: p.name, phone: p.phone };
    }
    res.json(out);
  });

  // POST /api/auth/logout - protected; bumps token_version so this token (and older ones) stop working.
  router.post('/logout', authenticate, (req, res) => {
    db.prepare('UPDATE users SET token_version = token_version + 1 WHERE id = ?').run(req.user.id);
    res.json({ message: 'Signed out.' });
  });

  // POST /api/auth/change-password - protected; old tokens stop working afterwards.
  // Wrong current passwords are counted per user, so a stolen token cannot be used to guess the password.
  router.post('/change-password', authenticate, async (req, res, next) => {
    try {
      if (limiter.passwordChange.isBlocked(req.user.id)) {
        return res.status(429).json({ error: 'Too many incorrect attempts. Try again in 15 minutes.' });
      }
      const checked = validate.passwordChange(req.body || {});
      if (!checked.ok) return res.status(422).json({ error: 'Validation failed.', errors: checked.errors });
      const { currentPassword, newPassword } = checked.value;
      const user = getUser.get(req.user.id);
      if (!(await bcrypt.compare(currentPassword, user.password_hash))) {
        limiter.passwordChange.recordFailure(req.user.id);
        return res.status(400).json({ error: 'Validation failed.', errors: { currentPassword: 'Current password is incorrect.' } });
      }
      limiter.passwordChange.reset(req.user.id);
      if (newPassword === currentPassword) {
        return res.status(422).json({ error: 'Validation failed.', errors: { newPassword: 'The new password must be different from the current one.' } });
      }
      if (passwordLevel(newPassword) === 'Weak') {
        return res.status(422).json({ error: 'Validation failed.', errors: { newPassword: 'This password is too weak. Use a longer password with more variety.' } });
      }
      setPassword.run(await bcrypt.hash(newPassword, config.bcryptRounds), user.id);
      const fresh = getUser.get(user.id);
      res.json({ message: 'Password changed.', token: sign({ id: user.id, role: req.user.role, token_version: fresh.token_version }) });
    } catch (error) { next(error); }
  });

  return router;
};
