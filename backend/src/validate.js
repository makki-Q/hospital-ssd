// Server-side input validation. The browser checks are only a convenience; these are the real rules.
const CONTROL = /[\u0000-\u001F\u007F-\u009F\u200B-\u200D\uFEFF]/g;

const DEPARTMENTS = ['Cardiology', 'General Medicine', 'Pediatrics'];
const TIMES = ['8:00 AM', '10:00 AM', '12:00 PM', '2:00 PM', '4:00 PM'];
const FILE_EXTENSIONS = ['pdf', 'jpg', 'jpeg', 'png'];
const MAX_BOOKING_DAYS = 180;         // appointments can be booked at most about six months ahead
const BCRYPT_MAX_BYTES = 72;          // bcrypt ignores everything after 72 bytes, so longer passwords are refused
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NAME = /^[A-Za-z][A-Za-z .'-]*$/;
const NAME_MESSAGE = "Full name may contain only letters, spaces, . ' and -, and must start with a letter.";
const PHONE = /^03\d{9}$/;
const PHONE_MESSAGE = 'Phone must be 11 digits starting with 03 (for example 03001234567).';

function clean(value) {
  return String(value === null || value === undefined ? '' : value).replace(CONTROL, ' ').replace(/\s+/g, ' ').trim();
}

// Checks one text field and records an error message on failure.
function text(body, key, label, opts, errors, out) {
  const raw = body[key];
  if (raw !== undefined && raw !== null && typeof raw !== 'string' && typeof raw !== 'number') {
    errors[key] = label + ' is not valid.';
    return;
  }
  const value = clean(raw);
  if (!value) { if (opts.required !== false) errors[key] = label + ' is required.'; out[key] = ''; return; }
  if (opts.min && value.length < opts.min) errors[key] = label + ' must be at least ' + opts.min + ' characters.';
  else if (opts.max && value.length > opts.max) errors[key] = label + ' must be at most ' + opts.max + ' characters.';
  else if (opts.pattern && !opts.pattern.test(value)) errors[key] = opts.message;
  else if (opts.oneOf && opts.oneOf.indexOf(value) === -1) errors[key] = label + ' is not one of the allowed values.';
  out[key] = value;
}

const result = (errors, value) => ({ ok: Object.keys(errors).length === 0, errors, value });

function login(body) {
  const errors = {}, value = {};
  text(body, 'email', 'Email address', { max: 254, pattern: EMAIL, message: 'Enter a valid email address.' }, errors, value);
  if (typeof body.password !== 'string' || !body.password) errors.password = 'Password is required.';
  else if (body.password.length > 128) errors.password = 'Password must be at most 128 characters.';
  else value.password = body.password;
  return result(errors, value);
}

// Shared rules for the patient record (registration by staff, update by staff, self sign-up).
function patientFields(body, errors, value, opts) {
  text(body, 'name', 'Full name', { min: 3, max: 60, pattern: NAME, message: NAME_MESSAGE }, errors, value);
  text(body, 'age', 'Age', { max: 3, pattern: /^\d{1,3}$/, message: 'Age must be a whole number.' }, errors, value);
  if (!errors.age && +value.age > 120) errors.age = 'Age must be between 0 and 120.';
  // On update the phone may be left empty to keep the stored number (doctors only ever see it masked).
  text(body, 'phone', 'Phone', { required: !opts.phoneOptional, pattern: PHONE, message: PHONE_MESSAGE }, errors, value);
  if (!errors.age) value.age = Number(value.age);
  if (opts.phoneOptional && !value.phone) delete value.phone;
}

function documentName(body, errors, value) {
  text(body, 'document', 'Document name', { required: false, max: 100 }, errors, value);
  if (!errors.document && value.document) {
    const dot = value.document.lastIndexOf('.');
    const ext = dot > 0 ? value.document.slice(dot + 1).toLowerCase() : '';
    if (FILE_EXTENSIONS.indexOf(ext) === -1) errors.document = 'Unsupported file type. Allowed types: PDF, JPG, JPEG, PNG.';
  }
}

function patient(body) {
  const errors = {}, value = {};
  patientFields(body, errors, value, {});
  text(body, 'department', 'Department', { oneOf: DEPARTMENTS }, errors, value);
  text(body, 'reason', 'Reason for visit', { min: 5, max: 120 }, errors, value);
  documentName(body, errors, value);
  return result(errors, value);
}

function patientUpdate(body) {
  const errors = {}, value = {};
  patientFields(body, errors, value, { phoneOptional: true });
  text(body, 'department', 'Department', { oneOf: DEPARTMENTS }, errors, value);
  text(body, 'reason', 'Reason for visit', { min: 5, max: 120 }, errors, value);
  return result(errors, value);
}

// New password rules shared by sign-up and password change.
function newPasswordError(password) {
  if (typeof password !== 'string' || !password) return 'This field is required.';
  if (password.length < 8) return 'New password must be at least 8 characters.';
  if (password.length > 64) return 'New password must be at most 64 characters.';
  if (Buffer.byteLength(password, 'utf8') > BCRYPT_MAX_BYTES) return 'New password is too long. Use at most 72 bytes (fewer accented or special characters).';
  return '';
}

function signup(body) {
  const errors = {}, value = {};
  patientFields(body, errors, value, {});
  text(body, 'email', 'Email address', { max: 254, pattern: EMAIL, message: 'Enter a valid email address.' }, errors, value);
  if (!errors.email) value.email = value.email.toLowerCase();
  const problem = newPasswordError(body.password);
  if (problem) errors.password = problem === 'This field is required.' ? 'Password is required.' : problem.replace('New password', 'Password');
  else value.password = body.password;
  return result(errors, value);
}

function localDate(daysAhead) {
  const d = new Date(Date.now() + (daysAhead || 0) * 86400000);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
const localToday = () => localDate(0);

function appointment(body) {
  const errors = {}, value = {};
  // Only a whole number (or a string of digits from a <select>) is accepted, so true, [1] or "1e0" are refused.
  const rawId = body.doctorId;
  const id = (typeof rawId === 'number' || (typeof rawId === 'string' && /^\d{1,9}$/.test(rawId))) ? Number(rawId) : NaN;
  if (!Number.isInteger(id) || id < 1) errors.doctorId = 'Choose a doctor.'; else value.doctorId = id;
  text(body, 'date', 'Date', { pattern: /^\d{4}-\d{2}-\d{2}$/, message: 'Date must look like 2026-12-31.' }, errors, value);
  if (!errors.date) {
    const parsed = new Date(value.date + 'T00:00:00Z');
    if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value.date) errors.date = 'Enter a real calendar date.';
    else if (value.date < localToday()) errors.date = 'The date cannot be in the past.';
    else if (value.date > localDate(MAX_BOOKING_DAYS)) errors.date = 'Appointments can be booked at most ' + MAX_BOOKING_DAYS + ' days ahead.';
  }
  text(body, 'time', 'Time', { oneOf: TIMES }, errors, value);
  return result(errors, value);
}

function prescription(body) {
  const errors = {}, value = {};
  text(body, 'medicine', 'Medicine and dose', { min: 3, max: 80 }, errors, value);
  text(body, 'instructions', 'Instructions', { min: 10, max: 240 }, errors, value);
  return result(errors, value);
}

function phoneSearch(query) {
  const raw = clean(query.phone);
  if (!/^[0-9+\s-]{10,16}$/.test(raw)) return result({ phone: 'Enter the contact number using digits only, for example 0321 7654321.' }, {});
  return result({}, { digits: raw.replace(/\D/g, '').slice(-10) });
}

function passwordChange(body) {
  const errors = {}, value = {};
  if (typeof body.currentPassword !== 'string' || !body.currentPassword) errors.currentPassword = 'This field is required.';
  else if (body.currentPassword.length > 128) errors.currentPassword = 'Password must be at most 128 characters.';
  else value.currentPassword = body.currentPassword;
  const problem = newPasswordError(body.newPassword);
  if (problem) errors.newPassword = problem; else value.newPassword = body.newPassword;
  return result(errors, value);
}

module.exports = { clean, login, patient, patientUpdate, signup, appointment, prescription, phoneSearch, passwordChange, localToday,
  DEPARTMENTS, TIMES, FILE_EXTENSIONS, MAX_BOOKING_DAYS, BCRYPT_MAX_BYTES };
