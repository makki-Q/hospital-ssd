// Small in-memory brute-force guards (single-server demo; a shared store such as Redis would be used in production).
//
//   login per account : 5 failed sign-ins per address + email in 15 minutes   (Activity 6)
//   login per address : 20 failed sign-ins per address in 15 minutes, any emails (Final activity: stops password spraying)
//   password change   : 5 wrong "current password" attempts per user in 15 minutes (Final activity: stolen-token guessing)
//   sign-up           : 5 new accounts per address per hour (Final activity: account-creation flooding)
const WINDOW_MS = 15 * 60 * 1000;

function createCounter(max, windowMs) {
  const entries = new Map();
  const live = (key) => {
    const entry = entries.get(key);
    if (entry && Date.now() - entry.first > windowMs) { entries.delete(key); return null; }
    return entry || null;
  };
  return {
    isBlocked: (key) => { const e = live(key); return !!e && e.count >= max; },
    record: (key) => { const e = live(key); if (e) e.count++; else entries.set(key, { count: 1, first: Date.now() }); },
    reset: (key) => entries.delete(key),
    clear: () => entries.clear(),
    // Old entries are removed so the maps cannot grow without limit.
    prune: () => { for (const key of entries.keys()) live(key); }
  };
}

const perAccount = createCounter(5, WINDOW_MS);
const perAddress = createCounter(20, WINDOW_MS);
const passwordChange = createCounter(5, WINDOW_MS);
const signup = createCounter(5, 60 * 60 * 1000);
const counters = [perAccount, perAddress, passwordChange, signup];
setInterval(() => counters.forEach((c) => c.prune()), 5 * 60 * 1000).unref();

const accountKey = (req, email) => req.ip + '|' + String(email || '').toLowerCase();

module.exports = {
  isBlocked: (req, email) => perAddress.isBlocked(req.ip) || perAccount.isBlocked(accountKey(req, email)),
  recordFailure: (req, email) => { perAddress.record(req.ip); perAccount.record(accountKey(req, email)); },
  reset: (req, email) => perAccount.reset(accountKey(req, email)),
  passwordChange: {
    isBlocked: (userId) => passwordChange.isBlocked(String(userId)),
    recordFailure: (userId) => passwordChange.record(String(userId)),
    reset: (userId) => passwordChange.reset(String(userId))
  },
  signup: { isBlocked: (req) => signup.isBlocked(req.ip), record: (req) => signup.record(req.ip) },
  clearAll: () => counters.forEach((c) => c.clear())
};
