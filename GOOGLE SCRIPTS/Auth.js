/** SCS AUTH - Web app, bcrypt PIN verification, and hash generation for the SCS AUTH sheet. */
/** Deploy Auth.js + bcrypt.js as a separate Apps Script web app. Set AUTH_SCRIPT_URL in Netlify. */

const API_TOKEN = 'J4PAN88';
const SSID_AUTH = '1nB5_vSJUes7myggQLUBnBWpARbR31-5EMhdOY69MjfQ';
const SHEET_SCS_AUTH = 'SCS AUTH';
const SHEET_SCS_AUTH_RFID = 'SCS AUTH [RFID]';
const COL_USER_NAME = 3; // C
const COL_PIN_HASH = 4; // D
const COL_PIN = 6;      // F
const BCRYPT_ROUNDS = 12;
const TIMEKEEPING_ADMIN_CSV_URL = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vQGQPFKtlsrGvGNCDKR1OuNP6Dh0687pb8EnpRhJmbD0WxMaHqiX6ia_VUoRudMNylVjkLI4YJ0gsj-/pub?gid=1818386818&single=true&output=csv';
const TIMEKEEPING_EMPLOYEE_CSV_URL = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vQGQPFKtlsrGvGNCDKR1OuNP6Dh0687pb8EnpRhJmbD0WxMaHqiX6ia_VUoRudMNylVjkLI4YJ0gsj-/pub?gid=559712901&single=true&output=csv';

/**
 * Web app entry point for login and user list (called via Netlify Functions).
 */
function doPost(e) {
  try {
    var p = (e && e.parameter) ? e.parameter : {};
    var token = String(p.token || '').trim();

    if (token !== API_TOKEN) {
      return json({ result: 'error', message: 'Unauthorized' });
    }

    var action = String(p.action || '').trim().toLowerCase();
    if (action === 'auth_login') return handleAuthLogin(p);
    if (action === 'auth_get_users') return handleAuthGetUsers();
    if (action === 'timekeeping_admin_user') return handleTimekeepingAdminUser();
    if (action === 'timekeeping_admin_login') return handleTimekeepingAdminLogin(p);
    if (action === 'timekeeping_employees') return handleTimekeepingEmployees();
    if (action === 'timekeeping_verify_employee') return handleTimekeepingVerifyEmployee(p);
    if (action === 'timekeeping_verify_nfc') return handleTimekeepingVerifyNfc(p);

    return json({ result: 'error', message: 'Unknown action: ' + action });
  } catch (err) {
    return json({ result: 'error', message: String(err) });
  }
}

/**
 * Adds the Authentication menu when the spreadsheet is opened.
 */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Authentication')
    .addItem('Generate PIN Hashes', 'generatePinHashes')
    .addToUi();
}

/**
 * Reads plaintext PINs from column F, hashes them with bcrypt (cost 12),
 * and writes the hashes to column D. Skips blank PINs and rows that already
 * have a hash. Does not modify column F.
 */
function generatePinHashes() {
  ensureBcryptReady_();

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_SCS_AUTH);
  if (!sheet) {
    SpreadsheetApp.getUi().alert(
      'Generate PIN Hashes',
      'Sheet not found: ' + SHEET_SCS_AUTH,
      SpreadsheetApp.getUi().ButtonSet.OK
    );
    return;
  }

  var lastRow = sheet.getLastRow();
  if (lastRow < 2) {
    SpreadsheetApp.getUi().alert(
      'Generate PIN Hashes',
      'Processed: 0\nSkipped: 0\nErrors: 0',
      SpreadsheetApp.getUi().ButtonSet.OK
    );
    return;
  }

  var numRows = lastRow - 1;
  var pinValues = sheet.getRange(2, COL_PIN, numRows, 1).getDisplayValues();
  var hashValues = sheet.getRange(2, COL_PIN_HASH, numRows, 1).getDisplayValues();

  var processed = 0;
  var skipped = 0;
  var errors = 0;
  var errorMessages = [];

  for (var i = 0; i < numRows; i++) {
    var rowNum = i + 2;
    var pin = String(pinValues[i][0] || '').trim();
    var existingHash = String(hashValues[i][0] || '').trim();

    if (!pin) {
      skipped++;
      continue;
    }

    if (existingHash) {
      skipped++;
      continue;
    }

    try {
      var hash = Bcrypt.hashSync(pin, BCRYPT_ROUNDS);
      sheet.getRange(rowNum, COL_PIN_HASH).setValue(hash);
      processed++;
    } catch (err) {
      errors++;
      errorMessages.push('Row ' + rowNum + ': ' + err.message);
    }
  }

  var summary = 'Processed: ' + processed + '\nSkipped: ' + skipped + '\nErrors: ' + errors;
  if (errorMessages.length) {
    summary += '\n\n' + errorMessages.join('\n');
  }

  SpreadsheetApp.getUi().alert('Generate PIN Hashes', summary, SpreadsheetApp.getUi().ButtonSet.OK);
}

