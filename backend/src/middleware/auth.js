const jwt = require('jsonwebtoken');

const UNAUTHENTICATED = { error: 'Authentication required. Send a valid token.' };
const BAD_TOKEN = { error: 'Invalid or expired token.' };

// Verifies the "Authorization: Bearer <jwt>" header on every protected route.
// Missing, malformed, expired, re-signed or tampered tokens are all rejected with 401.
function authenticate(db, config) {
  const findUser = db.prepare('SELECT id, name, email, role, token_version FROM users WHERE id = ?');
  return function (req, res, next) {
    const header = req.headers.authorization;
    if (!header) return res.status(401).json(UNAUTHENTICATED);
    const match = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*)$/.exec(header);
    if (!match) return res.status(401).json(BAD_TOKEN);
    let payload;
    try {
      // Only HS256 is accepted, which also blocks "alg: none" tokens.
      payload = jwt.verify(match[1], config.jwtSecret, { algorithms: ['HS256'] });
    } catch (error) {
      return res.status(401).json(BAD_TOKEN);
    }
    // The role is always read from the database, never trusted from the token alone.
    const user = findUser.get(payload.sub);
    if (!user || user.token_version !== payload.tv) return res.status(401).json(BAD_TOKEN);
    req.user = { id: user.id, name: user.name, email: user.email, role: user.role };
    next();
  };
}

// Role-based authorization for a route.
function requireRole(...roles) {
  return function (req, res, next) {
    if (!req.user || roles.indexOf(req.user.role) === -1) {
      return res.status(403).json({ error: 'You do not have permission to perform this action.' });
    }
    next();
  };
}

module.exports = { authenticate, requireRole };
