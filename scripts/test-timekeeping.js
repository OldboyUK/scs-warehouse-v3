const fs = require('fs');
const http = require('http');
const path = require('path');
const vm = require('vm');
const session = require('../netlify/functions/session');

let passes = 0;
let failures = 0;

function assert(condition, message) {
  if (!condition) {
    failures++;
    console.error('FAIL: ' + message);
  } else {
    passes++;
  }
}

function assertEqual(actual, expected, message) {
  if (actual !== expected) {
    failures++;
    console.error('FAIL: ' + message + ' (expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual) + ')');
  } else {
    passes++;
  }
}

function loadAppsScript(file, sandbox) {
  const source = fs.readFileSync(path.join(__dirname, '..', 'GOOGLE SCRIPTS', file), 'utf8');
  const wrapped = '(function(){\n' + source + '\nreturn { doPost: doPost };\n})()';
  return vm.runInNewContext(wrapped, sandbox, { filename: file });
}

function scriptResult(value) {
  return JSON.parse(value.text);
}

function contentService() {
  return {
    MimeType: { JSON: 'JSON' },
    createTextOutput: function (text) {
      return {
        setMimeType: function () {
          return { text: text };
        }
      };
    }
  };
}

const ADMIN_CSV = [
  'STAFF ID,PIN Hash,Hint',
  'Alex Admin,$2a$12$admin,do not leak this hint'
].join('\n');

const EMPLOYEE_CSV = [
  'FIRST NAME,LAST NAME,STAFF ID,PIN Hash,ACTIVE,TEMP PIN',
  'Jody,Ranni,Jody R,$2a$12$emp,TRUE,',
  'Zoe,Ibbotson,Zoe I,$2a$12$zoe,FALSE,99999999',
  'Sam,Quoted,"Sam, Q",$2a$12$sam,true,temp-secret',
  'No,Hash,No Hash,,TRUE,plain-temp',
  'Old,One,Old One,$2a$12$old,FALSE,'
].join('\n');

const compares = [];
const fetches = [];
let authOpens = 0;

const auth = loadAppsScript('Auth.js', {
  secureRandomBytesForBcrypt: function () { return []; },
  Bcrypt: {
    hashSync: function () { return ''; },
    compareSync: function (pin, hash) {
      compares.push({ pin: pin, hash: hash });
      return (hash === '$2a$12$admin' && pin === '87654321')
        || (hash === '$2a$12$emp' && pin === '11223344')
        || (hash === '$2a$12$sam' && pin === '44332211')
        || (hash === '$2a$12$hash1' && pin === '12345678');
    },
    setRandomFallback: function () {}
  },
  UrlFetchApp: {
    fetch: function (url) {
      fetches.push(String(url));
      const body = String(url).indexOf('gid=1818386818') !== -1
        ? ADMIN_CSV
        : (String(url).indexOf('gid=559712901') !== -1 ? EMPLOYEE_CSV : '<html>no</html>');
      const code = body.charAt(0) === '<' ? 500 : 200;
      return {
        getResponseCode: function () { return code; },
        getContentText: function () { return body; }
      };
    }
  },
  SpreadsheetApp: {
    openById: function () {
      authOpens++;
      const authRows = [
        ['FIRST NAME', 'LAST NAME', 'STAFF ID', 'PIN Hash', 'ACTIVE', 'TEMP PIN'],
        ['Alex', 'A', 'Alex', '$2a$12$hash1', 'TRUE', ''],
        ['Blair', 'B', 'Blair', '$2a$12$hash2', 'TRUE', ''],
        ['Jody', 'Ranni', 'Jody R', '$2a$12$emp', 'TRUE', ''],
        ['Zoe', 'Ibbotson', 'Zoe I', '$2a$12$zoe', 'FALSE', '']
      ];
      const rfidRows = [
        ['FIRST NAME', 'LAST NAME', 'STAFF ID', 'RFID TOKEN'],
        ['Jody', 'Ranni', 'Jody R', 'SCS-A9B686AA6BD9C636B1C872A8FE2CB438'],
        ['Zoe', 'Ibbotson', 'Zoe I', 'scs-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'],
        ['Missing', 'Person', 'Missing P', 'SCS-CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC'],
        ['Jody', 'Copy', 'Jody R', 'SCS-DDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDD'],
        ['Other', 'Copy', 'Other P', 'SCS-DDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDD']
      ];
      function sheetFor(rows) {
        return {
          getLastRow: function () { return rows.length; },
          getLastColumn: function () { return rows[0].length; },
          getRange: function (row, col, numRows) {
            if (typeof row === 'string') {
              const text = row;
              if (text.indexOf('C') === 0) {
                return { getDisplayValues: function () { return rows.slice(1).map(function (line) { return [line[2]]; }); } };
              }
              if (text.indexOf('D') === 0) {
                return { getDisplayValues: function () { return rows.slice(1).map(function (line) { return [line[3]]; }); } };
              }
              return { getDisplayValues: function () { return []; } };
            }
            const values = [];
            for (let r = 0; r < numRows; r++) {
              const source = rows[row - 1 + r] || [];
              const width = arguments[3] || source.length;
              const line = [];
              for (let c = 0; c < width; c++) line.push(source[col - 1 + c] || '');
              values.push(line);
            }
            return { getDisplayValues: function () { return values; } };
          }
        };
      }
      return {
        getSheetByName: function (name) {
          if (name === 'SCS AUTH [RFID]') return sheetFor(rfidRows);
          if (name === 'SCS AUTH' || name === 'SCS Auth') return sheetFor(authRows);
          return null;
        }
      };
    }
  },
  ContentService: contentService()
});

