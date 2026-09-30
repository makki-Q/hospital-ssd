(function () {
  var sessionKey = 'global-hospitals-demo-session';
  var doctors = [
    { name: 'Dr. Maya Patel', specialty: 'Cardiology', fee: 700 },
    { name: 'Dr. Arun Rao', specialty: 'Cardiology', fee: 650 },
    { name: 'Dr. Leena Joseph', specialty: 'General Medicine', fee: 500 },
    { name: 'Dr. Farah Khan', specialty: 'Pediatrics', fee: 550 }
  ];

  var menuToggle = document.querySelector('.menu-toggle');
  if (menuToggle) {
    menuToggle.addEventListener('click', function () {
      var expanded = this.getAttribute('aria-expanded') === 'true';
      this.setAttribute('aria-expanded', String(!expanded));
      document.getElementById('site-nav').classList.toggle('is-open', !expanded);
    });
  }

  if (document.body.dataset.page === 'login') {
    var password = document.getElementById('password');
    var passwordToggle = document.getElementById('password-toggle');
    passwordToggle.addEventListener('click', function () {
      var show = password.type === 'password';
      password.type = show ? 'text' : 'password';
      this.textContent = show ? 'Hide' : 'Show';
      this.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
      this.setAttribute('aria-pressed', String(show));
    });

    document.getElementById('login-form').addEventListener('submit', function (event) {
      event.preventDefault();
      sessionStorage.setItem(sessionKey, 'active');
      window.location.href = 'appointments.html';
    });
  }

  if (document.body.dataset.page === 'appointments') {
    if (sessionStorage.getItem(sessionKey) !== 'active') {
      window.location.replace('login.html');
      return;
    }

    document.getElementById('logout-button').addEventListener('click', function () {
      sessionStorage.removeItem(sessionKey);
      window.location.href = 'login.html';
    });

    var specialty = document.getElementById('specialty');
    var doctor = document.getElementById('doctor');
    var fee = document.getElementById('fee');
    var appointmentDate = document.getElementById('date');
    var today = new Date();
    var localToday = new Date(today.getTime() - today.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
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

    var requestsKey = 'global-hospitals-demo-appointments';
    var list = document.getElementById('appointment-list');
    var emptyState = document.getElementById('empty-state');
    var requests = JSON.parse(sessionStorage.getItem(requestsKey) || '[]');

    function renderRequests() {
      list.replaceChildren();
      emptyState.hidden = requests.length > 0;
      requests.forEach(function (request) {
        var item = document.createElement('li');
        var details = document.createElement('div');
        var name = document.createElement('h3');
        var time = document.createElement('p');
        var cost = document.createElement('span');
        item.className = 'appointment-item';
        name.textContent = request.doctor + ' / ' + request.specialty;
        time.textContent = request.date + ' at ' + request.time;
        cost.className = 'appointment-fee';
        cost.textContent = '$' + request.fee;
        details.append(name, time);
        item.append(details, cost);
        list.append(item);
      });
    }

    renderRequests();
    document.getElementById('appointment-form').addEventListener('submit', function (event) {
      event.preventDefault();
      var status = document.getElementById('appointment-status');
      var selectedDoctor = doctors.find(function (item) { return item.name === doctor.value; });
      if (!selectedDoctor || appointmentDate.value < localToday) {
        status.textContent = 'Choose a doctor and a valid future date.';
        return;
      }
      requests.unshift({
        specialty: specialty.value,
        doctor: selectedDoctor.name,
        date: appointmentDate.value,
        time: document.getElementById('time').value,
        fee: selectedDoctor.fee
      });
      sessionStorage.setItem(requestsKey, JSON.stringify(requests));
      renderRequests();
      status.textContent = 'Appointment request added to this demo session.';
      this.reset();
      doctor.replaceChildren(new Option('Choose a department first', '', true, true));
      doctor.disabled = true;
      fee.value = 'Select a doctor';
      appointmentDate.min = localToday;
    });
  }
}());