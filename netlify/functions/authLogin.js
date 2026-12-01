const fetch = require('node-fetch');
const { getAuthScriptUrl, missingAuthUrlMessage } = require('./scriptConfig');
const session = require('./session');
const credentials = require('./timekeepingCredentials');
const SHARED_TOKEN = 'J4PAN88';

exports.handler = async function (event) {
  try {
    if (event.httpMethod !== 'POST') {
      return { statusCode: 405, body: JSON.stringify({ result: 'failure' }) };
    }

    let payload = {};
    try {
      payload = JSON.parse(event.body || '{}');
    } catch (_) {
      return { statusCode: 400, body: JSON.stringify({ result: 'failure' }) };
    }

    if (payload.timekeepingAdmin === true) {
      return timekeepingAdminLogin(event, payload);
    }

    const scriptURL = getAuthScriptUrl();
    if (!scriptURL) {
      return {
        statusCode: 500,
        body: JSON.stringify({ result: 'failure', message: missingAuthUrlMessage() })
      };
    }

    const body = new URLSearchParams();
    body.append('action', 'auth_login');
    body.append('username', String(payload.username || '').trim());
    body.append('pin', String(payload.pin || '').trim());
    body.append('token', SHARED_TOKEN);

    const response = await fetch(scriptURL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body
    });

    const text = await response.text();

    if (/Script function not found/i.test(text) || text.trim().startsWith('<!DOCTYPE')) {
      return {
        statusCode: 502,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          result: 'failure',
          message: 'SCS Auth script is missing doPost. Copy the latest Auth.js into Apps Script and redeploy.'
        })
      };
    }

    let parsed = null;
    try { parsed = JSON.parse(text); } catch (err) { parsed = null; }
    let cookie = '';
    if (parsed && parsed.result === 'success') {
      const token = session.signSession(String(payload.username || '').trim());
      if (token) cookie = session.cookieHeader(token, session.requestIsSecure(event));
    }

    return session.cookieResponse(response.status || 200, text, cookie);
  } catch (err) {
    console.error('Auth login error:', err);
    return { statusCode: 500, body: JSON.stringify({ result: 'failure' }) };
  }
};

async function timekeepingAdminLogin(event, payload) {
  const username = String(payload.username || '').trim();
  const pin = String(payload.pin || '').trim();
  let checked = { ok: false };
  try {
    checked = await credentials.verifyAdmin(username, pin);
  } catch (err) {
    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      body: JSON.stringify({
        result: 'error',
        message: 'The administrator account could not be loaded.'
      })
    };
  }

  if (!checked.ok || !checked.username) {
    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      body: JSON.stringify({ result: 'failure' })
    };
  }

  const exp = Date.now() + session.TIMEKEEPING_SESSION_MS;
  const token = session.signSession(checked.username, exp, 'timekeeping');
  const cookie = token
    ? session.cookieHeader(token, session.requestIsSecure(event), session.TIMEKEEPING_SESSION_MS)
    : '';
  return session.cookieResponse(200, JSON.stringify({
    result: 'success',
    username: checked.username
  }), cookie);
}