function authPost(fields) {
  const before = fetches.length;
  const result = scriptResult(auth.doPost({ parameter: Object.assign({ token: 'J4PAN88' }, fields) }));
  return { result: result, fetched: fetches.length > before };
}

(function normalLoginStillUsesAuthSheet() {
  const opens = authOpens;
  const seen = compares.length;
  const response = authPost({ action: 'auth_login', username: 'Alex', pin: '12345678' });
  assertEqual(response.result.result, 'success', 'normal login still succeeds against SCS AUTH');
  assertEqual(response.fetched, false, 'normal login does not read the Time Keeping sheets');
  assertEqual(authOpens, opens + 1, 'normal login still opens the auth spreadsheet');
  assertEqual(compares[seen].hash, '$2a$12$hash1', 'normal login compares the SCS AUTH hash');
  assert(JSON.stringify(response.result).indexOf('$2') === -1, 'normal login response contains no hash');
})();

(function nfcLookupUsesThePrivateSheet() {
  const token = 'SCS-A9B686AA6BD9C636B1C872A8FE2CB438';
  const ok = authPost({ action: 'timekeeping_verify_nfc', nfcToken: token });
  assertEqual(ok.result.result, 'success', 'a matching NFC token returns the staff ID');
  assertEqual(ok.result.username, 'Jody R', 'the staff ID comes from the RFID sheet');
  assertEqual(ok.fetched, false, 'NFC lookup does not read the published employee CSV');
  assert(JSON.stringify(ok.result).indexOf(token) === -1, 'the token is not returned to the browser');

  const wrapped = authPost({ action: 'timekeeping_verify_nfc', nfcToken: 'tag ' + token.toLowerCase() + ' end' });
  assertEqual(wrapped.result.username, 'Jody R', 'the SCS token is accepted in any letter case');

  const inactive = authPost({ action: 'timekeeping_verify_nfc', nfcToken: 'SCS-BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB' });
  assertEqual(inactive.result.reason, 'inactive', 'an inactive employee is rejected');
  assert(JSON.stringify(inactive.result).indexOf('SCS-') === -1, 'an inactive result does not contain the token');

  const missing = authPost({ action: 'timekeeping_verify_nfc', nfcToken: 'SCS-CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC' });
  assertEqual(missing.result.reason, 'unknown', 'a token with no auth row is rejected');

  const duplicate = authPost({ action: 'timekeeping_verify_nfc', nfcToken: 'SCS-DDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDD' });
  assertEqual(duplicate.result.reason, 'duplicate', 'a token used by two employees is rejected');

  const serial = authPost({ action: 'timekeeping_verify_nfc', nfcToken: '04A12B3C' });
  assertEqual(serial.result.reason, 'unknown', 'a chip serial number is not an employee token');
})();

(function adminCredentials() {
  const user = authPost({ action: 'timekeeping_admin_user' });
  assertEqual(user.result.result, 'success', 'admin username loads');
  assertEqual(user.result.username, 'Alex Admin', 'admin username is cell A2');
  assert(JSON.stringify(user.result).indexOf('hint') === -1, 'admin hint is not returned');
  assert(JSON.stringify(user.result).indexOf('$2') === -1, 'admin hash is not returned');

  const wrongName = authPost({ action: 'timekeeping_admin_login', username: 'Someone Else', pin: '87654321' });
  assertEqual(wrongName.result.result, 'failure', 'admin login rejects a different username');

  const wrongPin = authPost({ action: 'timekeeping_admin_login', username: 'alex admin', pin: '00000000' });
  assertEqual(wrongPin.result.result, 'failure', 'admin login rejects the wrong PIN');
  assert(JSON.stringify(wrongPin.result).indexOf('$2') === -1, 'rejected admin login contains no hash');

  const ok = authPost({ action: 'timekeeping_admin_login', username: 'Alex Admin', pin: '87654321' });
  assertEqual(ok.result.result, 'success', 'admin login accepts the published hash');
  assertEqual(ok.result.username, 'Alex Admin', 'admin login returns the canonical username');
  assert(JSON.stringify(ok.result).indexOf('$2') === -1, 'successful admin login contains no hash');
})();

