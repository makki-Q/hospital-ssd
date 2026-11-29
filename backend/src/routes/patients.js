// MODULE 1 (Member 1): Patient Registration and Patient Records. Doctors (staff) only.
//   GET    /api/patients              search records          POST   /api/patients              register
//   GET    /api/patients/:id          one record              PUT    /api/patients/:id          update
//   DELETE /api/patients/:id          delete (restricted)     POST   /api/patients/:id/document upload document
//   GET    /api/patients/:id/document download document
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const validate = require('../validate');
const { requireRole } = require('../middleware/auth');

const MAX_FILE_BYTES = 2 * 1024 * 1024;
// Allowed document types: declared type -> accepted extensions, stored extension and the file's first bytes.
const FILE_TYPES = {
  'application/pdf': { exts: ['pdf'], stored: 'pdf', magic: [Buffer.from('%PDF-')] },
  'image/jpeg': { exts: ['jpg', 'jpeg'], stored: 'jpg', magic: [Buffer.from([0xff, 0xd8, 0xff])] },
  'image/png': { exts: ['png'], stored: 'png', magic: [Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])] }
};
const STORED_NAME = /^[0-9a-f-]{36}\.(pdf|jpg|png)$/;

const ref = (id) => 'PT-' + (1000 + id);
// Doctors see only the first two and last four digits of a phone number.
const mask = (phone) => phone.slice(0, 2) + phone.slice(2, -4).replace(/\d/g, '•') + phone.slice(-4);
const shape = (r, userId) => ({
  id: r.id, ref: ref(r.id), name: r.name, age: r.age, phone: mask(r.phone), department: r.department, reason: r.reason,
  document: r.document || '', hasFile: !!r.document_file, registeredOn: r.created_at.slice(0, 10),
  registeredBy: r.registered_by_name || (r.user_id ? 'Patient portal' : 'Front desk'),
  portalAccount: !!r.user_id, appointments: r.appt_count,
  // Deleting is destructive, so it is only offered to the doctor who created the record, and only while the record
  // has no appointment history and no login account attached (the server checks this again on DELETE).
  canDelete: r.registered_by === userId && !r.user_id && r.appt_count === 0
});
const invalid = (res, errors) => res.status(422).json({ error: 'Validation failed.', errors });