/**
 * Ensures the bcrypt library is loaded and the random fallback is configured.
 * @private
 */
function ensureBcryptReady_() {
  if (typeof Bcrypt === 'undefined' || !Bcrypt || typeof Bcrypt.hashSync !== 'function') {
    throw new Error('Bcrypt library not loaded. Add bcrypt.js to this Apps Script project.');
  }
  Bcrypt.setRandomFallback(secureRandomBytesForBcrypt);
}

/**
 * Returns usernames from column C (no PIN hashes).
 */
function handleAuthGetUsers() {
  var sheet = getAuthSheet_();
  if (!sheet) {
    return json({ result: 'error', users: [] });
  }

  var users = readAuthUsernames_(sheet);
  return json({ result: 'success', users: users });
}

/**
 * Validates username + PIN against the stored bcrypt hash in column D.
 * Returns only success or failure — never the hash.
 */
function handleAuthLogin(p) {
  ensureBcryptReady_();

  var username = String(p.username || '').trim();
  var pin = String(p.pin || '').trim();

  if (!username || !pin) {
    return json({ result: 'failure' });
  }

  var sheet = getAuthSheet_();
  if (!sheet) {
    return json({ result: 'failure' });
  }

  var lastRow = sheet.getLastRow();
  if (lastRow < 2) {
    return json({ result: 'failure' });
  }

  var userValues = sheet.getRange('C2:C' + lastRow).getDisplayValues();
  var hashValues = sheet.getRange('D2:D' + lastRow).getDisplayValues();
  var numRows = userValues.length;

  for (var i = 0; i < numRows; i++) {
    var name = String(userValues[i][0] || '').trim();
    if (name.toLowerCase() !== username.toLowerCase()) {
      continue;
    }

    var hash = String(hashValues[i][0] || '').trim();
    if (!hash) {
      return json({ result: 'failure' });
    }

    try {
      var match = Bcrypt.compareSync(pin, hash);
      return json({ result: match ? 'success' : 'failure' });
    } catch (err) {
      return json({ result: 'failure' });
    }
  }

  return json({ result: 'failure' });
}

/** @private */
function getAuthSheet_() {
  var ss = SpreadsheetApp.openById(SSID_AUTH);
  var sheet = ss.getSheetByName(SHEET_SCS_AUTH);
  if (!sheet) {
    sheet = ss.getSheetByName('SCS Auth');
  }
  return sheet;
}

/** @private */
function readAuthUsernames_(sheet) {
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) {
    return [];
  }

  var userValues = sheet.getRange('C2:C' + lastRow).getDisplayValues();
  var users = [];

  for (var i = 0; i < userValues.length; i++) {
    var name = String(userValues[i][0] || '').trim();
    if (name) {
      users.push(name);
    }
  }

  users.sort(function(a, b) {
    return a.localeCompare(b, undefined, { sensitivity: 'base' });
  });

  return users;
}

/**
 * Administrator username from cell A2 of the published Time Keeping admin sheet.
 * The PIN hash in B2 is never returned.
 */
function handleTimekeepingAdminUser() {
  try {
    var admin = readTimekeepingAdmin_();
    if (!admin.username) {
      return json({ result: 'error', message: 'The administrator account could not be loaded.' });
    }
    return json({ result: 'success', username: admin.username });
  } catch (err) {
    return json({ result: 'error', message: 'The administrator account could not be loaded.' });
  }
}

