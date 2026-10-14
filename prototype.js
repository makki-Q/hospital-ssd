(function () {
  var sessionKey = 'global-hospitals-demo-session';
  var appointmentsKey = 'global-hospitals-demo-appointments-v2';
  var sessionIdleLimit = 15 * 60 * 1000;

  var doctors = [
    { name: 'Dr. Maya Patel', specialty: 'Cardiology', fee: 700 },
    { name: 'Dr. Arun Rao', specialty: 'Cardiology', fee: 650 },
    { name: 'Dr. Leena Joseph', specialty: 'General Medicine', fee: 500 },
    { name: 'Dr. Farah Khan', specialty: 'Pediatrics', fee: 550 }
  ];

  // Demo accounts. Passwords are kept only as salted SHA-256 hashes, never as plain text.
  var users = [
    {
      id: 'P-1001', name: 'Ali Raza', role: 'patient', email: 'ali.raza@patient.demo',
      salt: 'p1001-7f3a', passwordHash: '50322b679943137b24371541a920fc0e2394d21a6390d670e47b09ebe64aaa24'
    },
    {
      id: 'D-2001', name: 'Dr. Leena Joseph', role: 'doctor', email: 'leena.joseph@doctor.demo',
      salt: 'd2001-c91e', passwordHash: '14e295dc9188bc67b173ebfaa709cbb65d6ffeb7691a2953f639efc1c50b2890'
    }
  ];

  // Fictional patient records. Only P-1001 has a login; the others fill the doctor's list.
  var patients = [
    { id: 'P-1001', name: 'Ali Raza', phone: '+92 300 1234567' },
    { id: 'P-1002', name: 'Hina Malik', phone: '+92 321 7654321' },
    { id: 'P-1003', name: 'Usman Tariq', phone: '+92 333 5550198' }
  ];

  // Role-based access control: each role may perform only the actions listed here.
  var permissions = {
    patient: ['bookAppointment', 'viewOwnAppointments', 'cancelOwnAppointment', 'viewOwnPrescriptions', 'viewOwnContact'],
    doctor: ['viewAssignedAppointments', 'searchPatientByContact', 'writePrescription', 'cancelAssignedAppointment', 'registerPatient', 'viewPatientRecords']
  };
  var dashboards = { patient: 'appointments.html', doctor: 'doctor.html' };
  // Activity 3: Patient Registration and Patient Records are staff (doctor) pages.
  var pageRoles = { appointments: 'patient', doctor: 'doctor', register: 'doctor', records: 'doctor' };

  var today = new Date();
  var localToday = toDateValue(today);

  function toDateValue(date) {
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  }

  function addDays(days) {
    return toDateValue(new Date(today.getTime() + days * 86400000));
  }

  function seedAppointments() {
    return [
      { id: 'A-1001', patientId: 'P-1002', doctor: 'Dr. Leena Joseph', specialty: 'General Medicine', date: addDays(1), time: '10:00 AM', fee: 500, status: 'Active', prescription: null },
      { id: 'A-1002', patientId: 'P-1003', doctor: 'Dr. Leena Joseph', specialty: 'General Medicine', date: addDays(2), time: '12:00 PM', fee: 500, status: 'Active', prescription: null },
      { id: 'A-1003', patientId: 'P-1002', doctor: 'Dr. Maya Patel', specialty: 'Cardiology', date: addDays(3), time: '8:00 AM', fee: 700, status: 'Active', prescription: null },
      {
        id: 'A-1004', patientId: 'P-1001', doctor: 'Dr. Leena Joseph', specialty: 'General Medicine', date: addDays(-6), time: '2:00 PM', fee: 500, status: 'Completed',
        prescription: { medicine: 'Paracetamol 500 mg', instructions: 'One tablet twice daily after meals for 3 days.', writtenBy: 'Dr. Leena Joseph', writtenOn: addDays(-6) }
      }
    ];
  }

  // Activity 4 (failure handling): every storage access goes through these helpers.
  // If storage is blocked, full, or holds corrupted data, the page keeps working with
  // fallback data and shows a clear warning instead of crashing.
  var storageWarned = false;

  function storageWarning() {
    if (storageWarned) return;
    storageWarned = true;
    console.warn('Browser storage is unavailable or its data is invalid. Using fallback data.');
    var show = function () {
      var main = document.querySelector('main:not([hidden])') || document.querySelector('main');
      if (!main || document.getElementById('storage-warning')) return;
      var note = el('p', 'storage-warning', 'Storage is unavailable or its data was damaged, so sample data is shown. Changes will not be saved after you leave this page.');
      note.id = 'storage-warning';
      note.setAttribute('role', 'alert');
      main.prepend(note);
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', show); else show();
  }

  function readJSON(key, fallback, isValid) {
    var raw;
    try { raw = sessionStorage.getItem(key); } catch (error) { storageWarning(); return fallback; }
    if (raw === null) return fallback;
    try {
      var value = JSON.parse(raw);
      if (!isValid || isValid(value)) return value;
    } catch (error) { /* fall through to the warning */ }
    storageWarning();
    return fallback;
  }

  function writeJSON(key, value) {
    try {
      sessionStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (error) {
      storageWarning();
      return false;
    }
  }

  function removeKey(key) {
    try { sessionStorage.removeItem(key); } catch (error) { /* nothing stored to remove */ }
  }

  function isList(value) { return Array.isArray(value); }

  var memoryAppointments = null;

  function loadAppointments() {
    var stored = readJSON(appointmentsKey, null, isList);
    if (stored) return stored;
    if (!memoryAppointments) {
      memoryAppointments = seedAppointments();
      writeJSON(appointmentsKey, memoryAppointments);
    }
    return memoryAppointments;
  }

  function saveAppointments(appointments) {
    memoryAppointments = appointments;
    writeJSON(appointmentsKey, appointments);
  }

  function findPatient(id) {
    return patients.find(function (item) { return item.id === id; });
  }

  function phoneDigits(phone) {
    return phone.replace(/\D/g, '').slice(-10);
  }

  // Doctors see only the country code and last four digits of a patient's contact number.
  function maskPhone(phone) {
    return phone.slice(0, 3) + phone.slice(3).replace(/\d(?=(?:\D*\d){4})/g, '•');
  }

  function hashPassword(salt, password) {
    var bytes = new TextEncoder().encode(salt + ':' + password);
    return crypto.subtle.digest('SHA-256', bytes).then(function (digest) {
      return Array.from(new Uint8Array(digest)).map(function (b) { return b.toString(16).padStart(2, '0'); }).join('');
    });
  }

  function readSession() {
    var session;
    try { session = JSON.parse(sessionStorage.getItem(sessionKey)); } catch (error) { session = null; }
    if (!session || !session.userId) return null;
    if (Date.now() - session.lastActive > sessionIdleLimit) {
      removeKey(sessionKey);
      return null;
    }
    return session;
  }

  // The role always comes from the user record, not from anything stored in the session.
  function currentUser() {
    var session = readSession();
    if (!session) return null;
    return users.find(function (item) { return item.id === session.userId; }) || null;
  }

  function touchSession() {
    var session = readSession();
    if (!session) return;
    session.lastActive = Date.now();
    writeJSON(sessionKey, session);
  }

  function can(user, action) {
    return Boolean(user && permissions[user.role] && permissions[user.role].indexOf(action) !== -1);
  }

  function deny(message) {
    var alert = document.getElementById('security-alert');
    if (alert) {
      alert.textContent = message;
      alert.hidden = false;
    }
    console.warn(message);
    return { ok: false, denied: true, message: message };
  }

  // Restricted function: only a Doctor may write a prescription, and only for their own appointments.
  function writePrescription(appointmentId, medicine, instructions) {
    var user = currentUser();
    if (!can(user, 'writePrescription')) {
      return deny('Access Denied: only a doctor can write prescriptions.');
    }
    var appointments = loadAppointments();
    var appointment = appointments.find(function (item) { return item.id === appointmentId; });
    if (!appointment || appointment.doctor !== user.name) {
      return deny('Access Denied: you can only prescribe for your own appointments.');
    }
    if (appointment.status !== 'Active') {
      return { ok: false, message: 'This appointment cannot receive a new prescription.' };
    }
    medicine = String(medicine || '').trim();
    instructions = String(instructions || '').trim();
    if (!medicine || !instructions) {
      return { ok: false, message: 'Enter the medicine and the instructions.' };
    }
    appointment.prescription = { medicine: medicine, instructions: instructions, writtenBy: user.name, writtenOn: localToday };
    appointment.status = 'Completed';
    saveAppointments(appointments);
    return { ok: true, message: 'Prescription saved for ' + findPatient(appointment.patientId).name + '.' };
  }

  // Exposed so the role check can be tried from the browser console with the wrong role.
  // The Activity 3 modules (modules.js) reuse the same session, role checks and storage helpers.
  window.GlobalHospitalsDemo = {
    writePrescription: writePrescription,
    currentUser: currentUser,
    can: can,
    deny: deny,
    readJSON: readJSON,
    writeJSON: writeJSON,
    el: el
  };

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

  var menuToggle = document.querySelector('.menu-toggle');
  if (menuToggle) {
    menuToggle.addEventListener('click', function () {
      var expanded = this.getAttribute('aria-expanded') === 'true';
      this.setAttribute('aria-expanded', String(!expanded));
      document.getElementById('site-nav').classList.toggle('is-open', !expanded);
    });
  }

  var page = document.body.dataset.page;

  if (page === 'login') {
    var signedIn = currentUser();
    if (signedIn) {
      window.location.replace(dashboards[signedIn.role]);
      return;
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

    // Login -> identify user -> identify role -> open that role's dashboard.
    document.getElementById('login-form').addEventListener('submit', function (event) {
      event.preventDefault();
      var status = document.getElementById('login-status');
      if (!window.crypto || !crypto.subtle) {
        status.textContent = 'Secure sign-in needs https, localhost, or a local file. Open the prototype from one of those.';
        return;
      }
      var email = document.getElementById('email').value.trim().toLowerCase();
      var user = users.find(function (item) { return item.email === email; });
      status.textContent = 'Checking your details...';
      hashPassword(user ? user.salt : 'unknown', password.value).then(function (hash) {
        if (!user || hash !== user.passwordHash) {
          status.textContent = 'Invalid email or password.';
          password.value = '';
          return;
        }
        // If the session cannot be stored, say so instead of looping back to the login page.
        if (!writeJSON(sessionKey, { userId: user.id, loginAt: Date.now(), lastActive: Date.now() })) {
          status.textContent = 'Sign-in is unavailable because browser storage is blocked. Allow site data for this page and try again.';
          return;
        }
        window.location.replace(dashboards[user.role]);
      });
    });
  }

  var requiredRole = pageRoles[page];
  if (!requiredRole) return;

  var user = currentUser();
  if (!user) {
    window.location.replace('login.html');
    return;
  }

  // A page restored from the back/forward cache after logout must not stay on screen.
  window.addEventListener('pageshow', function (event) {
    if (event.persisted && !currentUser()) window.location.replace('login.html');
  });
  document.addEventListener('click', touchSession);
  document.addEventListener('keydown', touchSession);

  document.getElementById('logout-button').addEventListener('click', function () {
    removeKey(sessionKey);
    window.location.replace('login.html');
  });

  if (user.role !== requiredRole) {
    document.getElementById('access-denied-message').textContent =
      'You are signed in as ' + user.name + ' (' + user.role + '). This page is only for ' + requiredRole + 's.';
    document.getElementById('access-denied-link').href = dashboards[user.role];
    document.getElementById('access-denied').hidden = false;
    console.warn('Access Denied: ' + user.role + ' tried to open the ' + requiredRole + ' dashboard.');
    return;
  }

  document.getElementById('protected-content').hidden = false;
  document.getElementById('welcome-name').textContent = user.name;
  var appointments = loadAppointments();

  if (page === 'appointments') {
    var patient = findPatient(user.id);
    document.getElementById('profile-id').textContent = patient.id;
    document.getElementById('profile-name').textContent = patient.name;
    document.getElementById('profile-phone').textContent = patient.phone;

    var specialty = document.getElementById('specialty');
    var doctor = document.getElementById('doctor');
    var fee = document.getElementById('fee');
    var appointmentDate = document.getElementById('date');
    appointmentDate.min = localToday;

    specialty.addEventListener('change', function () {
      doctor.replaceChildren(new Option('Select a doctor', '', true, true));
      doctors.filter(function (item) { return item.specialty === specialty.value; }).forEach(function (item) {
        doctor.add(new Option(item.name, item.name));
      });
      doctor.disabled = false;
      fee.value = 'Select a doctor';
    });

    doctor.addEventListener('change', function () {
      var selectedDoctor = doctors.find(function (item) { return item.name === doctor.value; });
      fee.value = selectedDoctor ? '$' + selectedDoctor.fee : 'Select a doctor';
    });

    var list = document.getElementById('appointment-list');
    var emptyState = document.getElementById('empty-state');
    var prescriptionList = document.getElementById('prescription-list');
    var prescriptionEmpty = document.getElementById('prescription-empty');

    var renderPatient = function () {
      // A patient only ever sees their own records.
      var mine = appointments.filter(function (item) { return item.patientId === user.id; });
      list.replaceChildren();
      emptyState.hidden = mine.length > 0;
      mine.forEach(function (request) {
        var item = el('li', 'appointment-item');
        var details = el('div');
        var side = el('div', 'item-side');
        details.append(
          el('h3', '', request.doctor + ' / ' + request.specialty),
          el('p', '', request.date + ' at ' + request.time),
          statusPill(request.status)
        );
        side.append(el('span', 'appointment-fee', '$' + request.fee));
        if (request.status === 'Active' && request.date >= localToday) {
          var cancel = el('button', 'button-small', 'Cancel');
          cancel.type = 'button';
          cancel.dataset.cancel = request.id;
          side.append(cancel);
        }
        item.append(details, side);
        list.append(item);
      });

      var prescribed = mine.filter(function (item) { return item.prescription; });
      prescriptionList.replaceChildren();
      prescriptionEmpty.hidden = prescribed.length > 0;
      prescribed.forEach(function (request) {
        var item = el('li', 'appointment-item');
        var details = el('div');
        details.append(el('h3', '', request.doctor + ' / ' + request.date), prescriptionNote(request.prescription));
        item.append(details);
        prescriptionList.append(item);
      });
    };

    list.addEventListener('click', function (event) {
      var id = event.target.dataset.cancel;
      if (!id) return;
      var target = appointments.find(function (item) { return item.id === id; });
      if (!can(user, 'cancelOwnAppointment') || !target || target.patientId !== user.id) {
        deny('Access Denied: you can only cancel your own appointments.');
        return;
      }
      target.status = 'Cancelled by patient';
      saveAppointments(appointments);
      renderPatient();
      document.getElementById('appointment-status').textContent = 'Appointment with ' + target.doctor + ' cancelled.';
    });

    renderPatient();
    document.getElementById('appointment-form').addEventListener('submit', function (event) {
      event.preventDefault();
      var status = document.getElementById('appointment-status');
      if (!can(user, 'bookAppointment')) {
        deny('Access Denied: only patients can request appointments.');
        return;
      }
      var selectedDoctor = doctors.find(function (item) { return item.name === doctor.value; });
      if (!selectedDoctor || appointmentDate.value < localToday) {
        status.textContent = 'Choose a doctor and a valid future date.';
        return;
      }
      appointments.push({
        id: 'A-' + Date.now(),
        patientId: user.id,
        specialty: specialty.value,
        doctor: selectedDoctor.name,
        date: appointmentDate.value,
        time: document.getElementById('time').value,
        fee: selectedDoctor.fee,
        status: 'Active',
        prescription: null
      });
      saveAppointments(appointments);
      renderPatient();
      status.textContent = 'Appointment request sent to ' + selectedDoctor.name + '.';
      this.reset();
      doctor.replaceChildren(new Option('Choose a department first', '', true, true));
      doctor.disabled = true;
      fee.value = 'Select a doctor';
      appointmentDate.min = localToday;
    });
  }

  if (page === 'doctor') {
    var assignedList = document.getElementById('assigned-list');
    var assignedEmpty = document.getElementById('assigned-empty');
    var prescriptionSelect = document.getElementById('prescription-appointment');
    var prescriptionStatus = document.getElementById('prescription-status');

    // A doctor only sees appointments booked with them.
    var assigned = function () {
      return appointments.filter(function (item) { return item.doctor === user.name; });
    };

    var renderDoctor = function () {
      var mine = assigned();
      assignedList.replaceChildren();
      assignedEmpty.hidden = mine.length > 0;
      mine.forEach(function (request) {
        var patientRecord = findPatient(request.patientId);
        var item = el('li', 'appointment-item');
        var details = el('div');
        var side = el('div', 'item-side');
        details.append(
          el('h3', '', patientRecord.name),
          el('p', '', request.date + ' at ' + request.time + ' · Contact ' + maskPhone(patientRecord.phone)),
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
      mine.filter(function (item) { return item.status === 'Active'; }).forEach(function (item) {
        prescriptionSelect.add(new Option(findPatient(item.patientId).name + ' — ' + item.date + ' ' + item.time, item.id));
      });
    };

    assignedList.addEventListener('click', function (event) {
      var prescribeId = event.target.dataset.prescribe;
      var cancelId = event.target.dataset.cancel;
      if (prescribeId) {
        prescriptionSelect.value = prescribeId;
        document.getElementById('prescribe').scrollIntoView({ behavior: 'smooth' });
        document.getElementById('medicine').focus({ preventScroll: true });
      }
      if (cancelId) {
        var target = appointments.find(function (item) { return item.id === cancelId; });
        if (!can(user, 'cancelAssignedAppointment') || !target || target.doctor !== user.name) {
          deny('Access Denied: you can only cancel your own appointments.');
          return;
        }
        target.status = 'Cancelled by doctor';
        saveAppointments(appointments);
        renderDoctor();
      }
    });

    document.getElementById('search-form').addEventListener('submit', function (event) {
      event.preventDefault();
      var result = document.getElementById('search-result');
      var query = phoneDigits(document.getElementById('search-phone').value);
      result.replaceChildren();
      if (query.length < 10) {
        result.textContent = 'Enter the full contact number, for example 0321 7654321.';
        return;
      }
      var visits = assigned().filter(function (item) { return phoneDigits(findPatient(item.patientId).phone) === query; });
      if (!visits.length) {
        result.textContent = 'No patient with that number has an appointment with you.';
        return;
      }
      var found = findPatient(visits[0].patientId);
      result.append(
        el('strong', '', found.name + ' (' + found.id + ')'),
        el('p', '', 'Contact ' + maskPhone(found.phone) + ' · ' + visits.length + ' appointment' + (visits.length > 1 ? 's' : '') + ' with you')
      );
    });

    document.getElementById('prescription-form').addEventListener('submit', function (event) {
      event.preventDefault();
      var outcome = writePrescription(prescriptionSelect.value, document.getElementById('medicine').value, document.getElementById('instructions').value);
      prescriptionStatus.textContent = outcome.message;
      if (!outcome.ok) return;
      appointments = loadAppointments();
      this.reset();
      renderDoctor();
    });

    renderDoctor();
  }
}());
