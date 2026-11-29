// Activity 5: shared front-end security helpers (loaded before prototype.js / modules.js).
// These checks are a first layer only. A real system must repeat every one of them on the server.
(function () {
  'use strict';

  var CONTROL_CHARS = /[\u0000-\u001F\u007F-\u009F\u200B-\u200D\uFEFF]/g;

  // ---------- Task 1: input cleaning and validation ----------

  // Remove control/zero-width characters, collapse repeated spaces, trim both ends.
  function clean(value) {
    return String(value === null || value === undefined ? '' : value)
      .replace(CONTROL_CHARS, ' ').replace(/\s+/g, ' ').trim();
  }

  function errorNode(input) {
    var id = input.id + '-error';
    var node = document.getElementById(id);
    if (!node) {
      node = document.createElement('p');
      node.id = id;
      node.className = 'field-error';
      node.setAttribute('role', 'alert');
      node.hidden = true;
      input.after(node);
    }
    return node;
  }

  // Show (or clear, when message is empty) the validation message under one field.
  function setError(input, message) {
    var node = errorNode(input);
    if (message) {
      node.textContent = message;          // textContent: the message is data, never HTML
      node.hidden = false;
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', node.id);
    } else {
      node.textContent = '';
      node.hidden = true;
      input.removeAttribute('aria-invalid');
      input.removeAttribute('aria-describedby');
    }
    return !message;
  }

  // rules: [{ input, key, label, required, min, max, pattern, message, custom, raw }]
  // raw:true keeps the value exactly as typed (used for passwords, where spaces may be intentional).
  function validate(rules) {
    var ok = true, first = null, values = {};
    rules.forEach(function (r) {
      var value = r.raw ? r.input.value : clean(r.input.value);
      if (!r.raw) r.input.value = value;   // show the user the trimmed value
      var msg = '';
      if (!value) msg = r.required === false ? '' : r.label + ' is required.';
      else if (r.min && value.length < r.min) msg = r.label + ' must be at least ' + r.min + ' characters.';
      else if (r.max && value.length > r.max) msg = r.label + ' must be at most ' + r.max + ' characters.';
      else if (r.pattern && !r.pattern.test(value)) msg = r.message;
      else if (r.custom) msg = r.custom(value) || '';
      setError(r.input, msg);
      if (msg && !first) first = r.input;
      values[r.key || r.input.id] = value;
      ok = ok && !msg;
    });
    if (first) first.focus();
    return { ok: ok, values: values };
  }

  // Clear a field's message as soon as the user edits it again.
  function watch(form) {
    form.addEventListener('input', function (event) {
      var target = event.target;
      if (target.getAttribute && target.getAttribute('aria-invalid') === 'true') setError(target, '');
    });
  }

  // ---------- Task 3: client-side file validation (initial screening only) ----------

  var FILE_RULES = {
    extensions: ['pdf', 'jpg', 'jpeg', 'png'],
    mimeTypes: ['application/pdf', 'image/jpeg', 'image/png'],
    maxBytes: 2 * 1024 * 1024,
    maxNameLength: 100
  };

  function formatSize(bytes) {
    return bytes >= 1048576 ? (bytes / 1048576).toFixed(2) + ' MB' : Math.max(1, Math.round(bytes / 1024)) + ' KB';
  }

  // Returns an error message, or '' when the file passes. The content is never read or trusted.
  function checkFile(file) {
    if (!file) return '';
    var name = String(file.name || '');
    if (name.length > FILE_RULES.maxNameLength) return 'The file name is too long (maximum ' + FILE_RULES.maxNameLength + ' characters).';
    var dot = name.lastIndexOf('.');
    var ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
    if (FILE_RULES.extensions.indexOf(ext) === -1) {
      return 'Unsupported file type' + (ext ? ' ".' + clean(ext).slice(0, 10) + '"' : '') + '. Allowed types: PDF, JPG, JPEG, PNG.';
    }
    if (file.size === 0) return 'The selected file is empty.';
    if (file.size > FILE_RULES.maxBytes) return 'The file is too large (' + formatSize(file.size) + '). The maximum size is ' + formatSize(FILE_RULES.maxBytes) + '.';
    if (file.type && FILE_RULES.mimeTypes.indexOf(file.type) === -1) return 'The file type reported by the browser does not match an allowed type.';
    return '';
  }

  // ---------- Task 4: sensitive information handling ----------

  // Lists what is in browser storage and flags anything that looks like a credential.
  function auditStorage() {
    var report = { stores: {}, suspicious: [], jwtStored: [] };
    ['sessionStorage', 'localStorage'].forEach(function (name) {
      var store;
      try { store = window[name]; } catch (error) { return; }
      var keys = [];
      for (var i = 0; i < store.length; i++) {
        var key = store.key(i);
        var value = store.getItem(key) || '';
        keys.push(key);
        // The session JWT is the one expected entry; it is reported separately and is never a password.
        if (/^[\w-]+\.[\w-]+\.[\w-]*$/.test(value)) { report.jwtStored.push(name + ':' + key); continue; }
        if (/pass(word)?|pwd|secret|token|private|api[-_]?key|hash|salt/i.test(key) ||
            /"(password|passwordHash|salt|secret|token|apiKey)"\s*:/i.test(value)) {
          report.suspicious.push(name + ':' + key);
        }
      }
      report.stores[name] = keys;
    });
    return report;
  }

  // Empty every form, status message and rendered list, and hide protected content (used by log out).
  function clearUiState() {
    document.querySelectorAll('form').forEach(function (form) { form.reset(); });
    document.querySelectorAll('input, textarea').forEach(function (field) {
      if (field.type !== 'button' && field.type !== 'submit') field.value = '';
    });
    document.querySelectorAll('.form-status, .field-error, .search-result, .strength-text, .file-info, .security-alert, #result-count, #welcome-name, .detail-list dd')
      .forEach(function (node) { node.textContent = ''; });
    document.querySelectorAll('.appointment-list').forEach(function (list) { list.replaceChildren(); });
    document.querySelectorAll('.strength').forEach(function (bar) { bar.removeAttribute('data-level'); });
    var protectedArea = document.getElementById('protected-content');
    if (protectedArea) protectedArea.hidden = true;
  }

  window.GHSecurity = {
    clean: clean, setError: setError, validate: validate, watch: watch,
    checkFile: checkFile, formatSize: formatSize, fileRules: FILE_RULES,
    auditStorage: auditStorage, clearUiState: clearUiState
  };

  // ---------- Task 5: password strength feedback (uses the instructor's unmodified helper) ----------

  var newPassword = document.getElementById('new-password');
  if (newPassword && typeof window.checkPasswordStrength === 'function') {
    var confirmPassword = document.getElementById('confirm-password');
    var meter = document.getElementById('strength-meter');
    var strengthText = document.getElementById('password-strength');
    var passwordForm = document.getElementById('password-form');
    var passwordStatus = document.getElementById('password-status');

    newPassword.addEventListener('input', function () {
      passwordStatus.textContent = '';
      if (!newPassword.value) {
        strengthText.textContent = '';
        meter.removeAttribute('data-level');
        return;
      }
      var result = window.checkPasswordStrength(newPassword.value);
      meter.setAttribute('data-level', result.level);
      strengthText.textContent = 'Password strength: ' + result.level + ' (' + result.score + '/' + result.maximumScore + '). ' + result.message;
    });

    watch(passwordForm);
    var currentPassword = document.getElementById('current-password');
    passwordForm.addEventListener('submit', function (event) {
      event.preventDefault();
      passwordStatus.className = 'form-status';
      var checked = validate([
        { input: currentPassword, key: 'currentPassword', label: 'Current password', raw: true, max: 128 },
        { input: newPassword, key: 'newPassword', label: 'New password', raw: true, min: 8, max: 64 },
        { input: confirmPassword, key: 'confirm', label: 'Confirmation', raw: true, custom: function (v) { return v === newPassword.value ? '' : 'The two passwords do not match.'; } }
      ]);
      if (!checked.ok) return;
      if (window.checkPasswordStrength(newPassword.value).level === 'Weak') {
        setError(newPassword, 'This password is too weak. Use a longer password with more variety.');
        newPassword.focus();
        return;
      }
      // The backend verifies the current password and stores only a bcrypt hash of the new one.
      window.GHApi.post('/api/auth/change-password', { currentPassword: currentPassword.value, newPassword: newPassword.value }).then(function (res) {
        if (!res.ok) {
          var fields = res.errors || {};
          if (fields.currentPassword) setError(currentPassword, fields.currentPassword);
          if (fields.newPassword) setError(newPassword, fields.newPassword);
          passwordStatus.className = 'form-status is-error';
          passwordStatus.textContent = fields.currentPassword || fields.newPassword ? 'Please correct the highlighted fields.' : res.error;
          return;
        }
        window.GHApi.setToken(res.data.token); // the old token was revoked by the server
        passwordForm.reset();
        strengthText.textContent = '';
        meter.removeAttribute('data-level');
        passwordStatus.className = 'form-status is-success';
        passwordStatus.textContent = 'Password changed. Your other sessions were signed out.';
      });
    });
  }
}());
