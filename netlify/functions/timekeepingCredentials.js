const fs = require('fs');
const path = require('path');
const fetch = require('node-fetch');

const ADMIN_CSV_URL = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vQGQPFKtlsrGvGNCDKR1OuNP6Dh0687pb8EnpRhJmbD0WxMaHqiX6ia_VUoRudMNylVjkLI4YJ0gsj-/pub?gid=1818386818&single=true&output=csv';
const EMPLOYEE_CSV_URL = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vQGQPFKtlsrGvGNCDKR1OuNP6Dh0687pb8EnpRhJmbD0WxMaHqiX6ia_VUoRudMNylVjkLI4YJ0gsj-/pub?gid=559712901&single=true&output=csv';

let bcryptLib = null;
let csvOverride = null;

function loadBcrypt() {
  if (bcryptLib) return bcryptLib;
  const source = fs.readFileSync(path.join(__dirname, '../../GOOGLE SCRIPTS/bcrypt.js'), 'utf8');
  const end = source.search(/return bcrypt;\r?\n\}\)\);/);
  if (end === -1) throw new Error('PIN verification is unavailable.');
  const lib = source.slice(0, end + source.match(/return bcrypt;\r?\n\}\)\);/)[0].length);
  const sandbox = { exports: {} };
  const runner = new Function('module', 'exports', 'require', lib);
  runner(sandbox, sandbox.exports, require);
  if (!sandbox.exports || typeof sandbox.exports.compareSync !== 'function') {
    throw new Error('PIN verification is unavailable.');
  }
  bcryptLib = sandbox.exports;
  return bcryptLib;
}

function parseCsv(text) {
  const input = String(text || '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let cur = '';
  let quoted = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input.charAt(i);
    if (quoted) {
      if (ch === '"') {
        if (input.charAt(i + 1) === '"') {
          cur += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      row.push(cur);
      cur = '';
    } else if (ch === '\n') {
      row.push(cur);
      rows.push(row);
      row = [];
      cur = '';
    } else if (ch !== '\r') {
      cur += ch;
    }
  }

  if (cur.length || row.length) {
    row.push(cur);
    rows.push(row);
  }
  return rows;
}

function isHash(value) {
  return /^\$2[aby]\$/.test(String(value || '').trim()) && String(value || '').trim().length === 60;
}

function cleanName(value) {
  const name = String(value || '').trim();
  if (!name || name.indexOf('$2') === 0 || name.length > 80) return '';
  return name;
}

function adminFromCsv(text) {
  const rows = parseCsv(text);
  const row = rows.length > 1 ? rows[1] : [];
  return {
    username: cleanName(row[0]),
    hash: String(row[1] || '').trim()
  };
}

function employeesFromCsv(text) {
  const rows = parseCsv(text);
  const records = [];
  const seen = {};

  for (let i = 1; i < rows.length; i++) {
    const source = rows[i] || [];
    const username = cleanName(source[2]);
    const hash = String(source[3] || '').trim();
    const active = String(source[4] || '').trim().toUpperCase() === 'TRUE';
    if (!username || !active || !isHash(hash)) continue;
    const key = username.toLowerCase();
    if (seen[key]) continue;
    seen[key] = true;
    records.push({ username: username, hash: hash });
  }

  records.sort(function (a, b) {
    return a.username.localeCompare(b.username, undefined, { sensitivity: 'base' });
  });
  return records;
}

async function fetchCsv(url) {
  if (csvOverride) {
    if (url === ADMIN_CSV_URL) return csvOverride.admin || '';
    if (url === EMPLOYEE_CSV_URL) return csvOverride.employees || '';
  }

  const response = await fetch(url, { redirect: 'follow' });
  const text = await response.text();
  if (!response.ok || !text || text.replace(/^\uFEFF/, '').trim().charAt(0) === '<') {
    throw new Error('The sign-in list could not be loaded.');
  }
  return text;
}

async function loadAdmin() {
  const admin = adminFromCsv(await fetchCsv(ADMIN_CSV_URL));
  if (!admin.username || !isHash(admin.hash)) {
    throw new Error('The administrator account could not be loaded.');
  }
  return admin;
}

async function loadEmployees() {
  return employeesFromCsv(await fetchCsv(EMPLOYEE_CSV_URL));
}

function pinMatches(pin, hash) {
  if (!isHash(hash) || typeof pin !== 'string' || !pin) return false;
  try {
    return loadBcrypt().compareSync(pin, hash) === true;
  } catch (err) {
    return false;
  }
}

async function verifyAdmin(username, pin) {
  const admin = await loadAdmin();
  const wanted = String(username || '').trim().toLowerCase();
  if (!wanted || wanted !== admin.username.toLowerCase()) return { ok: false };
  if (!pinMatches(String(pin || ''), admin.hash)) return { ok: false };
  return { ok: true, username: admin.username };
}

async function verifyEmployee(username, pin) {
  const wanted = String(username || '').trim().toLowerCase();
  if (!wanted) return { ok: false };
  const records = await loadEmployees();
  const found = records.find(function (record) {
    return record.username.toLowerCase() === wanted;
  });
  if (!found || !pinMatches(String(pin || ''), found.hash)) return { ok: false };
  return { ok: true, username: found.username };
}

function usePublishedCsvForTests(sheets) {
  csvOverride = sheets || null;
}

function hashPinForTests(pin) {
  const bcrypt = loadBcrypt();
  bcrypt.setRandomFallback(function (len) {
    const bytes = require('crypto').randomBytes(len);
    const out = [];
    for (let i = 0; i < bytes.length; i++) out.push(bytes[i]);
    return out;
  });
  return bcrypt.hashSync(String(pin), 4);
}

module.exports = {
  ADMIN_CSV_URL: ADMIN_CSV_URL,
  EMPLOYEE_CSV_URL: EMPLOYEE_CSV_URL,
  adminFromCsv: adminFromCsv,
  employeesFromCsv: employeesFromCsv,
  loadAdmin: loadAdmin,
  loadEmployees: loadEmployees,
  verifyAdmin: verifyAdmin,
  verifyEmployee: verifyEmployee,
  usePublishedCsvForTests: usePublishedCsvForTests,
  hashPinForTests: hashPinForTests
};
