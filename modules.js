// Activity 3 modules: Patient Registration (register.html) and Patient Records (records.html).
// prototype.js runs first: it checks the session and the role for these pages and shows
// "Access Denied" to anyone who is not a doctor. This file reuses its helpers.
(function () {
  var app = window.GlobalHospitalsDemo;
  var page = document.body.dataset.page;
  var storeKey = 'global-hospitals-demo-patients';
  var neededPermission = { register: 'registerPatient', records: 'viewPatientRecords' }[page];
  var user = app && app.currentUser();

  // The page guard in prototype.js has already redirected or denied; do not load any data.
  if (!user || !neededPermission || !app.can(user, neededPermission)) return;

  var el = app.el;
  var sample = [
    { ref: 'PT-1001', name: 'Ayesha Malik', age: 34, phone: '03001234567', department: 'Cardiology', reason: 'Chest discomfort follow-up', date: '2026-10-01', registeredBy: 'Front desk' },
    { ref: 'PT-1002', name: 'Hassan Raza', age: 8, phone: '03111234567', department: 'Pediatrics', reason: 'Seasonal fever', date: '2026-10-03', registeredBy: 'Front desk' },
    { ref: 'PT-1003', name: 'Sana Iqbal', age: 52, phone: '03211234567', department: 'General Medicine', reason: 'Routine check-up', date: '2026-10-05', registeredBy: 'Front desk' }
  ];

  function isPatientList(value) {
    return Array.isArray(value) && value.every(function (p) {
      return p && typeof p.ref === 'string' && typeof p.name === 'string' && typeof p.phone === 'string';
    });
  }

  // Activity 4: corrupted or blocked storage falls back to the sample list instead of crashing.
  var patients = app.readJSON(storeKey, sample.slice(), isPatientList);
  function save() { app.writeJSON(storeKey, patients); }

  // Same rule as the doctor dashboard: show only the first two and last four digits.
  function maskPhone(phone) {
    return phone.slice(0, 2) + phone.slice(2, -4).replace(/\d/g, '•') + phone.slice(-4);
  }

  function renderList(target, items, emptyEl, withDetails) {
    target.replaceChildren();
    emptyEl.hidden = items.length > 0;
    items.forEach(function (p) {
      var li = el('li', 'appointment-item'), box = el('div');
      box.append(el('h3', '', p.name + ' (' + p.ref + ')'), el('p', '', p.department + ' / Registered ' + p.date));
      var detail = el('p', 'patient-detail', 'Age ' + p.age + ' / Phone ' + maskPhone(p.phone) + ' / Reason: ' + p.reason + ' / Registered by ' + (p.registeredBy || 'Front desk'));
      detail.hidden = true;
      box.append(detail);
      li.append(box);
      if (withDetails) {
        var btn = el('button', 'link-button', 'View details');
        btn.type = 'button';
        btn.addEventListener('click', function () {
          detail.hidden = !detail.hidden;
          btn.textContent = detail.hidden ? 'View details' : 'Hide details';
        });
        li.append(btn);
      } else { li.append(el('span', 'appointment-fee', 'New')); }
      target.append(li);
    });
  }

  // ---------- Module 1: Patient Registration ----------
  if (page === 'register') {
    var form = document.getElementById('register-form'), status = document.getElementById('register-status');
    var list = document.getElementById('recent-list'), empty = document.getElementById('empty-state');
    function showRecent() { renderList(list, patients.slice(-3).reverse(), empty, false); }
    showRecent();
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      // Function-level check, so calling this from the console with another role does nothing.
      if (!app.can(app.currentUser(), 'registerPatient')) {
        app.deny('Access Denied: only staff can register patients.');
        return;
      }
      var v = {
        name: document.getElementById('name').value.trim().replace(/\s+/g, ' '), age: form.age.value.trim(), phone: form.phone.value.trim(),
        department: form.department.value, reason: form.reason.value.trim()
      };
      var err = '';
      if (!/^[A-Za-z][A-Za-z .'-]{2,59}$/.test(v.name)) err = 'Enter a full name (3-60 letters, no digits).';
      else if (!/^\d{1,3}$/.test(v.age) || +v.age < 0 || +v.age > 120) err = 'Age must be a whole number from 0 to 120.';
      else if (!/^03\d{9}$/.test(v.phone)) err = 'Phone must be 11 digits starting with 03 (e.g. 03001234567).';
      else if (!v.department) err = 'Select a department.';
      else if (v.reason.length < 5 || v.reason.length > 120) err = 'Reason for visit must be 5-120 characters.';
      else if (patients.some(function (p) { return p.phone === v.phone && p.name.toLowerCase() === v.name.toLowerCase(); })) err = 'This patient is already registered.';
      status.className = 'form-status ' + (err ? 'is-error' : 'is-success');
      if (err) { status.textContent = err; return; }
      var ref = 'PT-' + (1001 + patients.length);
      patients.push({ ref: ref, name: v.name, age: +v.age, phone: v.phone, department: v.department, reason: v.reason, date: new Date().toISOString().slice(0, 10), registeredBy: user.name });
      save(); showRecent(); form.reset();
      status.textContent = 'Registered successfully. Reference number: ' + ref;
    });
  }

  // ---------- Module 2: Patient Records ----------
  if (page === 'records') {
    var q = document.getElementById('search'), dept = document.getElementById('dept-filter');
    var rlist = document.getElementById('records-list'), rempty = document.getElementById('empty-state');
    var count = document.getElementById('result-count'), rstatus = document.getElementById('search-status');
    function apply() {
      var term = q.value.trim().toLowerCase();
      if (term.length > 40) { rstatus.className = 'form-status is-error'; rstatus.textContent = 'Search is limited to 40 characters.'; return; }
      rstatus.textContent = '';
      var out = patients.filter(function (p) {
        return (!dept.value || p.department === dept.value) && (!term || p.name.toLowerCase().indexOf(term) > -1 || p.ref.toLowerCase().indexOf(term) > -1);
      });
      count.textContent = out.length + ' of ' + patients.length + ' records';
      renderList(rlist, out, rempty, true);
    }
    q.addEventListener('input', apply); dept.addEventListener('change', apply);
    document.getElementById('clear-filters').addEventListener('click', function () { q.value = ''; dept.value = ''; apply(); });
    apply();
  }
}());
