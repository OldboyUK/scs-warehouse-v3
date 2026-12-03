const fetch = require('node-fetch');
const session = require('./session');
const {
  getAuthScriptUrl,
  getHrScriptUrl,
  missingAuthUrlMessage,
  missingHrUrlMessage
} = require('./scriptConfig');

const SHARED_TOKEN = 'J4PAN88';

const CLOCK_ACTIONS = [
  'Clock In',
  'Start break',
  'End break',
  'Clock Out'
];

function requireAdmin(event) {
  return session.requireTimekeepingAdmin(event);
}

function refreshCookie(event, user) {
  if (!user || !user.username) return '';
  const exp = Date.now() + session.TIMEKEEPING_SESSION_MS;
  const token = session.signSession(user.username, exp, 'timekeeping');
  if (!token) return '';
  return session.cookieHeader(token, session.requestIsSecure(event), session.TIMEKEEPING_SESSION_MS);
}

function json(statusCode, body, cookie) {
  return session.cookieResponse(statusCode, JSON.stringify(body), cookie || '');
}

async function postScript(scriptURL, fields) {
  const body = new URLSearchParams();
  body.append('token', SHARED_TOKEN);
  Object.keys(fields).forEach(function (key) {
    const value = fields[key];
    body.append(key, value == null ? '' : String(value));
  });

  const response = await fetch(scriptURL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body
  });
  return response.text();
}

function scriptMissing(text) {
  const raw = String(text || '').trim();
  return /Script function not found/i.test(raw) || raw.startsWith('<!DOCTYPE') || raw.startsWith('<html');
}

function parseScript(text) {
  try {
    return JSON.parse(text);
  } catch (err) {
    return null;
  }
}

function safeName(value) {
  const name = String(value || '').trim();
  if (!name || name.indexOf('$2') === 0) return '';
  if (name.length > 80) return '';
  return name;
}

function nfcToken(value) {
  const match = String(value || '').toUpperCase().match(/SCS-[0-9A-F]{32}/);
  return match ? match[0] : '';
}

function nfcFailureMessage(parsed) {
  if (parsed && parsed.reason === 'inactive') {
    return 'This employee is inactive. Please see a supervisor or sign in with your PIN.';
  }
  if (parsed && parsed.reason === 'duplicate') {
    return 'This NFC tag matches more than one employee. Please sign in with your PIN.';
  }
  if (parsed && parsed.result === 'error') {
    return publicMessage(parsed.message, 'The NFC tag could not be checked. Please try again.');
  }
  return 'Unrecognised NFC tag. Please try again or sign in with your PIN.';
}

async function verifyNfcToken(token) {
  const authURL = getAuthScriptUrl();
  if (!authURL) return { result: 'error', message: missingAuthUrlMessage() };
  const text = await postScript(authURL, { action: 'timekeeping_verify_nfc', nfcToken: token });
  if (scriptMissing(text)) {
    return {
      result: 'error',
      message: 'The auth script needs to be updated and redeployed before NFC clocking can be used.'
    };
  }
  return parseScript(text) || { result: 'error', message: 'The NFC tag could not be checked. Please try again.' };
}

function publicMessage(message, fallback) {
  const text = String(message || '').replace(/\s+/g, ' ').trim();
  if (!text || text.indexOf('$2') !== -1 || text.length > 240) return fallback;
  return text;
}

module.exports = {
  CLOCK_ACTIONS: CLOCK_ACTIONS,
  requireAdmin: requireAdmin,
  refreshCookie: refreshCookie,
  json: json,
  postScript: postScript,
  scriptMissing: scriptMissing,
  parseScript: parseScript,
  safeName: safeName,
  nfcToken: nfcToken,
  nfcFailureMessage: nfcFailureMessage,
  verifyNfcToken: verifyNfcToken,
  publicMessage: publicMessage,
  getAuthScriptUrl: getAuthScriptUrl,
  getHrScriptUrl: getHrScriptUrl,
  missingAuthUrlMessage: missingAuthUrlMessage,
  missingHrUrlMessage: missingHrUrlMessage
};
