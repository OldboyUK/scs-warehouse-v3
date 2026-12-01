const core = require('./timekeepingCore');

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

    const scriptURL = core.getAuthScriptUrl();
    if (!scriptURL) {
      return core.json(500, { result: 'error', message: core.missingAuthUrlMessage() });
    }

    const text = await core.postScript(scriptURL, {
      action: 'timekeeping_verify_employee',
      username: username,
      pin: pin
    });

    if (core.scriptMissing(text)) {
      return core.json(502, {
        result: 'error',
        message: 'SCS Auth script needs to be updated and redeployed before employees can sign in.'
      });
    }

    const parsed = core.parseScript(text);
    const confirmed = parsed ? core.safeName(parsed.username) : '';
    if (parsed && parsed.result === 'error') {
      return core.json(200, {
        result: 'error',
        message: core.publicMessage(parsed.message, 'Unable to check the PIN. Please try again.')
      }, core.refreshCookie(event, admin));
    }
    if (!parsed || parsed.result !== 'success' || !confirmed) {
      return core.json(200, {
        result: 'failure',
        message: 'The PIN does not match this employee. Please try again.'
      }, core.refreshCookie(event, admin));
    }

    return core.json(200, {
      result: 'success',
      username: confirmed
    }, core.refreshCookie(event, admin));
  } catch (err) {
    console.error('Time Keeping employee verification failed');
    return core.json(500, { result: 'error', message: 'Unable to check the PIN. Please try again.' });
  }
};
