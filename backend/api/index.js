// Vercel entry point for the online demo (the local server is still started with `npm start`).
// The Express app is exported as the request handler.
//
// Vercel's file system is read-only except /tmp, so the database, uploads and the generated JWT secret live in
// /tmp: a fresh demo database is created and seeded when a function instance starts, and is reset when the
// instance is recycled. Values set in the Vercel project settings take precedence over these defaults.
const defaults = {
  DB_PATH: '/tmp/hospital.db',
  UPLOAD_DIR: '/tmp/uploads',
  DATA_DIR: '/tmp/gh-data',             // where a random JWT secret is kept when JWT_SECRET is not configured
  TRUST_PROXY: '1',                      // client address from Vercel's X-Forwarded-For (rate limiting)
  BCRYPT_ROUNDS: '10',
  API_ONLY: '1',                         // pages are served by GitHub Pages, not by this function
  CORS_ORIGINS: 'https://makki-q.github.io'  // the GitHub Pages front end
};
for (const [key, value] of Object.entries(defaults)) if (!process.env[key]) process.env[key] = value;

const config = require('../src/config');
const { openDatabase } = require('../src/db');
const { createApp } = require('../src/app');

module.exports = createApp(openDatabase(config.dbPath, config.bcryptRounds), config);