(function employees() {
  const list = authPost({ action: 'timekeeping_employees' });
  assertEqual(list.result.result, 'success', 'employee list loads');
  assertEqual(list.result.users.join('|'), 'Jody R|Sam, Q', 'only active employees with hashes are listed');
  const body = JSON.stringify(list.result);
  assert(body.indexOf('$2') === -1, 'employee list contains no PIN hash');
  assert(body.indexOf('temp-secret') === -1 && body.indexOf('99999999') === -1, 'temporary PINs are not listed');

  const bad = authPost({ action: 'timekeeping_verify_employee', username: 'Jody R', pin: '00000000' });
  assertEqual(bad.result.result, 'failure', 'incorrect employee PIN is rejected');
  assert(JSON.stringify(bad.result).indexOf('$2') === -1, 'rejected employee PIN response contains no hash');

  const inactive = authPost({ action: 'timekeeping_verify_employee', username: 'Zoe I', pin: '11223344' });
  assertEqual(inactive.result.result, 'failure', 'inactive employees cannot sign in');

  const good = authPost({ action: 'timekeeping_verify_employee', username: 'jody r', pin: '11223344' });
  assertEqual(good.result.result, 'success', 'employee PIN matches the published hash');
  assertEqual(good.result.username, 'Jody R', 'employee verification keeps the sheet username');
  assert(!Object.prototype.hasOwnProperty.call(good.result, 'hash'), 'verification does not return a hash');

  const quoted = authPost({ action: 'timekeeping_verify_employee', username: 'Sam, Q', pin: '44332211' });
  assertEqual(quoted.result.result, 'success', 'quoted staff IDs still verify');
})();

function createSheet(options) {
  const settings = options || {};
  let maxRows = settings.maxRows || 6;
  let sheetId = settings.sheetId == null ? 369448332 : settings.sheetId;
  const cells = {};
  const writes = [];
  const appends = [];
  function id(row, col) { return row + ':' + col; }
  function cell(row, col) {
    const key = id(row, col);
    if (!cells[key]) cells[key] = { value: '', formula: '' };
    return cells[key];
  }
  const sheet = {
    writes: writes,
    appends: appends,
    cell: cell,
    getSheetId: function () { return sheetId; },
    getMaxRows: function () { return maxRows; },
    getRange: function (row, col, numRows, numCols) {
      return {
        getDisplayValues: function () {
          const out = [];
          for (let r = 0; r < numRows; r++) {
            const line = [];
            for (let c = 0; c < numCols; c++) {
              const item = cell(row + r, col + c);
              line.push(item.value == null ? '' : String(item.value));
            }
            out.push(line);
          }
          return out;
        },
        setValues: function (values) {
          writes.push({ row: row, col: col, numRows: numRows, numCols: numCols, values: JSON.parse(JSON.stringify(values)) });
          if (settings.onWrite) settings.onWrite();
          values.forEach(function (line, r) {
            line.forEach(function (value, c) {
              const item = cell(row + r, col + c);
              item.value = value;
              item.formula = '';
            });
          });
        }
      };
    },
    appendRow: function (values) {
      maxRows += 1;
      appends.push(values.slice());
      values.forEach(function (value, index) {
        cell(maxRows, index + 1).value = value;
      });
    }
  };
  return sheet;
}

let hrSheet = null;
let lockHeld = false;
let lockWaits = 0;
let formatCalls = [];
let flushed = 0;

const hr = loadAppsScript('HR.js', {
  SpreadsheetApp: {
    openById: function (id) {
      if (id !== '1cA-BHIu3cOora4XfDZuRlwXyRc-x7troiI7arnmM04Q') throw new Error('unexpected spreadsheet');
      return {
        getSpreadsheetTimeZone: function () { return 'Europe/London'; },
        getSheetByName: function (name) {
          if (name === 'Time Records') return hrSheet;
          return null;
        }
      };
    },
    flush: function () { flushed++; }
  },
  Session: { getScriptTimeZone: function () { return 'Etc/UTC'; } },
  Utilities: {
    formatDate: function (date, tz, format) {
      formatCalls.push({ tz: tz, format: format, isDate: date instanceof Date });
      return '01/12/2026 16:45:07';
    }
  },
  LockService: {
    getScriptLock: function () {
      return {
        tryLock: function () {
          lockWaits++;
          if (lockHeld) return false;
          lockHeld = true;
          return true;
        },
        releaseLock: function () { lockHeld = false; }
      };
    }
  },
  ContentService: contentService()
});

