const express = require('express');
const helmet = require('helmet');
const { authenticate } = require('./middleware/auth');

function createApp(db, config) {
  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', 1);

  // CORS for the online deployment: only the listed front-end origin(s) may call the API from a browser.
  // Tokens travel in the Authorization header (no cookies), so credentials mode is not needed.
  const allowed = config.corsOrigins || [];
  if (allowed.length) {
    app.use('/api', (req, res, next) => {
      const origin = req.headers.origin;
      if (origin && allowed.indexOf(origin) !== -1) {
        res.set('Access-Control-Allow-Origin', origin);
        res.set('Vary', 'Origin');
        res.set('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE');
        res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type, Accept, X-File-Name');
        res.set('Access-Control-Max-Age', '600');
      }
      if (req.method === 'OPTIONS') return res.status(origin && allowed.indexOf(origin) !== -1 ? 204 : 403).end();
      next();
    });
  }
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'"], imgSrc: ["'self'", 'data:'],
        objectSrc: ["'none'"], baseUri: ["'none'"], formAction: ["'self'"], frameAncestors: ["'none'"]
      }
    }
  }));
  app.use(express.json({ limit: '10kb' }));
  app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

  const auth = authenticate(db, config);
  app.get('/api/health', (req, res) => res.json({ status: 'ok' }));
  app.use('/api/auth', require('./routes/auth')(db, config, auth));
  app.use('/api/patients', auth, require('./routes/patients')(db, config));
  app.use('/api/appointments', auth, require('./routes/appointments')(db));
  app.get('/api/doctors', auth, (req, res) => {
    res.json({ doctors: db.prepare('SELECT d.id, u.name, d.specialty, d.fee FROM doctors d JOIN users u ON u.id = d.user_id ORDER BY u.name').all() });
  });

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));
  if (config.apiOnly) {
    // Online deployment: the pages are on GitHub Pages, so this server only answers API requests.
    app.get('/', (req, res) => res.json({ service: 'Global Hospitals API', status: 'ok', frontend: 'https://makki-q.github.io/hospital-ssd/' }));
    app.use((req, res) => res.status(404).json({ error: 'Not found.' }));
  } else {
    app.use(express.static(config.frontendDir, { index: 'index.html' }));
  }

  // Last-resort handler: details go to the server log only, never to the client.
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'The request body is not valid JSON.' });
    if (err.type === 'entity.too.large') {
      const upload = /\/document$/.test(req.path);
      return res.status(413).json({ error: upload ? 'The file is too large. The maximum size is 2 MB.' : 'The request body is too large.' });
    }
    console.error('[error]', req.method, req.path, err.message);
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
  });
  return app;
}
module.exports = { createApp };
