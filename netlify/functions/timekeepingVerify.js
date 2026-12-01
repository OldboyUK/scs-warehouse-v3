const core = require('./timekeepingCore');
const credentials = require('./timekeepingCredentials');

exports.handler = async function (event) {
  try {
    if (event.httpMethod !== 'POST') {
      return core.json(405, { result: 'failure', message: 'Method Not Allowed' });
    }

    const admin = core.requireAdmin(event);
    if (!admin) {
      return core.json(401, { result: 'failure', message: 'unauthorised' });
    }

    let payload = {};
    try {
      payload = JSON.parse(event.body || '{}');
    } catch (err) {
      return core.json(400, { result: 'failure', message: 'The sign-in could not be read.' });
    }

    const username = core.safeName(payload.username);
    const pin = String(payload.pin || '').trim();
    if (!username || !/^\d{8}$/.test(pin)) {
      return core.json(200, {
        result: 'failure',
        message: 'The PIN does not match this employee. Please try again.'
      }, core.refreshCookie(event, admin));
    }

    let checked;
    try {
      checked = await credentials.verifyEmployee(username, pin);
    } catch (err) {
      return core.json(200, {
        result: 'error',
        message: 'Unable to check the PIN. Please try again.'
      }, core.refreshCookie(event, admin));
    }

    if (!checked.ok || !checked.username) {
      return core.json(200, {
        result: 'failure',
        message: 'The PIN does not match this employee. Please try again.'
      }, core.refreshCookie(event, admin));
    }

    return core.json(200, {
      result: 'success',
      username: checked.username
    }, core.refreshCookie(event, admin));
  } catch (err) {
    console.error('Time Keeping employee verification failed');
    return core.json(500, { result: 'error', message: 'Unable to check the PIN. Please try again.' });
  }
};