function clock(fields) {
  return scriptResult(hr.doPost({
    parameter: Object.assign({
      token: 'J4PAN88',
      action: 'timekeeping_clock'
    }, fields)
  }));
}

(function timeRecords() {
  hrSheet = createSheet();
  hrSheet.cell(2, 1).value = 'Existing Person';
  hrSheet.cell(2, 2).value = '01/01/2026 08:00:00';
  hrSheet.cell(2, 3).value = 'Clock In';
  hrSheet.cell(2, 4).value = 'keep me';
  hrSheet.cell(2, 5).value = 'Pin';
  hrSheet.cell(2, 6).formula = '=A2';
  hrSheet.cell(2, 6).value = 'formula-display';
  hrSheet.cell(3, 6).formula = '=A3';
  hrSheet.cell(3, 6).value = 'next-formula';

  const saved = clock({ username: 'Jody R', clockAction: 'Clock In', comments: '' });
  assertEqual(saved.result, 'success', 'clock in is saved');
  assertEqual(saved.recordedAt, '01/12/2026 16:45:07', 'date and time come from the script');
  assertEqual(formatCalls[0].tz, 'Europe/London', 'date uses the spreadsheet timezone');
  assertEqual(formatCalls[0].format, 'dd/MM/yyyy HH:mm:ss', 'full date and time are stored');
  assertEqual(hrSheet.writes.length, 1, 'one range is written');
  assertEqual(hrSheet.writes[0].row, 3, 'the next blank row is used');
  assertEqual(hrSheet.writes[0].col, 1, 'writing starts at column A');
  assertEqual(hrSheet.writes[0].numCols, 5, 'only columns A to E are written');
  assertEqual(hrSheet.writes[0].values[0].join('|'), 'Jody R|01/12/2026 16:45:07|Clock In||Pin', 'blank comment and Pin method are stored');
  assertEqual(hrSheet.cell(2, 1).value, 'Existing Person', 'existing records are not overwritten');
  assertEqual(hrSheet.cell(2, 4).value, 'keep me', 'existing comments stay in place');
  assertEqual(hrSheet.cell(2, 6).formula, '=A2', 'column F on the existing row is untouched');
  assertEqual(hrSheet.cell(3, 6).formula, '=A3', 'column F on the new row is untouched');
  assertEqual(hrSheet.cell(3, 6).value, 'next-formula', 'column F display is not cleared');

  const withNote = clock({ username: 'Sam, Q', clockAction: 'Start break', comments: 'Back at two' });
  assertEqual(withNote.result, 'success', 'start break is saved');
  assertEqual(hrSheet.writes[1].row, 4, 'the following record uses the next row');
  assertEqual(hrSheet.writes[1].values[0][2], 'Start break', 'start break label is stored');
  assertEqual(hrSheet.writes[1].values[0][3], 'Back at two', 'a comment is stored when provided');
  assertEqual(hrSheet.writes[1].values[0][4], 'Pin', 'method stays Pin when a client sends something else');
  assertEqual(hrSheet.cell(3, 1).value, 'Jody R', 'the first new record is still there');

  clock({ username: 'Jody R', clockAction: 'End break', comments: '   ' });
  assertEqual(hrSheet.writes[2].values[0][2], 'End break', 'end break label is stored');
  assertEqual(hrSheet.writes[2].values[0][3], '', 'a blank comment stays blank');

  clock({ username: 'Jody R', clockAction: 'Clock Out', comments: 'Done' });
  assertEqual(hrSheet.writes[3].values[0][2], 'Clock Out', 'clock out label is stored');
  assertEqual(hrSheet.cell(2, 1).value, 'Existing Person', 'earlier rows survive four further writes');

  clock({ username: 'Jody R', clockAction: 'Clock In', comments: '', method: 'NFC' });
  assertEqual(hrSheet.appends[0][4], 'NFC', 'an accepted NFC save is marked NFC');
  clock({ username: 'Jody R', clockAction: 'Start break', comments: '', method: 'spoof' });
  assertEqual(hrSheet.appends[1][4], 'Pin', 'an unknown method is stored as Pin');

  const before = hrSheet.writes.length;
  const rejected = clock({ username: 'Jody R', clockAction: 'Delete everything', comments: '' });
  assertEqual(rejected.result, 'error', 'unknown clock actions are rejected');
  assertEqual(hrSheet.writes.length, before, 'rejected actions do not write');

  const overtime = scriptResult(hr.doPost({ parameter: { token: 'J4PAN88', action: 'overtime_submit' } }));
  assertEqual(overtime.result, 'error', 'overtime submissions still use their own handler');
  assertEqual(hrSheet.writes.length, before, 'overtime submissions do not write Time Records');
})();

