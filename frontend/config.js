// Where the API lives.
// Locally (npm start) the backend serves these pages, so the API is on the same origin and the base is ''.
// On GitHub Pages, which can only host static files, the pages call the backend deployed on Vercel.
// The backend only accepts cross-origin requests from https://makki-q.github.io (CORS allow-list).
window.GH_API_BASE = /(^|\.)github\.io$/.test(window.location.hostname) ? 'https://global-hospitals-api.vercel.app' : '';