module.exports = function (db, config) {
  const router = express.Router();
  router.use(requireRole('doctor'));
  const uploadDir = config.uploadDir;

  const base = `SELECT p.*, u.name AS registered_by_name,
      (SELECT COUNT(*) FROM appointments a WHERE a.patient_id = p.id) AS appt_count
    FROM patients p LEFT JOIN users u ON u.id = p.registered_by`;
  const insert = db.prepare('INSERT INTO patients (name, age, phone, department, reason, document, registered_by) VALUES (@name, @age, @phone, @department, @reason, @document, @registeredBy)');
  const update = db.prepare(`UPDATE patients SET name = @name, age = @age, phone = COALESCE(@phone, phone),
      department = @department, reason = @reason WHERE id = @id`);
  const remove = db.prepare('DELETE FROM patients WHERE id = ?');
  const setDocument = db.prepare('UPDATE patients SET document = ?, document_file = ?, document_type = ?, document_size = ? WHERE id = ?');
  const one = db.prepare(base + ' WHERE p.id = ?');
  const total = db.prepare('SELECT COUNT(*) AS n FROM patients');

  const idParam = (req, res) => {
    if (!/^\d{1,9}$/.test(req.params.id)) { res.status(400).json({ error: 'Invalid record number.' }); return null; }
    return Number(req.params.id);
  };
  const findOr404 = (req, res) => {
    const id = idParam(req, res); if (id === null) return null;
    const row = one.get(id);
    if (!row) { res.status(404).json({ error: 'Patient record not found.' }); return null; }
    return row;
  };
  const removeStoredFile = (name) => {
    if (name && STORED_NAME.test(name)) fs.rm(path.join(uploadDir, name), { force: true }, () => {});
  };

  // GET /api/patients?q=&department=  - retrieve stored records (parameterised search).
  router.get('/', (req, res) => {
    const q = validate.clean(req.query.q);
    if (q.length > 40) return invalid(res, { q: 'Search is limited to 40 characters.' });
    const department = validate.clean(req.query.department);
    if (department && validate.DEPARTMENTS.indexOf(department) === -1) return invalid(res, { department: 'Department is not one of the allowed values.' });
    const refMatch = /^pt-?(\d{4,})$/i.exec(q);
    const rows = db.prepare(base + ` WHERE (@department = '' OR p.department = @department)
        AND (@q = '' OR p.name LIKE @like ESCAPE '\\' OR p.id = @refId)
      ORDER BY p.id DESC LIMIT 200`).all({
      department,
      q,
      like: '%' + q.replace(/[\\%_]/g, '\\$&') + '%',
      refId: refMatch ? Number(refMatch[1]) - 1000 : -1
    });
    res.json({ patients: rows.map((r) => shape(r, req.user.id)), total: total.get().n });
  });

  // GET /api/patients/:id
  router.get('/:id', (req, res) => {
    const row = findOr404(req, res); if (!row) return;
    res.json({ patient: shape(row, req.user.id) });
  });

  // POST /api/patients - register a patient (server-side validation, parameterised insert).
  router.post('/', (req, res) => {
    const checked = validate.patient(req.body || {});
    if (!checked.ok) return invalid(res, checked.errors);
    try {
      const info = insert.run({ ...checked.value, document: checked.value.document || null, registeredBy: req.user.id });
      res.status(201).json({ message: 'Patient registered.', patient: shape(one.get(info.lastInsertRowid), req.user.id) });
    } catch (error) {
      if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') return res.status(409).json({ error: 'This patient is already registered.' });
      throw error;
    }
  });

  // PUT /api/patients/:id - update a record. Leaving the phone empty keeps the stored number.
  router.put('/:id', (req, res) => {
    const row = findOr404(req, res); if (!row) return;
    const checked = validate.patientUpdate(req.body || {});
    if (!checked.ok) return invalid(res, checked.errors);
    try {
      update.run({ phone: null, ...checked.value, id: row.id });
    } catch (error) {
      if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') return res.status(409).json({ error: 'Another record already has this name and phone number.' });
      throw error;
    }
    res.json({ message: 'Patient record updated.', patient: shape(one.get(row.id), req.user.id) });
  });

  // DELETE /api/patients/:id - only the registering doctor, and never a record with history or a login account.
  router.delete('/:id', (req, res) => {
    const row = findOr404(req, res); if (!row) return;
    if (row.registered_by !== req.user.id) return res.status(403).json({ error: 'Only the doctor who registered this patient can delete the record.' });
    if (row.user_id || row.appt_count > 0) {
      return res.status(409).json({ error: 'This record has appointments or a patient portal account. Medical history must be kept, so it cannot be deleted.' });
    }
    remove.run(row.id);
    removeStoredFile(row.document_file);
    res.json({ message: 'Patient record deleted.' });
  });

  // POST /api/patients/:id/document - upload the supporting document (raw body, max 2 MB).
  // The declared type, the file extension and the file's first bytes must all agree.
  router.post('/:id/document', express.raw({ type: () => true, limit: MAX_FILE_BYTES }), (req, res) => {
    const row = findOr404(req, res); if (!row) return;
    const type = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    const rule = FILE_TYPES[type];
    if (!rule) return res.status(415).json({ error: 'Unsupported file type. Allowed types: PDF, JPG, JPEG, PNG.' });
    let name = '';
    try { name = validate.clean(decodeURIComponent(String(req.headers['x-file-name'] || ''))); } catch (e) { name = ''; }
    const dot = name.lastIndexOf('.');
    const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
    if (!name || name.length > 100) return invalid(res, { document: 'The file name is missing or longer than 100 characters.' });
    if (rule.exts.indexOf(ext) === -1) return res.status(415).json({ error: 'The file extension does not match an allowed type.' });
    const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (!body.length) return invalid(res, { document: 'The selected file is empty.' });
    if (!rule.magic.some((m) => body.subarray(0, m.length).equals(m))) {
      return res.status(415).json({ error: 'The file content does not match its type. Only real PDF, JPG and PNG files are accepted.' });
    }
    // The stored name is random and chosen by the server; the user's file name is only kept as a label.
    const stored = crypto.randomUUID() + '.' + rule.stored;
    fs.mkdirSync(uploadDir, { recursive: true });
    fs.writeFileSync(path.join(uploadDir, stored), body, { mode: 0o600 });
    setDocument.run(name, stored, type, body.length, row.id);
    removeStoredFile(row.document_file);
    res.status(201).json({ message: 'Document uploaded.', patient: shape(one.get(row.id), req.user.id) });
  });

  // GET /api/patients/:id/document - download, always as an attachment so the browser never renders it inline.
  router.get('/:id/document', (req, res, next) => {
    const row = findOr404(req, res); if (!row) return;
    if (!row.document_file || !STORED_NAME.test(row.document_file)) return res.status(404).json({ error: 'No document has been uploaded for this patient.' });
    const safeName = row.document.replace(/[^A-Za-z0-9._ -]/g, '_');
    res.set('Content-Type', row.document_type);
    res.set('Content-Disposition', 'attachment; filename="' + safeName + '"');
    res.sendFile(row.document_file, { root: uploadDir, dotfiles: 'deny', headers: { 'Content-Type': row.document_type } }, (error) => {
      if (error && !res.headersSent) res.status(404).json({ error: 'The stored document could not be found.' });
      else if (error) next(error);
    });
  });

  return router;
};