(function concurrencyAndSheetGuard() {
  hrSheet = createSheet({ maxRows: 4 });
  hrSheet.cell(2, 1).value = 'Full';
  hrSheet.cell(3, 1).value = 'Full';
  hrSheet.cell(4, 1).value = 'Full';
  hrSheet.cell(4, 6).formula = '=A4';
  const appended = clock({ username: 'Jody R', clockAction: 'Clock In', comments: '' });
  assertEqual(appended.result, 'success', 'a full sheet appends a new row');
  assertEqual(hrSheet.appends.length, 1, 'appendRow is used only when A–E are full');
  assertEqual(hrSheet.appends[0][4], 'Pin', 'appended method is Pin');
  assertEqual(hrSheet.cell(4, 6).formula, '=A4', 'appending does not clear an earlier column F');
  assertEqual(hrSheet.writes.length, 0, 'a full sheet is not overwritten');

  hrSheet = createSheet({
    onWrite: function () {
      const nested = clock({ username: 'Other Person', clockAction: 'Start break', comments: 'race' });
      assertEqual(nested.result, 'error', 'a second save waits instead of sharing the row');
      assert(nested.message.indexOf('Another clocking record') === 0, 'the busy message is returned');
    }
  });
  const outer = clock({ username: 'Jody R', clockAction: 'End break', comments: '' });
  assertEqual(outer.result, 'success', 'the first save still completes');
  assertEqual(hrSheet.writes.length, 1, 'the overlapping save does not write a second row');
  assertEqual(hrSheet.cell(2, 1).value, 'Jody R', 'the first employee keeps the row');
  assertEqual(lockHeld, false, 'the lock is released after the save');

  hrSheet = createSheet({ sheetId: 111 });
  const missed = clock({ username: 'Jody R', clockAction: 'Clock In', comments: '' });
  assertEqual(missed.result, 'error', 'the wrong worksheet is refused');
  assertEqual(hrSheet.writes.length, 0, 'a gid mismatch writes nothing');
})();

(function sessionsStaySeparate() {
  const normal = session.signSession('Alex');
  const normalUser = session.verifySession(normal);
  assertEqual(normalUser.username, 'Alex', 'ordinary sessions still verify');
  assertEqual(normalUser.role, '', 'ordinary sessions have no Time Keeping role');
  assert(normalUser.expiresAt - Date.now() < session.SESSION_MS + 1000, 'ordinary sessions still expire after eight hours');
  assert(normalUser.expiresAt - Date.now() > session.SESSION_MS - 5000, 'ordinary session lifetime is unchanged');

  const cookie = session.cookieHeader(normal, true);
  assert(cookie.indexOf('Max-Age=' + Math.floor(session.SESSION_MS / 1000)) !== -1, 'ordinary cookies keep the eight hour lifetime');
  assertEqual(session.requireTimekeepingAdmin({ headers: { cookie: cookie } }), null, 'an ordinary session cannot open Time Keeping writes');

  const exp = Date.now() + session.TIMEKEEPING_SESSION_MS;
  const adminToken = session.signSession('Alex Admin', exp, 'timekeeping');
  const admin = session.verifySession(adminToken);
  assertEqual(admin.role, 'timekeeping', 'Time Keeping sessions keep their role');
  assertEqual(admin.username, 'Alex Admin', 'Time Keeping sessions keep the administrator');
  const adminCookie = session.cookieHeader(adminToken, false, session.TIMEKEEPING_SESSION_MS);
  assert(adminCookie.indexOf('Max-Age=' + Math.floor(session.TIMEKEEPING_SESSION_MS / 1000)) !== -1, 'the station cookie lasts until logout');
  assertEqual(session.requireTimekeepingAdmin({ headers: { cookie: adminCookie } }).username, 'Alex Admin', 'the station cookie authorises Time Keeping');
})();

