// Global Hospitals front end (Activities 6-8): every page talks to the backend through api.js.
// Nothing sensitive is kept in the browser except the session JWT in sessionStorage.
(function () {
  var G = window.GHSecurity;
  var api = window.GHApi;
  var page = document.body.dataset.page;

  var dashboards = { patient: 'appointments.html', doctor: 'doctor.html' };
  // Which role may open which page (the backend enforces this again on every API call).
  var pageRoles = { appointments: 'patient', doctor: 'doctor', register: 'doctor', records: 'doctor' };

  function toDateValue(date) {
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  }
  var localToday = toDateValue(new Date());

  // Every piece of server or user text is shown through el(), which uses textContent, so the
  // browser treats it as plain text and never parses it as HTML.
  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function statusPill(status) {
    var tone = status === 'Active' ? 'status-active' : status === 'Completed' ? 'status-completed' : 'status-cancelled';
    return el('span', 'status-pill ' + tone, status);
  }

  function prescriptionNote(prescription) {
    var note = el('div', 'prescription-note');
    note.append(
      el('strong', '', prescription.medicine),
      el('p', '', prescription.instructions),
      el('small', '', 'Prescribed by ' + prescription.writtenBy + ' on ' + prescription.writtenOn)
    );
    return note;
  }

  // A banner for problems that stop the page working (for example the backend is not running).
  function showFatal(message) {
    var banner = document.getElementById('storage-warning') || el('p', 'storage-warning');
    banner.id = 'storage-warning';
    banner.setAttribute('role', 'alert');
    banner.textContent = message;
    document.body.prepend(banner);
  }

  // A visible message for a refused action (403) so the person knows why nothing happened.
  function showAlert(message) {
    var alertBox = document.getElementById('security-alert');
    if (alertBox) { alertBox.textContent = message; alertBox.hidden = false; }
  }

  // Shows server validation messages next to their fields when the field exists on the page.
  function applyFieldErrors(errors, map) {
    var shown = [];
    Object.keys(errors || {}).forEach(function (key) {
      var input = document.getElementById((map && map[key]) || key);
      if (input) { G.setError(input, errors[key]); shown.push(key); }
    });
    return shown.length > 0;
  }

  function messageFor(res) {
    var detail = Object.keys(res.errors || {}).map(function (k) { return res.errors[k]; })[0];
    return detail || res.error;
  }

  var menuToggle = document.querySelector('.menu-toggle');
  if (menuToggle) {
    menuToggle.addEventListener('click', function () {
      var expanded = this.getAttribute('aria-expanded') === 'true';
      this.setAttribute('aria-expanded', String(!expanded));
      document.getElementById('site-nav').classList.toggle('is-open', !expanded);
    });
  }

  // ---------- Login ----------
  if (page === 'login') {
    if (api.getToken() && !api.tokenExpired()) {
      api.get('/api/auth/me').then(function (res) {
        if (res.ok) window.location.replace(dashboards[res.data.role]);
      });
    }

    var password = document.getElementById('password');
    var passwordToggle = document.getElementById('password-toggle');
    passwordToggle.addEventListener('click', function () {
      var show = password.type === 'password';
      password.type = show ? 'text' : 'password';
      this.textContent = show ? 'Hide' : 'Show';
      this.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
      this.setAttribute('aria-pressed', String(show));
    });

    G.watch(document.getElementById('login-form'));
    document.getElementById('login-form').addEventListener('submit', function (event) {
      event.preventDefault();
      var status = document.getElementById('login-status');
      var submit = this.querySelector('button[type=submit]');
      var checked = G.validate([
        { input: document.getElementById('email'), key: 'email', label: 'Email address', max: 254, pattern: /^[^\s@]+@[^\s@]+\.[^\s@]+$/, message: 'Enter a valid email address, for example name@example.com.' },
        { input: password, key: 'password', label: 'Password', raw: true, max: 128 }
      ]);
      if (!checked.ok) { status.textContent = ''; return; }
      status.textContent = 'Checking your details...';
      submit.disabled = true;
      // The server checks the password against its bcrypt hash and returns a signed JWT.
      api.post('/api/auth/login', { email: checked.values.email.toLowerCase(), password: password.value }).then(function (res) {
        submit.disabled = false;
        if (!res.ok) {
          status.textContent = res.status === 422 ? 'Please check the highlighted fields.' : res.error;
          password.value = '';
          return;
        }
        if (!api.setToken(res.data.token)) {
          status.textContent = 'Sign-in is unavailable because browser storage is blocked. Allow site data for this page and try again.';
          return;
        }
        window.location.replace(dashboards[res.data.user.role]);
      });
    });
  }

  // ---------- Patient sign-up (Module 1, final activity) ----------
  if (page === 'signup') {
    var signupForm = document.getElementById('signup-form');
    var signupPassword = document.getElementById('password');
    var signupMeter = document.getElementById('signup-meter');
    var signupStrength = document.getElementById('signup-strength');
    var signupStatus = document.getElementById('signup-status');
    G.watch(signupForm);

    signupPassword.addEventListener('input', function () {
      if (!signupPassword.value) { signupStrength.textContent = ''; signupMeter.removeAttribute('data-level'); return; }
      var result = window.checkPasswordStrength(signupPassword.value);
      signupMeter.setAttribute('data-level', result.level);
      signupStrength.textContent = 'Password strength: ' + result.level + ' (' + result.score + '/' + result.maximumScore + '). ' + result.message;
    });

    signupForm.addEventListener('submit', function (event) {
      event.preventDefault();
      var submit = this.querySelector('button[type=submit]');
      signupStatus.className = 'form-status';
      var checked = G.validate([
        { input: document.getElementById('name'), key: 'name', label: 'Full name', min: 3, max: 60, pattern: /^[A-Za-z][A-Za-z .'-]*$/, message: "Full name may contain only letters, spaces, . ' and -, and must start with a letter." },
        { input: document.getElementById('age'), key: 'age', label: 'Age', max: 3, pattern: /^\d{1,3}$/, message: 'Age must be a whole number.', custom: function (v) { return +v > 120 ? 'Age must be between 0 and 120.' : ''; } },
        { input: document.getElementById('phone'), key: 'phone', label: 'Phone', pattern: /^03\d{9}$/, message: 'Phone must be 11 digits starting with 03 (for example 03001234567).' },
        { input: document.getElementById('email'), key: 'email', label: 'Email address', max: 254, pattern: /^[^\s@]+@[^\s@]+\.[^\s@]+$/, message: 'Enter a valid email address, for example name@example.com.' },
        { input: signupPassword, key: 'password', label: 'Password', raw: true, min: 8, max: 64,
          custom: function (v) {
            if (new TextEncoder().encode(v).length > 72) return 'Password is too long. Use at most 72 bytes (fewer accented or special characters).';
            return window.checkPasswordStrength(v).level === 'Weak' ? 'This password is too weak. Use a longer password with more variety.' : '';
          } },
        { input: document.getElementById('confirm'), key: 'confirm', label: 'Confirmation', raw: true, custom: function (v) { return v === signupPassword.value ? '' : 'The two passwords do not match.'; } }
      ]);
      if (!checked.ok) { signupStatus.className = 'form-status is-error'; signupStatus.textContent = 'Please correct the highlighted fields.'; return; }
      var v = checked.values;
      submit.disabled = true;
      signupStatus.textContent = 'Creating your account...';
      api.post('/api/auth/register', { name: v.name, age: v.age, phone: v.phone, email: v.email.toLowerCase(), password: v.password }).then(function (res) {
        submit.disabled = false;
        if (!res.ok) {
          signupStatus.className = 'form-status is-error';
          var shown = applyFieldErrors(res.errors);
          signupStatus.textContent = shown ? 'The server rejected some fields. Please correct them.' : res.error;
          return;
        }
        if (!api.setToken(res.data.token)) {
          signupStatus.className = 'form-status is-success';
          signupStatus.textContent = 'Account created. Browser storage is blocked, so please allow site data and sign in.';
          return;
        }
        window.location.replace(dashboards.patient);
      });
    });
  }

  // ---------- Protected pages ----------
  var requiredRole = pageRoles[page];
  var readyResolve;
  window.GHApp = {
    el: el, api: api, showAlert: showAlert, showFatal: showFatal, applyFieldErrors: applyFieldErrors, messageFor: messageFor,
    ready: new Promise(function (resolve) { readyResolve = resolve; })
  };
  if (!requiredRole) { readyResolve(null); return; }

  function leave() {
    api.clearToken();
    G.clearUiState();
    window.location.replace('login.html');
  }

  if (!api.getToken() || api.tokenExpired()) { readyResolve(null); leave(); return; }

  // A page restored from the back/forward cache after logout must not stay on screen.
  window.addEventListener('pageshow', function (event) {
    if (event.persisted && !api.getToken()) window.location.replace('login.html');
  });

  // Log out revokes the token on the server, then clears the browser token and the on-screen state.
  document.getElementById('logout-button').addEventListener('click', function () {
    api.post('/api/auth/logout').then(leave);
  });

  // When the token expires while the page is open, clean up and go back to the login page.
  window.setInterval(function () { if (api.tokenExpired()) leave(); }, 30000);

  api.get('/api/auth/me').then(function (res) {
    if (!res.ok) {
      readyResolve(null);
      if (res.status === 0) showFatal(res.error);
      return;
    }
    var user = res.data;
    if (user.role !== requiredRole) {
      document.getElementById('access-denied-message').textContent =
        'You are signed in as ' + user.name + ' (' + user.role + '). This page is only for ' + requiredRole + 's.';
      document.getElementById('access-denied-link').href = dashboards[user.role];
      document.getElementById('access-denied').hidden = false;
      readyResolve(null);
      return;
    }
    document.getElementById('protected-content').hidden = false;
    document.getElementById('welcome-name').textContent = user.name;
    readyResolve(user);
    if (page === 'appointments') startPatientPage(user);
    if (page === 'doctor') startDoctorPage(user);
  });

  // ---------- Patient dashboard (Module 2: Appointments and Prescriptions) ----------
  function startPatientPage(user) {
    if (user.patient) {
      document.getElementById('profile-id').textContent = user.patient.ref;
      document.getElementById('profile-name').textContent = user.patient.name;
      document.getElementById('profile-phone').textContent = user.patient.phone;
    }

    var doctors = [];
    var specialty = document.getElementById('specialty');
    var doctor = document.getElementById('doctor');
    var fee = document.getElementById('fee');
    var appointmentDate = document.getElementById('date');
    var status = document.getElementById('appointment-status');
    // Same window as the server: from today up to 180 days ahead.
    var latestDate = toDateValue(new Date(Date.now() + 180 * 86400000));
    appointmentDate.min = localToday;
    appointmentDate.max = latestDate;

    function fillDoctors() {
      doctor.replaceChildren(new Option(doctors.length ? 'Select a doctor' : 'Loading doctors...', '', true, true));
      doctors.filter(function (item) { return item.specialty === specialty.value; }).forEach(function (item) {
        doctor.add(new Option(item.name, String(item.id)));
      });
      doctor.disabled = false;
      fee.value = 'Select a doctor';
    }

    // The doctor list and fees come from the database, not from the page. On a slow connection the user may pick
    // a department before the list arrives, so the doctor menu is filled again once it does.
    api.get('/api/doctors').then(function (r) {
      if (!r.ok) { showFatal(r.error); return; }
      doctors = r.data.doctors;
      if (specialty.value) fillDoctors();
    });

    specialty.addEventListener('change', fillDoctors);
    doctor.addEventListener('change', function () {
      var chosen = doctors.find(function (item) { return String(item.id) === doctor.value; });
      fee.value = chosen ? '$' + chosen.fee : 'Select a doctor';
    });

    var list = document.getElementById('appointment-list');
    var emptyState = document.getElementById('empty-state');
    var prescriptionList = document.getElementById('prescription-list');
    var prescriptionEmpty = document.getElementById('prescription-empty');

    function render(appointments) {
      list.replaceChildren();
      emptyState.hidden = appointments.length > 0;
      appointments.forEach(function (request) {
        var item = el('li', 'appointment-item');
        var details = el('div');
        var side = el('div', 'item-side');
        details.append(
          el('h3', '', request.doctor.name + ' / ' + request.doctor.specialty),
          el('p', '', request.date + ' at ' + request.time),
          statusPill(request.status)
        );
        side.append(el('span', 'appointment-fee', '$' + request.fee));
        if (request.status === 'Active' && request.date >= localToday) {
          var move = el('button', 'button-small button-quiet', 'Reschedule');
          move.type = 'button';
          move.dataset.reschedule = request.id;
          var cancel = el('button', 'button-small', 'Cancel');
          cancel.type = 'button';
          cancel.dataset.cancel = request.id;
          side.append(move, cancel);
        }
        item.append(details, side);
        list.append(item);
      });

      var prescribed = appointments.filter(function (item) { return item.prescription; });
      prescriptionList.replaceChildren();
      prescriptionEmpty.hidden = prescribed.length > 0;
      prescribed.forEach(function (request) {
        var item = el('li', 'appointment-item');
        var details = el('div');
        details.append(el('h3', '', request.doctor.name + ' / ' + request.date), prescriptionNote(request.prescription));
        item.append(details);
        prescriptionList.append(item);
      });
    }

    function load() {
      return api.get('/api/appointments').then(function (r) {
        if (r.ok) render(r.data.appointments); else showFatal(r.error);
      });
    }

    // Reschedule (final activity): a small inline form under the chosen appointment.
    function openReschedule(item, id) {
      var existing = list.querySelector('.reschedule-form');
      if (existing) existing.remove();
      var form = el('form', 'reschedule-form form-stack');
      form.noValidate = true;
      var dateLabel = el('label', '', 'New date'); dateLabel.htmlFor = 'reschedule-date';
      var dateInput = el('input'); dateInput.type = 'date'; dateInput.id = 'reschedule-date'; dateInput.min = localToday; dateInput.max = latestDate;
      var timeLabel = el('label', '', 'New time'); timeLabel.htmlFor = 'reschedule-time';
      var timeSelect = el('select'); timeSelect.id = 'reschedule-time';
      timeSelect.add(new Option('Select a time', '', true, true));
      ['8:00 AM', '10:00 AM', '12:00 PM', '2:00 PM', '4:00 PM'].forEach(function (t) { timeSelect.add(new Option(t, t)); });
      var save = el('button', 'button-small', 'Save new time'); save.type = 'submit';
      var close = el('button', 'button-small button-quiet', 'Close'); close.type = 'button';
      var message = el('p', 'form-status'); message.setAttribute('role', 'status');
      var buttons = el('div', 'form-actions'); buttons.append(save, close);
      form.append(dateLabel, dateInput, timeLabel, timeSelect, buttons, message);
      item.append(form);
      dateInput.focus();
      close.addEventListener('click', function () { form.remove(); });
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        if (!dateInput.value || !timeSelect.value) { message.className = 'form-status is-error'; message.textContent = 'Choose the new date and time.'; return; }
        api.patch('/api/appointments/' + encodeURIComponent(id) + '/reschedule', { date: dateInput.value, time: timeSelect.value }).then(function (r) {
          if (!r.ok) {
            message.className = 'form-status is-error';
            message.textContent = r.status === 403 ? 'Access Denied: ' + r.error : messageFor(r);
            return;
          }
          status.className = 'form-status is-success';
          status.textContent = 'Appointment with ' + r.data.appointment.doctor.name + ' moved to ' + r.data.appointment.date + ' at ' + r.data.appointment.time + '.';
          load();
        });
      });
    }

    list.addEventListener('click', function (event) {
      if (event.target.dataset.reschedule) { openReschedule(event.target.closest('li'), event.target.dataset.reschedule); return; }
      var id = event.target.dataset.cancel;
      if (!id) return;
      api.patch('/api/appointments/' + encodeURIComponent(id) + '/cancel').then(function (r) {
        if (r.status === 403) { showAlert('Access Denied: ' + r.error); return; }
        status.className = 'form-status ' + (r.ok ? 'is-success' : 'is-error');
        status.textContent = r.ok ? 'Appointment with ' + r.data.appointment.doctor.name + ' cancelled.' : r.error;
        load();
      });
    });

    document.getElementById('appointment-form').addEventListener('submit', function (event) {
      event.preventDefault();
      var form = this;
      if (!doctor.value || !appointmentDate.value || !document.getElementById('time').value) {
        status.className = 'form-status is-error';
        status.textContent = 'Choose a department, a doctor, a date and a time.';
        return;
      }
      api.post('/api/appointments', { doctorId: Number(doctor.value), date: appointmentDate.value, time: document.getElementById('time').value }).then(function (r) {
        if (!r.ok) {
          status.className = 'form-status is-error';
          status.textContent = r.status === 403 ? 'Access Denied: ' + r.error : messageFor(r);
          return;
        }
        status.className = 'form-status is-success';
        status.textContent = 'Appointment request sent to ' + r.data.appointment.doctor.name + '.';
        form.reset();
        doctor.replaceChildren(new Option('Choose a department first', '', true, true));
        doctor.disabled = true;
        fee.value = 'Select a doctor';
        appointmentDate.min = localToday;
        appointmentDate.max = latestDate;
        load();
      });
    });

    load();
  }

  // ---------- Doctor dashboard (Module 2: Appointments and Prescriptions) ----------
  function startDoctorPage() {
    var assignedList = document.getElementById('assigned-list');
    var assignedEmpty = document.getElementById('assigned-empty');
    var prescriptionSelect = document.getElementById('prescription-appointment');
    var prescriptionStatus = document.getElementById('prescription-status');

    function render(appointments) {
      assignedList.replaceChildren();
      assignedEmpty.hidden = appointments.length > 0;
      appointments.forEach(function (request) {
        var item = el('li', 'appointment-item');
        var details = el('div');
        var side = el('div', 'item-side');
        details.append(
          el('h3', '', request.patient.name),
          el('p', '', request.date + ' at ' + request.time + ' \u00b7 Contact ' + request.patient.phone),
          statusPill(request.status)
        );
        if (request.prescription) details.append(prescriptionNote(request.prescription));
        if (request.status === 'Active') {
          var prescribe = el('button', 'button-small', 'Prescribe');
          prescribe.type = 'button';
          prescribe.dataset.prescribe = request.id;
          side.append(prescribe);
          var cancel = el('button', 'button-small button-quiet', 'Cancel');
          cancel.type = 'button';
          cancel.dataset.cancel = request.id;
          side.append(cancel);
        }
        item.append(details, side);
        assignedList.append(item);
      });

      prescriptionSelect.replaceChildren(new Option('Select an appointment', '', true, true));
      appointments.filter(function (item) { return item.status === 'Active'; }).forEach(function (item) {
        prescriptionSelect.add(new Option(item.patient.name + ' \u2014 ' + item.date + ' ' + item.time, String(item.id)));
      });
    }

    function load() {
      return api.get('/api/appointments').then(function (r) {
        if (r.ok) render(r.data.appointments); else showFatal(r.error);
      });
    }

    assignedList.addEventListener('click', function (event) {
      var prescribeId = event.target.dataset.prescribe;
      var cancelId = event.target.dataset.cancel;
      if (prescribeId) {
        prescriptionSelect.value = prescribeId;
        document.getElementById('prescribe').scrollIntoView({ behavior: 'smooth' });
        document.getElementById('medicine').focus({ preventScroll: true });
      }
      if (cancelId) {
        api.patch('/api/appointments/' + encodeURIComponent(cancelId) + '/cancel').then(function (r) {
          if (r.status === 403) showAlert('Access Denied: ' + r.error);
          load();
        });
      }
    });

    document.getElementById('search-form').addEventListener('submit', function (event) {
      event.preventDefault();
      var result = document.getElementById('search-result');
      var phone = G.clean(document.getElementById('search-phone').value);
      result.replaceChildren();
      if (!/^[0-9+\s-]{10,16}$/.test(phone)) {
        result.textContent = 'Enter the contact number using digits only, for example 0321 7654321.';
        return;
      }
      api.get('/api/appointments/search?phone=' + encodeURIComponent(phone)).then(function (r) {
        if (!r.ok) { result.textContent = messageFor(r); return; }
        if (!r.data.patient) { result.textContent = 'No patient with that number has an appointment with you.'; return; }
        result.append(
          el('strong', '', r.data.patient.name + ' (' + r.data.patient.ref + ')'),
          el('p', '', 'Contact ' + r.data.patient.phone + ' \u00b7 ' + r.data.visits + ' appointment' + (r.data.visits > 1 ? 's' : '') + ' with you')
        );
      });
    });

    var prescriptionForm = document.getElementById('prescription-form');
    G.watch(prescriptionForm);
    prescriptionForm.addEventListener('submit', function (event) {
      event.preventDefault();
      var form = this;
      var id = prescriptionSelect.value;
      prescriptionStatus.className = 'form-status';
      if (!id) { prescriptionStatus.className = 'form-status is-error'; prescriptionStatus.textContent = 'Select an appointment first.'; return; }
      var medicine = G.clean(document.getElementById('medicine').value);
      var instructions = G.clean(document.getElementById('instructions').value);
      if (!medicine || !instructions) { prescriptionStatus.className = 'form-status is-error'; prescriptionStatus.textContent = 'Enter the medicine and the instructions.'; return; }
      if (medicine.length < 3 || medicine.length > 80) { prescriptionStatus.className = 'form-status is-error'; prescriptionStatus.textContent = 'Medicine and dose must be 3-80 characters.'; return; }
      if (instructions.length < 10 || instructions.length > 240) { prescriptionStatus.className = 'form-status is-error'; prescriptionStatus.textContent = 'Instructions must be 10-240 characters.'; return; }
      api.post('/api/appointments/' + encodeURIComponent(id) + '/prescription', { medicine: medicine, instructions: instructions }).then(function (r) {
        prescriptionStatus.className = 'form-status ' + (r.ok ? 'is-success' : 'is-error');
        if (r.status === 403) { showAlert('Access Denied: ' + r.error); }
        prescriptionStatus.textContent = r.ok ? 'Prescription saved for ' + r.data.appointment.patient.name + '.' : messageFor(r);
        if (!r.ok) return;
        form.reset();
        load();
      });
    });

    load();
  }
}());
