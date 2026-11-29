// Activity 6: the only place the front end talks to the backend.
// Sends the JWT in the Authorization header and turns every outcome (success, validation error,
// 401/403, server down) into one predictable object so pages can show clear messages.
(function () {
  'use strict';
  var TOKEN_KEY = 'gh-session';

  function getToken() { try { return sessionStorage.getItem(TOKEN_KEY); } catch (e) { return null; } }
  function setToken(token) { try { sessionStorage.setItem(TOKEN_KEY, token); return true; } catch (e) { return false; } }
  function clearToken() { try { sessionStorage.removeItem(TOKEN_KEY); } catch (e) { /* nothing to clear */ } }

  // Reads the expiry for convenience only. The server is what actually enforces it.
  function tokenExpired() {
    var token = getToken();
    if (!token) return true;
    try {
      var payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
      return !payload.exp || payload.exp * 1000 <= Date.now();
    } catch (e) { return true; }
  }

  var PUBLIC_PAGES = ['login', 'signup'];
  var OFFLINE = { ok: false, status: 0, error: 'Cannot reach the server. Check that the backend is running.', errors: {} };

  // A 401 on a protected page means the session is over: drop the token and go to the login page.
  function failure(res, data) {
    if (res.status === 401 && PUBLIC_PAGES.indexOf(document.body.dataset.page) === -1) {
      clearToken();
      window.location.replace('login.html');
    }
    return { ok: false, status: res.status, error: (data && data.error) || 'The request failed.', errors: (data && data.errors) || {} };
  }

  function send(method, path, body, contentType, extraHeaders) {
    var headers = { Accept: 'application/json' };
    var token = getToken();
    if (token) headers.Authorization = 'Bearer ' + token;
    Object.keys(extraHeaders || {}).forEach(function (k) { headers[k] = extraHeaders[k]; });
    var options = { method: method, headers: headers };
    if (body !== undefined) { headers['Content-Type'] = contentType; options.body = body; }
    return fetch((window.GH_API_BASE || '') + path, options);
  }

  function request(method, path, body) {
    return send(method, path, body === undefined ? undefined : JSON.stringify(body), 'application/json').then(function (res) {
      return res.text().then(function (text) {
        var data = null;
        try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
        if (res.ok) return { ok: true, status: res.status, data: data };
        return failure(res, data);
      });
    }, function () { return OFFLINE; });
  }

  // Final activity: the supporting document is sent as the raw request body. The server checks the declared
  // type, the extension, the first bytes of the file and the 2 MB limit again.
  function upload(path, file) {
    return send('POST', path, file, file.type || 'application/octet-stream', { 'X-File-Name': encodeURIComponent(file.name) }).then(function (res) {
      return res.text().then(function (text) {
        var data = null;
        try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
        return res.ok ? { ok: true, status: res.status, data: data } : failure(res, data);
      });
    }, function () { return OFFLINE; });
  }

  // Downloads need the Authorization header, so the file is fetched here and handed to the browser as a blob.
  function download(path, fallbackName) {
    return send('GET', path).then(function (res) {
      if (!res.ok) return res.json().catch(function () { return null; }).then(function (data) { return failure(res, data); });
      return res.blob().then(function (blob) {
        var link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = fallbackName || 'document';
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(function () { URL.revokeObjectURL(link.href); }, 1000);
        return { ok: true, status: res.status };
      });
    }, function () { return OFFLINE; });
  }

  window.GHApi = {
    get: function (path) { return request('GET', path); },
    post: function (path, body) { return request('POST', path, body === undefined ? {} : body); },
    put: function (path, body) { return request('PUT', path, body === undefined ? {} : body); },
    patch: function (path, body) { return request('PATCH', path, body === undefined ? {} : body); },
    del: function (path) { return request('DELETE', path); },
    upload: upload, download: download,
    getToken: getToken, setToken: setToken, clearToken: clearToken, tokenExpired: tokenExpired
  };
}());