(function browserSessionDoesNotExpireTheStation() {
  const store = new Map();
  const window = { location: { href: '', pathname: '/menu.html' } };
  const localStorage = {
    getItem: function (key) { return store.has(key) ? store.get(key) : null; },
    setItem: function (key, value) { store.set(key, String(value)); },
    removeItem: function (key) { store.delete(key); }
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'auth-session.js'), 'utf8'), {
    window: window,
    localStorage: localStorage,
    fetch: function () {}
  }, { filename: 'auth-session.js' });

  window.SCSAuth.setSession('Alex');
  const stored = JSON.parse(localStorage.getItem('scs_auth_session'));
  stored.expiresAt = Date.now() - 1000;
  localStorage.setItem('scs_auth_session', JSON.stringify(stored));
  assertEqual(window.SCSAuth.isAuthenticated(), false, 'ordinary sessions still expire');

  window.SCSAuth.setSession('Alex Admin', { persistent: true });
  assertEqual(window.SCSAuth.isTimekeepingAdmin(), true, 'the administrator session is marked as Time Keeping');
  assertEqual(window.SCSAuth.getUsername(), 'Alex Admin', 'the administrator name remains available');
  const persistent = JSON.parse(localStorage.getItem('scs_auth_session'));
  delete persistent.expiresAt;
  persistent.expiresAt = Date.now() - 1000;
  localStorage.setItem('scs_auth_session', JSON.stringify(persistent));
  assertEqual(window.SCSAuth.isTimekeepingAdmin(), true, 'employee activity cannot age out the administrator session');
  assertEqual(window.SCSAuth.getUsername(), 'Alex Admin', 'the administrator is not replaced');

  assertEqual(window.SCSAuth.requireAuth('/'), false, 'the station is sent to Time Keeping from other pages');
  assertEqual(window.location.href, '/timekeeping/', 'other modules do not keep the station');
  window.location.pathname = '/timekeeping/';
  assertEqual(window.SCSAuth.requireAuth('/'), true, 'the Time Keeping page accepts the administrator');

  window.SCSAuth.clearSession();
  window.SCSAuth.setSession('Alex');
  window.location.pathname = '/warehouse/';
  window.location.href = '';
  assertEqual(window.SCSAuth.requireAuth('/'), true, 'ordinary users still pass the existing page guard');
  assertEqual(window.location.href, '', 'ordinary users are not redirected to Time Keeping');
})();

function listen(server) {
  return new Promise(function (resolve) {
    server.listen(0, '127.0.0.1', function () { resolve(server.address().port); });
  });
}

function handlerEvent(method, body, cookie) {
  return {
    httpMethod: method,
    body: body || '',
    headers: cookie ? { cookie: cookie } : {}
  };
}

function cookieToken(response) {
  const raw = response && response.headers && response.headers['Set-Cookie'];
  if (!raw) return '';
  const first = String(raw).split(';')[0];
  const eq = first.indexOf('=');
  return decodeURIComponent(first.slice(eq + 1));
}