/**
 * Checks the Time Keeping administrator PIN with the same bcrypt comparison
 * used for SCS AUTH. Does not replace or create an employee session.
 */
function handleTimekeepingAdminLogin(p) {
  ensureBcryptReady_();

  var username = String(p.username || '').trim();
  var pin = String(p.pin || '').trim();
  if (!username || !pin) return json({ result: 'failure' });

  var admin;
  try {
    admin = readTimekeepingAdmin_();
  } catch (err) {
    return json({ result: 'error', message: 'The administrator account could not be loaded.' });
  }

  if (!admin.username || admin.username.toLowerCase() !== username.toLowerCase()) {
    return json({ result: 'failure' });
  }
  if (!isBcryptHash_(admin.hash)) return json({ result: 'failure' });

  try {
    var match = Bcrypt.compareSync(pin, admin.hash);
    if (!match) return json({ result: 'failure' });
    return json({ result: 'success', username: admin.username });
  } catch (err) {
    return json({ result: 'failure' });
  }
}

/**
 * Active employee usernames (staff IDs). PIN hashes are not included.
 */
function handleTimekeepingEmployees() {
  try {
    return json({ result: 'success', users: readTimekeepingEmployees_().names });
  } catch (err) {
    return json({ result: 'error', users: [], message: 'The employee list could not be loaded.' });
  }
}

/**
 * Checks one employee PIN against the published employee sheet.
 * Returns success or failure only. Does not change the administrator session.
 */
function handleTimekeepingVerifyEmployee(p) {
  ensureBcryptReady_();

  var username = String(p.username || '').trim();
  var pin = String(p.pin || '').trim();
  if (!username || !pin) return json({ result: 'failure' });

  var employees;
  try {
    employees = readTimekeepingEmployees_();
  } catch (err) {
    return json({ result: 'error', message: 'The employee list could not be loaded.' });
  }

  var wanted = username.toLowerCase();
  var found = null;
  for (var i = 0; i < employees.records.length; i++) {
    if (employees.records[i].username.toLowerCase() === wanted) {
      found = employees.records[i];
      break;
    }
  }
  if (!found || !isBcryptHash_(found.hash)) return json({ result: 'failure' });

  try {
    var match = Bcrypt.compareSync(pin, found.hash);
    if (!match) return json({ result: 'failure' });
    return json({ result: 'success', username: found.username });
  } catch (err) {
    return json({ result: 'failure' });
  }
}

/**
 * Matches one NDEF token on the private RFID sheet, then checks that the
 * staff ID exists on SCS AUTH and is active. The token list is never returned.
 */
function handleTimekeepingVerifyNfc(p) {
  var token = normaliseNfcToken_(p && p.nfcToken);
  if (!token) return json({ result: 'failure', reason: 'unknown' });

  var rfidSheet;
  var authSheet;
  try {
    var ss = SpreadsheetApp.openById(SSID_AUTH);
    rfidSheet = ss.getSheetByName(SHEET_SCS_AUTH_RFID);
    authSheet = ss.getSheetByName(SHEET_SCS_AUTH) || ss.getSheetByName('SCS Auth');
  } catch (err) {
    return json({ result: 'error', message: 'The NFC list could not be loaded.' });
  }
  if (!rfidSheet || !authSheet) {
    return json({ result: 'error', message: 'The NFC list could not be loaded.' });
  }

  var staffId = findRfidStaffId_(rfidSheet, token);
  if (!staffId) return json({ result: 'failure', reason: 'unknown' });
  if (staffId === 'duplicate') {
    return json({ result: 'failure', reason: 'duplicate' });
  }

  var active = authStaffIsActive_(authSheet, staffId);
  if (active === 'inactive') return json({ result: 'failure', reason: 'inactive' });
  if (active !== true) return json({ result: 'failure', reason: 'unknown' });
  return json({ result: 'success', username: staffId });
}

/** @private */
function normaliseNfcToken_(value) {
  var match = String(value || '').toUpperCase().match(/SCS-[0-9A-F]{32}/);
  return match ? match[0] : '';
}

/** @private */
function nfcTokensMatch_(left, right) {
  if (!left || !right || left.length !== right.length) return false;
  var mismatch = 0;
  for (var i = 0; i < left.length; i++) mismatch |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return mismatch === 0;
}

