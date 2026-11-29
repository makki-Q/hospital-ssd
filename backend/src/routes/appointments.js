// MODULE 2 (Member 2): Appointments and Prescriptions.
//   GET  /api/appointments                   own (patient) / assigned (doctor)
//   POST /api/appointments                   book (patient)
//   PATCH /api/appointments/:id/reschedule   change date and time (owning patient, future Active only)
//   PATCH /api/appointments/:id/cancel       cancel (owning patient: future only; assigned doctor)
//   POST /api/appointments/:id/prescription  write prescription (assigned doctor)
//   GET  /api/appointments/search?phone=     find a patient who has an appointment with the doctor
const express = require('express');
const validate = require('../validate');
const { requireRole } = require('../middleware/auth');

const mask = (phone) => phone.slice(0, 2) + phone.slice(2, -4).replace(/\d/g, '\u2022') + phone.slice(-4);

module.exports = function (db) {
  const router = express.Router();

  const SELECT = `SELECT a.id, a.appt_date, a.appt_time, a.fee, a.status,
      d.id AS doctor_id, du.name AS doctor_name, d.specialty,
      p.id AS patient_id, p.name AS patient_name, p.phone AS patient_phone,
      rx.medicine, rx.instructions, rx.written_on, rdu.name AS written_by
    FROM appointments a
    JOIN doctors d ON d.id = a.doctor_id JOIN users du ON du.id = d.user_id
    JOIN patients p ON p.id = a.patient_id
    LEFT JOIN prescriptions rx ON rx.appointment_id = a.id
    LEFT JOIN doctors rd ON rd.id = rx.written_by LEFT JOIN users rdu ON rdu.id = rd.user_id`;

  const shape = (r, role) => ({
    id: r.id, date: r.appt_date, time: r.appt_time, fee: r.fee, status: r.status,
    doctor: { id: r.doctor_id, name: r.doctor_name, specialty: r.specialty },
    patient: role === 'doctor' ? { ref: 'PT-' + (1000 + r.patient_id), name: r.patient_name, phone: mask(r.patient_phone) } : undefined,
    prescription: r.medicine ? { medicine: r.medicine, instructions: r.instructions, writtenBy: r.written_by, writtenOn: r.written_on } : null
  });

  const myPatient = db.prepare('SELECT id FROM patients WHERE user_id = ?');
  const myDoctor = db.prepare('SELECT id FROM doctors WHERE user_id = ?');
  const doctorById = db.prepare('SELECT d.id, d.specialty, d.fee FROM doctors d WHERE d.id = ?');
  const apptById = db.prepare('SELECT * FROM appointments WHERE id = ?');
  const listByPatient = db.prepare(SELECT + ' WHERE a.patient_id = ? ORDER BY a.appt_date DESC, a.id DESC');
  const listByDoctor = db.prepare(SELECT + ' WHERE a.doctor_id = ? ORDER BY a.appt_date ASC, a.id ASC');
  const one = db.prepare(SELECT + ' WHERE a.id = ?');
  const insert = db.prepare('INSERT INTO appointments (patient_id, doctor_id, appt_date, appt_time, fee) VALUES (?, ?, ?, ?, ?)');
  const setStatus = db.prepare('UPDATE appointments SET status = ? WHERE id = ?');
  const setSlot = db.prepare('UPDATE appointments SET appt_date = ?, appt_time = ? WHERE id = ?');
  // A patient cannot be in two consultations at the same time (with any doctor).
  const patientBusy = db.prepare(`SELECT id FROM appointments
    WHERE patient_id = ? AND appt_date = ? AND appt_time = ? AND status = 'Active' AND id <> ?`);
  const insertRx = db.prepare('INSERT INTO prescriptions (appointment_id, medicine, instructions, written_by, written_on) VALUES (?, ?, ?, ?, ?)');

  const idParam = (req, res) => {
    if (!/^\d{1,9}$/.test(req.params.id)) { res.status(400).json({ error: 'Invalid appointment number.' }); return null; }
    return Number(req.params.id);
  };
  const forbidden = (res, text) => res.status(403).json({ error: text });

  // GET /api/appointments - a patient gets only their own, a doctor only those booked with them.
  router.get('/', (req, res) => {
    if (req.user.role === 'patient') {
      const p = myPatient.get(req.user.id);
      return res.json({ appointments: p ? listByPatient.all(p.id).map((r) => shape(r, 'patient')) : [] });
    }
    const d = myDoctor.get(req.user.id);
    res.json({ appointments: d ? listByDoctor.all(d.id).map((r) => shape(r, 'doctor')) : [] });
  });

  // POST /api/appointments - patients only. The patient comes from the token, never from the request body.
  router.post('/', requireRole('patient'), (req, res) => {
    const checked = validate.appointment(req.body || {});
    if (!checked.ok) return res.status(422).json({ error: 'Validation failed.', errors: checked.errors });
    const doctor = doctorById.get(checked.value.doctorId);
    if (!doctor) return res.status(422).json({ error: 'Validation failed.', errors: { doctorId: 'That doctor does not exist.' } });
    const patient = myPatient.get(req.user.id);
    if (!patient) return res.status(409).json({ error: 'No patient record is linked to this account.' });
    if (patientBusy.get(patient.id, checked.value.date, checked.value.time, -1)) {
      return res.status(409).json({ error: 'You already have an appointment at that date and time.' });
    }
    try {
      const info = insert.run(patient.id, doctor.id, checked.value.date, checked.value.time, doctor.fee);
      res.status(201).json({ message: 'Appointment requested.', appointment: shape(one.get(info.lastInsertRowid), 'patient') });
    } catch (error) {
      if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') return res.status(409).json({ error: 'That time slot is already booked. Choose another time.' });
      throw error;
    }
  });

  // PATCH /api/appointments/:id/reschedule - the booking patient moves a future Active appointment
  // to another date/time with the same doctor. Same validation and slot rules as a new booking.
  router.patch('/:id/reschedule', requireRole('patient'), (req, res) => {
    const id = idParam(req, res); if (id === null) return;
    const appt = apptById.get(id);
    if (!appt) return res.status(404).json({ error: 'Appointment not found.' });
    const p = myPatient.get(req.user.id);
    if (!p || p.id !== appt.patient_id) return forbidden(res, 'You can only reschedule your own appointments.');
    if (appt.status !== 'Active' || appt.appt_date < validate.localToday()) {
      return res.status(409).json({ error: 'Only upcoming active appointments can be rescheduled.' });
    }
    const checked = validate.appointment({ ...(req.body || {}), doctorId: appt.doctor_id });
    if (!checked.ok) return res.status(422).json({ error: 'Validation failed.', errors: checked.errors });
    if (checked.value.date === appt.appt_date && checked.value.time === appt.appt_time) {
      return res.status(422).json({ error: 'Validation failed.', errors: { date: 'Choose a different date or time.' } });
    }
    if (patientBusy.get(p.id, checked.value.date, checked.value.time, id)) {
      return res.status(409).json({ error: 'You already have an appointment at that date and time.' });
    }
    try {
      setSlot.run(checked.value.date, checked.value.time, id);
    } catch (error) {
      if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') return res.status(409).json({ error: 'That time slot is already booked. Choose another time.' });
      throw error;
    }
    res.json({ message: 'Appointment rescheduled.', appointment: shape(one.get(id), 'patient') });
  });

  // PATCH /api/appointments/:id/cancel - the booking patient or the assigned doctor only.
  router.patch('/:id/cancel', (req, res) => {
    const id = idParam(req, res); if (id === null) return;
    const appt = apptById.get(id);
    if (!appt) return res.status(404).json({ error: 'Appointment not found.' });
    if (req.user.role === 'patient') {
      const p = myPatient.get(req.user.id);
      if (!p || p.id !== appt.patient_id) return forbidden(res, 'You can only cancel your own appointments.');
    } else {
      const d = myDoctor.get(req.user.id);
      if (!d || d.id !== appt.doctor_id) return forbidden(res, 'You can only cancel appointments booked with you.');
    }
    if (appt.status !== 'Active') return res.status(409).json({ error: 'Only active appointments can be cancelled.' });
    // The page hides Cancel for past visits; the server enforces the same rule so the API cannot be used to bypass it.
    // (The doctor may still cancel a past visit that never took place.)
    if (req.user.role === 'patient' && appt.appt_date < validate.localToday()) {
      return res.status(409).json({ error: 'Past appointments cannot be cancelled. Contact the hospital if this visit did not take place.' });
    }
    setStatus.run(req.user.role === 'patient' ? 'Cancelled by patient' : 'Cancelled by doctor', id);
    res.json({ message: 'Appointment cancelled.', appointment: shape(one.get(id), req.user.role) });
  });

  // POST /api/appointments/:id/prescription - assigned doctor only.
  router.post('/:id/prescription', requireRole('doctor'), (req, res) => {
    const id = idParam(req, res); if (id === null) return;
    const appt = apptById.get(id);
    if (!appt) return res.status(404).json({ error: 'Appointment not found.' });
    const d = myDoctor.get(req.user.id);
    if (!d || d.id !== appt.doctor_id) return forbidden(res, 'You can only prescribe for your own appointments.');
    if (appt.status !== 'Active') return res.status(409).json({ error: 'This appointment cannot receive a new prescription.' });
    const checked = validate.prescription(req.body || {});
    if (!checked.ok) return res.status(422).json({ error: 'Validation failed.', errors: checked.errors });
    db.transaction(() => {
      insertRx.run(id, checked.value.medicine, checked.value.instructions, d.id, new Date().toISOString().slice(0, 10));
      setStatus.run('Completed', id);
    })();
    res.status(201).json({ message: 'Prescription saved.', appointment: shape(one.get(id), 'doctor') });
  });

  // GET /api/appointments/search?phone=... - doctor looks up a patient who has an appointment with them.
  router.get('/search', requireRole('doctor'), (req, res) => {
    const checked = validate.phoneSearch(req.query);
    if (!checked.ok) return res.status(422).json({ error: 'Validation failed.', errors: checked.errors });
    const d = myDoctor.get(req.user.id);
    const rows = d ? listByDoctor.all(d.id).filter((r) => r.patient_phone.slice(-10) === checked.value.digits) : [];
    if (!rows.length) return res.json({ patient: null, visits: 0 });
    res.json({ patient: { ref: 'PT-' + (1000 + rows[0].patient_id), name: rows[0].patient_name, phone: mask(rows[0].patient_phone) }, visits: rows.length });
  });

  return router;
};
