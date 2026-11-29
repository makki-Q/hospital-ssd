// Server-side copy of the strength rules used by the front-end helper, so a weak password is
// rejected even if someone bypasses the browser.
function passwordLevel(password) {
  const v = typeof password === 'string' ? password : '';
  const groups = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9\s]/].filter((re) => re.test(v)).length;
  let score = 0;
  if (v.length >= 8) score++;
  if (v.length >= 12) score++;
  if (v.length >= 16) score++;
  if (groups >= 2) score++;
  if (groups >= 3) score++;
  if (groups === 4) score++;
  return score <= 2 ? 'Weak' : score <= 4 ? 'Moderate' : 'Strong';
}
module.exports = { passwordLevel };
