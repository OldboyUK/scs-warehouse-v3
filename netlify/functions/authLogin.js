const fetch = require('node-fetch');
const { getAuthScriptUrl, missingAuthUrlMessage } = require('./scriptConfig');
const session = require('./session');
const SHARED_TOKEN = 'J4PAN88';

exports.handler = async function (event) {
  try {
    if (event.httpMethod !== 'POST') {
      return { statusCode: 405, body: JSON.stringify({ result: 'failure' }) };
    }

    const scriptURL = getAuthScriptUrl();
    if (!scriptURL) {
      return {
        statusCode: 500,
        body: JSON.stringify({ result: 'failure', message: missingAuthUrlMessage() })
      };
    }

    let payload = {};
    try {
      payload = JSON.parse(event.body || '{}');
    } catch (_) {
      return { statusCode: 400, body: JSON.stringify({ result: 'failure' }) };
    }

    const timekeepingAdmin = payload.timekeepingAdmin === true;
    const body = new URLSearchParams();
    body.append('action', timekeepingAdmin ? 'timekeeping_admin_login' : 'auth_login');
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
      if (timekeepingAdmin) {
        const name = String(parsed.username || payload.username || '').trim();
        const exp = Date.now() + session.TIMEKEEPING_SESSION_MS;
        const token = session.signSession(name, exp, 'timekeeping');
        if (token) cookie = session.cookieHeader(token, session.requestIsSecure(event), session.TIMEKEEPING_SESSION_MS);
      } else {
        const token = session.signSession(String(payload.username || '').trim());
        if (token) cookie = session.cookieHeader(token, session.requestIsSecure(event));
      }
    }

    return session.cookieResponse(response.status || 200, text, cookie);
  } catch (err) {
    console.error('Auth login error:', err);
    return { statusCode: 500, body: JSON.stringify({ result: 'failure' }) };
  }
};
