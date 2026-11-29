// Module 1 (Member 1): Patient Registration (register.html) and Patient Records (records.html),
// backed by the /api/patients endpoints. prototype.js has already checked the JWT and the role.
// Final activity: the supporting document is really uploaded, and records can be updated, deleted and
// their document downloaded. Every value is shown with textContent (through el()).
(function () {
  var app = window.GHApp;
  var G = window.GHSecurity;
  var page = document.body.dataset.page;
  if (!app || (page !== 'register' && page !== 'records')) return;
  var api = app.api, el = app.el;
  var NAME = { pattern: /^[A-Za-z][A-Za-z .'-]*$/, message: "Full name may contain only letters, spaces, . ' and -, and must start with a letter." };
  var DEPARTMENTS = ['Cardiology', 'General Medicine', 'Pediatrics'];

  function detailText(p) {
    return 'Age ' + p.age + ' / Phone ' + p.phone + ' / Reason: ' + p.reason + ' / Document: ' + (p.document || 'none') +
      ' / Registered by ' + p.registeredBy + ' / Appointments: ' + p.appointments + (p.portalAccount ? ' / Has a patient portal account' : '');
  }

  function patientRules(prefix, phoneRequired) {
    var f = function (id) { return document.getElementById(prefix + id); };
    return [
      { input: f('name'), key: 'name', label: 'Full name', min: 3, max: 60, pattern: NAME.pattern, message: NAME.message },
      { input: f('age'), key: 'age', label: 'Age', max: 3, pattern: /^\d{1,3}$/, message: 'Age must be a whole number.', custom: function (v) { return +v > 120 ? 'Age must be between 0 and 120.' : ''; } },
      { input: f('phone'), key: 'phone', label: 'Phone', required: phoneRequired, pattern: /^03\d{9}$/, message: 'Phone must be 11 digits starting with 03 (for example 03001234567).' },
      { input: f('department'), key: 'department', label: 'Department' },
      { input: f('reason'), key: 'reason', label: 'Reason for visit', min: 5, max: 120 }
    ];
  }

  app.ready.then(function (user) {
    if (!user) return;

    // ---------- Patient Registration ----------
    if (page === 'register') {
      var form = document.getElementById('register-form'), status = document.getElementById('register-status');
      var list = document.getElementById('recent-list'), empty = document.getElementById('empty-state');
      var attachment = document.getElementById('attachment'), fileInfo = document.getElementById('file-info');
      G.watch(form);

      function showRecent() {
        api.get('/api/patients').then(function (r) {
          if (!r.ok) { status.className = 'form-status is-error'; status.textContent = r.error; return; }
          list.replaceChildren();
          empty.hidden = r.data.patients.length > 0;
          r.data.patients.slice(0, 3).forEach(function (p) {
            var li = el('li', 'appointment-item'), box = el('div');
            box.append(el('h3', '', p.name + ' (' + p.ref + ')'), el('p', '', p.department + ' / Registered ' + p.registeredOn + (p.hasFile ? ' / Document on file' : '')));
            li.append(box, el('span', 'appointment-fee', 'New'));
            list.append(li);
          });
        });
      }
      showRecent();

      // File screening in the browser (Activity 5). The server checks type, content and size again on upload.
      attachment.addEventListener('change', function () {
        var file = attachment.files[0], problem = G.checkFile(file);
        fileInfo.textContent = '';
        if (problem) { G.setError(attachment, problem); attachment.value = ''; return; }
        G.setError(attachment, '');
        if (file) fileInfo.textContent = 'Selected: ' + file.name + ' (' + G.formatSize(file.size) + ')';
      });

      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var checked = G.validate(patientRules('', true));
        var file = attachment.files[0];
        var fileProblem = G.checkFile(file);
        G.setError(attachment, fileProblem);
        if (fileProblem) attachment.value = '';
        if (!checked.ok || fileProblem) {
          status.className = 'form-status is-error';
          status.textContent = 'Please correct the highlighted fields.';
          return;
        }
        var v = checked.values;
        var body = { name: v.name, age: v.age, phone: v.phone, department: v.department, reason: v.reason, document: file ? G.clean(file.name) : '' };
        // Step 1: the record is stored in the database (the server validates everything again).
        api.post('/api/patients', body).then(function (r) {
          if (!r.ok) {
            status.className = 'form-status is-error';
            if (r.status === 403) app.showAlert('Access Denied: ' + r.error);
            var shown = app.applyFieldErrors(r.errors, { document: 'attachment' });
            status.textContent = shown ? 'The server rejected some fields. Please correct them.' : r.error;
            return;
          }
          var patient = r.data.patient;
          var done = function (note, ok) {
            status.className = 'form-status ' + (ok ? 'is-success' : 'is-error');
            status.textContent = 'Registered successfully. Reference number: ' + patient.ref + '.' + (note ? ' ' + note : '');
            form.reset();
            fileInfo.textContent = '';
            showRecent();
          };
          if (!file) { done('', true); return; }
          // Step 2: the supporting document is uploaded to the record.
          status.textContent = 'Record saved. Uploading the document...';
          api.upload('/api/patients/' + encodeURIComponent(patient.id) + '/document', file).then(function (u) {
            done(u.ok ? 'Document uploaded.' : 'The document was not uploaded: ' + u.error + ' You can upload it from Patient records.', u.ok);
          });
        });
      });
    }

    // ---------- Patient Records ----------
    if (page === 'records') {
      var q = document.getElementById('search'), dept = document.getElementById('dept-filter');
      var rlist = document.getElementById('records-list'), rempty = document.getElementById('empty-state');
      var count = document.getElementById('result-count'), rstatus = document.getElementById('search-status');
      var timer = null, latest = 0;

      function report(ok, message) {
        rstatus.className = 'form-status ' + (ok ? 'is-success' : 'is-error');
        rstatus.textContent = message;
      }
      function refused(r) {
        if (r.status === 403) app.showAlert('Access Denied: ' + r.error);
        report(false, app.messageFor(r));
      }

      // Inline edit form for one record. The phone may be left empty to keep the current (masked) number.
      function editForm(p, li) {
        var old = rlist.querySelector('.edit-form');
        if (old) old.remove();
        var f = el('form', 'edit-form form-stack');
        f.noValidate = true;
        var add = function (id, label, input) { var l = el('label', '', label); l.htmlFor = 'edit-' + id; input.id = 'edit-' + id; f.append(l, input); return input; };
        var name = add('name', 'Full name', el('input')); name.value = p.name; name.maxLength = 60;
        var age = add('age', 'Age', el('input')); age.value = String(p.age); age.maxLength = 3; age.inputMode = 'numeric';
        var phone = add('phone', 'New phone (leave empty to keep ' + p.phone + ')', el('input')); phone.type = 'tel'; phone.maxLength = 11; phone.placeholder = '03001234567';
        var department = add('department', 'Department', el('select'));
        DEPARTMENTS.forEach(function (d) { department.add(new Option(d, d, false, d === p.department)); });
        var reason = add('reason', 'Reason for visit', el('input')); reason.value = p.reason; reason.maxLength = 120;
        var file = add('document', 'Replace supporting document (PDF, JPG, PNG, max 2 MB)', el('input')); file.type = 'file'; file.accept = '.pdf,.jpg,.jpeg,.png';
        var save = el('button', 'button-small', 'Save changes'); save.type = 'submit';
        var close = el('button', 'button-small button-quiet', 'Close'); close.type = 'button';
        var actions = el('div', 'form-actions'); actions.append(save, close);
        var msg = el('p', 'form-status'); msg.setAttribute('role', 'status');
        f.append(actions, msg);
        li.append(f);
        name.focus();
        G.watch(f);
        close.addEventListener('click', function () { f.remove(); });
        file.addEventListener('change', function () {
          var problem = G.checkFile(file.files[0]);
          G.setError(file, problem);
          if (problem) file.value = '';
        });
        f.addEventListener('submit', function (e) {
          e.preventDefault();
          var checked = G.validate(patientRules('edit-', false));
          var chosen = file.files[0], problem = G.checkFile(chosen);
          G.setError(file, problem);
          if (!checked.ok || problem) { msg.className = 'form-status is-error'; msg.textContent = 'Please correct the highlighted fields.'; return; }
          var v = checked.values;
          api.put('/api/patients/' + encodeURIComponent(p.id), { name: v.name, age: v.age, phone: v.phone, department: v.department, reason: v.reason }).then(function (r) {
            if (!r.ok) {
              msg.className = 'form-status is-error';
              var shown = app.applyFieldErrors(r.errors, { name: 'edit-name', age: 'edit-age', phone: 'edit-phone', department: 'edit-department', reason: 'edit-reason' });
              msg.textContent = r.status === 403 ? 'Access Denied: ' + r.error : shown ? 'The server rejected some fields.' : r.error;
              return;
            }
            var finish = function (note, ok) { report(ok, p.ref + ' updated.' + (note ? ' ' + note : '')); apply(); };
            if (!chosen) { finish('', true); return; }
            api.upload('/api/patients/' + encodeURIComponent(p.id) + '/document', chosen).then(function (u) {
              finish(u.ok ? 'New document uploaded.' : 'The document was not uploaded: ' + u.error, u.ok);
            });
          });
        });
      }

      function render(items) {
        rlist.replaceChildren();
        rempty.hidden = items.length > 0;
        items.forEach(function (p) {
          var li = el('li', 'appointment-item record-item'), box = el('div');
          box.append(el('h3', '', p.name + ' (' + p.ref + ')'), el('p', '', p.department + ' / Registered ' + p.registeredOn));
          var detail = el('p', 'patient-detail', detailText(p));
          detail.hidden = true;
          box.append(detail);
          var actions = el('div', 'record-actions');
          var view = el('button', 'link-button', 'View details'); view.type = 'button';
          view.addEventListener('click', function () {
            detail.hidden = !detail.hidden;
            view.textContent = detail.hidden ? 'View details' : 'Hide details';
          });
          var edit = el('button', 'link-button', 'Edit'); edit.type = 'button';
          edit.addEventListener('click', function () { editForm(p, li); });
          actions.append(view, edit);
          if (p.hasFile) {
            var dl = el('button', 'link-button', 'Download document'); dl.type = 'button';
            dl.addEventListener('click', function () {
              api.download('/api/patients/' + encodeURIComponent(p.id) + '/document', p.document).then(function (r) { if (!r.ok) refused(r); });
            });
            actions.append(dl);
          }
          if (p.canDelete) {
            var del = el('button', 'link-button link-danger', 'Delete'); del.type = 'button';
            del.addEventListener('click', function () {
              if (!window.confirm('Delete the record of ' + p.name + ' (' + p.ref + ')? This cannot be undone.')) return;
              api.del('/api/patients/' + encodeURIComponent(p.id)).then(function (r) {
                if (!r.ok) { refused(r); return; }
                report(true, p.ref + ' deleted.');
                apply();
              });
            });
            actions.append(del);
          }
          li.append(box, actions);
          rlist.append(li);
        });
      }

      function apply() {
        var term = G.clean(q.value);
        if (term.length > 40) { report(false, 'Search is limited to 40 characters.'); return; }
        var ticket = ++latest;
        api.get('/api/patients?q=' + encodeURIComponent(term) + '&department=' + encodeURIComponent(dept.value)).then(function (r) {
          if (ticket !== latest) return; // a newer search is already running
          if (!r.ok) { refused(r); return; }
          count.textContent = r.data.patients.length + ' of ' + r.data.total + ' records';
          render(r.data.patients);
        });
      }
      q.addEventListener('input', function () { clearTimeout(timer); rstatus.textContent = ''; timer = setTimeout(apply, 200); });
      dept.addEventListener('change', apply);
      document.getElementById('clear-filters').addEventListener('click', function () { q.value = ''; dept.value = ''; rstatus.textContent = ''; apply(); });
      apply();
    }
  });
}());
