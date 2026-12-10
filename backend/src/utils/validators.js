function cleanStr(val) {
  if (val === undefined || val === null) return null;
  const s = String(val).trim();
  return s === '' ? null : s;
}

function isValidEmail(email) {
  if (!email) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email).trim());
}

function isNonNegNumber(val) {
  if (val === '' || val === null || val === undefined) return false;
  const n = Number(val);
  return Number.isFinite(n) && n >= 0;
}

function isPosInt(val) {
  const n = Number(val);
  return Number.isInteger(n) && n > 0;
}

function toMySQLDateTime(val) {
  if (!val) return null;
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return null;
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function toMySQLDate(val) {
  if (!val) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(val).trim())) return String(val).trim();
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

module.exports = {
  cleanStr,
  isValidEmail,
  isNonNegNumber,
  isPosInt,
  toMySQLDateTime,
  toMySQLDate,
  HttpError
};