async function handlerFlow() {
  const calls = [];
  const server = http.createServer(function (req, res) {
    let body = '';
    req.on('data', function (chunk) { body += chunk; });
    req.on('end', function () {
      const params = new URLSearchParams(body);
      calls.push({ action: params.get('action'), body: body, username: params.get('username') });
      const action = params.get('action');
      if (action === 'auth_login') {
        res.end(JSON.stringify({ result: params.get('pin') === '12345678' ? 'success' : 'failure' }));
        return;
      }
      if (action === 'timekeeping_admin_login') {
        const ok = params.get('username') === 'Alex Admin' && params.get('pin') === '87654321';
        res.end(JSON.stringify(ok ? { result: 'success', username: 'Alex Admin' } : { result: 'failure' }));
        return;
      }
      if (action === 'timekeeping_verify_employee') {
        const ok = params.get('username') === 'Jody R' && params.get('pin') === '11223344';
        res.end(JSON.stringify(ok ? { result: 'success', username: 'Jody R' } : { result: 'failure' }));
        return;
      }
      if (action === 'timekeeping_verify_nfc') {
        const token = params.get('nfcToken');
        if (token === 'SCS-A9B686AA6BD9C636B1C872A8FE2CB438') {
          res.end(JSON.stringify({ result: 'success', username: 'Jody R' }));
          return;
        }
        if (token === 'SCS-BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB') {
          res.end(JSON.stringify({ result: 'failure', reason: 'inactive' }));
          return;
        }
        res.end(JSON.stringify({ result: 'failure', reason: 'unknown' }));
        return;
      }
      if (action === 'timekeeping_clock') {
        assert(body.indexOf('11223344') === -1, 'the PIN is not sent to the spreadsheet script');
        assert(body.indexOf('SCS-') === -1, 'the NFC token is not sent to the time sheet');
        assert(params.get('method') === 'Pin' || params.get('method') === 'NFC', 'the server chooses Pin or NFC');
        res.end(JSON.stringify({
          result: 'success',
          username: params.get('username'),
          action: params.get('clockAction'),
          recordedAt: '01/12/2026 16:45:07'
        }));
        return;
      }
      res.end(JSON.stringify({ result: 'error', message: 'unexpected' }));
    });
  });

  const port = await listen(server);
  process.env.AUTH_SCRIPT_URL = 'http://127.0.0.1:' + port + '/auth';
  process.env.HR_SCRIPT_URL = 'http://127.0.0.1:' + port + '/hr';
  const credentials = require('../netlify/functions/timekeepingCredentials');
  const adminHash = credentials.hashPinForTests('87654321');
  const employeeHash = credentials.hashPinForTests('11223344');
  credentials.usePublishedCsvForTests({
    admin: 'STAFF ID,PIN Hash,Hint\nTime Keeper,' + adminHash + ',Where is Solitude?\n',
    employees: [
      'FIRST NAME,LAST NAME,STAFF ID,PIN Hash,ACTIVE,TEMP PIN',
      'Jody,R,Jody R,' + employeeHash + ',TRUE,temp-secret'
    ].join('\n')
  });
  const authLogin = require('../netlify/functions/authLogin');
  const adminLookup = require('../netlify/functions/timekeepingAdmin');
  const submit = require('../netlify/functions/submitTimeRecord');

  const listed = await adminLookup.handler(handlerEvent('GET'));
  const listedBody = JSON.parse(listed.body);
  assertEqual(listedBody.result, 'success', 'the administrator name loads from the published sheet');
  assertEqual(listedBody.username, 'Time Keeper', 'the only administrator is filled from cell A2');
  assert(listed.body.indexOf(adminHash) === -1, 'the administrator lookup does not return the PIN hash');
  assert(listed.body.indexOf('Solitude') === -1, 'the administrator lookup does not return the hint');

  const ordinary = await authLogin.handler(handlerEvent('POST', JSON.stringify({ username: 'Alex', pin: '12345678' })));
  const ordinaryUser = session.verifySession(cookieToken(ordinary));
  assertEqual(ordinaryUser.username, 'Alex', 'normal login still creates a session');
  assertEqual(ordinaryUser.role, '', 'normal login does not become a Time Keeping session');
  assert(ordinaryUser.expiresAt - Date.now() < session.SESSION_MS + 1000, 'normal login keeps the eight hour session');

  const station = await authLogin.handler(handlerEvent('POST', JSON.stringify({
    username: 'Time Keeper',
    pin: '87654321',
    timekeepingAdmin: true
  })));
  const stationBody = JSON.parse(station.body);
  assertEqual(stationBody.username, 'Time Keeper', 'Time Keeping login keeps the published administrator name');
  assert(station.body.indexOf(adminHash) === -1, 'Time Keeping login does not return the PIN hash');
  const stationUser = session.verifySession(cookieToken(station));
  assertEqual(stationUser.username, 'Time Keeper', 'Time Keeping login stores the administrator');
  assertEqual(stationUser.role, 'timekeeping', 'Time Keeping login is a station session');
  const stationCookie = station.headers['Set-Cookie'];

  const denied = await submit.handler(handlerEvent('POST', JSON.stringify({
    username: 'Jody R',
    pin: '11223344',
    action: 'Clock In',
    comment: ''
  }), session.cookieHeader(session.signSession('Alex'), false)));
  assertEqual(denied.statusCode, 401, 'an ordinary session cannot save a clocking record');

  const wrong = await submit.handler(handlerEvent('POST', JSON.stringify({
    username: 'Jody R',
    pin: '00000000',
    action: 'Clock In',
    comment: 'should not save'
  }), stationCookie));
  assertEqual(JSON.parse(wrong.body).result, 'failure', 'the handler rejects an incorrect employee PIN');
  assertEqual(calls.filter(function (call) { return call.action === 'timekeeping_clock'; }).length, 0, 'an incorrect PIN does not write a row');
  const wrongUser = session.verifySession(cookieToken(wrong));
  assertEqual(wrongUser.username, 'Time Keeper', 'a rejected PIN leaves the administrator signed in');
  assertEqual(wrongUser.role, 'timekeeping', 'a rejected PIN does not change the session role');

  const actions = ['Clock In', 'Start break', 'End break', 'Clock Out'];
  for (let i = 0; i < actions.length; i++) {
    const comment = i === 0 ? '' : 'Note ' + actions[i];
    const response = await submit.handler(handlerEvent('POST', JSON.stringify({
      username: 'Jody R',
      pin: '11223344',
      action: actions[i],
      comment: comment,
      method: 'NFC'
    }), stationCookie));
    const data = JSON.parse(response.body);
    assertEqual(data.result, 'success', actions[i] + ' is accepted');
    assertEqual(data.action, actions[i], actions[i] + ' is returned unchanged');
    assertEqual(data.username, 'Jody R', 'the employee name is recorded without replacing the administrator');
    assertEqual(data.recordedAt, '01/12/2026 16:45:07', 'the server time is returned');
    const kept = session.verifySession(cookieToken(response));
    assertEqual(kept.username, 'Time Keeper', 'saving a record refreshes the administrator, not the employee');
    assertEqual(kept.role, 'timekeeping', 'saving a record keeps the station session');
  }

  assertEqual(calls.filter(function (call) { return call.action === 'timekeeping_admin_login'; }).length, 0, 'administrator PIN checks stay off the Apps Script login');
  assertEqual(calls.filter(function (call) { return call.action === 'timekeeping_verify_employee'; }).length, 0, 'employee PIN checks stay off the Apps Script login');
  const clockCalls = calls.filter(function (call) { return call.action === 'timekeeping_clock'; });
  assertEqual(clockCalls.length, 4, 'each accepted action is written once');
  assertEqual(new URLSearchParams(clockCalls[0].body).get('comments'), '', 'NO stores a blank comment');
  assertEqual(new URLSearchParams(clockCalls[1].body).get('comments'), 'Note Start break', 'YES stores the comment');
  assertEqual(new URLSearchParams(clockCalls[0].body).get('clockAction'), 'Clock In', 'the clock action is passed through');
  clockCalls.forEach(function (call) {
    assert(call.body.indexOf('11223344') === -1, 'saved requests do not contain the PIN');
    assertEqual(new URLSearchParams(call.body).get('method'), 'Pin', 'a PIN save is marked Pin even if the browser says NFC');
  });

  const nfcToken = 'SCS-A9B686AA6BD9C636B1C872A8FE2CB438';
  const nfcSaved = await submit.handler(handlerEvent('POST', JSON.stringify({
    username: 'Jody R',
    token: nfcToken,
    action: 'Start break',
    comment: 'NFC note'
  }), stationCookie));
  const nfcBody = JSON.parse(nfcSaved.body);
  assertEqual(nfcBody.result, 'success', 'an NFC tag can save a clocking record');
  assertEqual(nfcBody.action, 'Start break', 'NFC uses the same clocking actions');
  const nfcCall = calls.filter(function (call) { return call.action === 'timekeeping_clock'; }).pop();
  assertEqual(new URLSearchParams(nfcCall.body).get('method'), 'NFC', 'an NFC save is marked NFC');
  assertEqual(new URLSearchParams(nfcCall.body).get('comments'), 'NFC note', 'an NFC save keeps the comment');
  assert(nfcCall.body.indexOf(nfcToken) === -1, 'the time sheet request does not contain the token');
  const nfcAdmin = session.verifySession(cookieToken(nfcSaved));
  assertEqual(nfcAdmin.username, 'Time Keeper', 'NFC clocking leaves the administrator signed in');
  assertEqual(nfcAdmin.role, 'timekeeping', 'NFC clocking does not replace the station session');

  const inactive = await submit.handler(handlerEvent('POST', JSON.stringify({
    username: 'Zoe I',
    token: 'SCS-BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB',
    action: 'Clock Out',
    comment: ''
  }), stationCookie));
  assert(JSON.parse(inactive.body).message.indexOf('inactive') !== -1, 'an inactive NFC employee cannot clock');
  assertEqual(calls.filter(function (call) { return call.action === 'timekeeping_clock'; }).length, 5, 'an inactive tag does not write a row');

  const unknown = await submit.handler(handlerEvent('POST', JSON.stringify({
    token: 'SCS-CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC',
    action: 'Clock In',
    comment: ''
  }), stationCookie));
  assert(JSON.parse(unknown.body).message.indexOf('Unrecognised NFC tag') === 0, 'an unknown tag is refused');
  assertEqual(calls.filter(function (call) { return call.action === 'timekeeping_clock'; }).length, 5, 'an unknown tag does not write a row');

  await new Promise(function (resolve) { server.close(resolve); });
}

handlerFlow().then(function () {
  if (failures) {
    console.error(failures + ' failed, ' + passes + ' passed');
    process.exit(1);
  }
  console.log(passes + ' passed');
}).catch(function (err) {
  console.error(err);
  process.exit(1);
});
