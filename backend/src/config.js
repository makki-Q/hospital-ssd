// Central configuration. Secrets come from the environment or are generated on first start;
// nothing secret is written in the source code.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const dataDir = process.env.DATA_DIR || path.join(__dirname, '..', 'data');

function loadJwtSecret() {
  if (process.env.JWT_SECRET && process.env.JWT_SECRET.length >= 32) return process.env.JWT_SECRET;
  fs.mkdirSync(dataDir, { recursive: true });
  const file = path.join(dataDir, '.jwt-secret');
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
  const secret = crypto.randomBytes(48).toString('hex');
  fs.writeFileSync(file, secret, { mode: 0o600 });
  return secret;
}

module.exports = {
  port: Number(process.env.PORT) || 3000,
  host: process.env.HOST || '127.0.0.1',
  dbPath: process.env.DB_PATH || path.join(__dirname, '..', 'data', 'hospital.db'),
  jwtSecret: loadJwtSecret(),
  jwtExpiresIn: '30m',
  bcryptRounds: Number(process.env.BCRYPT_ROUNDS) || 12,
  frontendDir: path.join(__dirname, '..', '..', 'frontend'),
  // Uploaded supporting documents live outside the web root, so they are only reachable through the
  // authenticated download endpoint and are never served as static files.
  uploadDir: process.env.UPLOAD_DIR || path.join(__dirname, '..', 'uploads'),
  // Online deployment only (GitHub Pages front end + API on Vercel). Locally both stay empty/off:
  // the pages and the API share one origin, so no cross-origin access is allowed at all.
  corsOrigins: (process.env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean),
  // Behind the hosting proxy, the client address comes from X-Forwarded-For (needed by the rate limiters).
  trustProxy: process.env.TRUST_PROXY === '1',
  // Online deployment: serve only the API (no static pages).
  apiOnly: process.env.API_ONLY === '1'
};