/** @private */
function headerIndex_(headers, name, fallback) {
  var wanted = String(name || '').toUpperCase();
  for (var i = 0; i < headers.length; i++) {
    if (String(headers[i] || '').trim().toUpperCase() === wanted) return i;
  }
  return fallback;
}

/** @private */
function sheetRows_(sheet) {
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  var lastCol = Math.max(sheet.getLastColumn(), 4);
  return sheet.getRange(1, 1, lastRow, lastCol).getDisplayValues();
}

/** @private */
function findRfidStaffId_(sheet, token) {
  var rows = sheetRows_(sheet);
  if (!rows.length) return '';
  var staffCol = headerIndex_(rows[0], 'STAFF ID', 2);
  var tokenCol = headerIndex_(rows[0], 'RFID TOKEN', 3);
  var found = '';
  for (var i = 1; i < rows.length; i++) {
    var row = rows[i] || [];
    var stored = normaliseNfcToken_(row[tokenCol]);
    if (!nfcTokensMatch_(stored, token)) continue;
    if (found) return 'duplicate';
    found = cleanStaffName_(row[staffCol]);
  }
  return found;
}

/** @private */
function authStaffIsActive_(sheet, staffId) {
  var rows = sheetRows_(sheet);
  if (!rows.length) return '';
  var staffCol = headerIndex_(rows[0], 'STAFF ID', 2);
  var activeCol = headerIndex_(rows[0], 'ACTIVE', 4);
  var wanted = String(staffId || '').toLowerCase();
  for (var i = 1; i < rows.length; i++) {
    var row = rows[i] || [];
    var name = cleanStaffName_(row[staffCol]);
    if (!name || name.toLowerCase() !== wanted) continue;
    return String(row[activeCol] || '').trim().toUpperCase() === 'TRUE' ? true : 'inactive';
  }
  return '';
}

/** @private */
function readTimekeepingAdmin_() {
  var rows = parsePublishedCsv_(fetchPublishedCsv_(TIMEKEEPING_ADMIN_CSV_URL));
  var row = rows.length > 1 ? rows[1] : [];
  return {
    username: cleanStaffName_(row[0]),
    hash: String(row[1] || '').trim()
  };
}

/** @private */
function readTimekeepingEmployees_() {
  var rows = parsePublishedCsv_(fetchPublishedCsv_(TIMEKEEPING_EMPLOYEE_CSV_URL));
  var records = [];
  var seen = {};

  for (var i = 1; i < rows.length; i++) {
    var source = rows[i] || [];
    var username = cleanStaffName_(source[2]);
    var hash = String(source[3] || '').trim();
    var active = String(source[4] || '').trim().toUpperCase() === 'TRUE';
    if (!username || !active || !isBcryptHash_(hash)) continue;
    var key = username.toLowerCase();
    if (seen[key]) continue;
    seen[key] = true;
    records.push({ username: username, hash: hash });
  }

  var names = records.map(function (record) { return record.username; });
  names.sort(function (a, b) {
    return a.localeCompare(b, undefined, { sensitivity: 'base' });
  });
  return { names: names, records: records };
}

/** @private */
function cleanStaffName_(value) {
  var name = String(value || '').trim();
  if (!name || isBcryptHash_(name)) return '';
  return name;
}

/** @private */
function isBcryptHash_(value) {
  return /^\$2[aby]\$/.test(String(value || '').trim());
}

/** @private */
function fetchPublishedCsv_(url) {
  var response = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
  var code = response.getResponseCode();
  var text = response.getContentText();
  if (code !== 200 || !text || String(text).replace(/^\uFEFF/, '').trim().charAt(0) === '<') {
    throw new Error('The sign-in list could not be loaded.');
  }
  return text;
}

/** @private */
function parsePublishedCsv_(text) {
  var input = String(text || '').replace(/^\uFEFF/, '');
  var rows = [];
  var row = [];
  var cur = '';
  var inQuotes = false;

  for (var i = 0; i < input.length; i++) {
    var ch = input.charAt(i);
    if (inQuotes) {
      if (ch === '"') {
        if (input.charAt(i + 1) === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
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

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}