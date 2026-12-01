const core = require('./timekeepingCore');

exports.handler = async function (event) {
  try {
    if (event.httpMethod !== 'POST') {
      return core.json(405, { result: 'error', message: 'Method Not Allowed' });
    }

    const admin = core.requireAdmin(event);
    if (!admin) {
      return core.json(401, { result: 'error', message: 'unauthorised' });
    }
    const cookie = core.refreshCookie(event, admin);

    let payload = {};
    try {
      payload = JSON.parse(event.body || '{}');
    } catch (err) {
      return core.json(400, { result: 'error', message: 'The clocking record could not be read.' }, cookie);
    }

    const clockAction = String(payload.action || '').trim();
    if (core.CLOCK_ACTIONS.indexOf(clockAction) === -1) {
      return core.json(400, { result: 'error', message: 'Choose a clocking action.' }, cookie);
    }

    let comments = String(payload.comment == null ? '' : payload.comment).replace(/\u0000/g, '').trim();
    if (comments.length > 1000) {
      return core.json(400, { result: 'error', message: 'Comments must be 1000 characters or fewer.' }, cookie);
    }

    const username = core.safeName(payload.username);
    const pin = String(payload.pin || '').trim();
    if (!username || !/^\d{8}$/.test(pin)) {
      return core.json(200, {
        result: 'failure',
        message: 'The PIN does not match this employee. Please try again.'
      }, cookie);
    }

    const authURL = core.getAuthScriptUrl();
    if (!authURL) {
      return core.json(500, { result: 'error', message: core.missingAuthUrlMessage() }, cookie);
    }

    const verifiedText = await core.postScript(authURL, {
      action: 'timekeeping_verify_employee',
      username: username,
      pin: pin
    });
    if (core.scriptMissing(verifiedText)) {
      return core.json(502, {
        result: 'error',
        message: 'SCS Auth script needs to be updated and redeployed before clocking can be saved.'
      }, cookie);
    }

    const verified = core.parseScript(verifiedText);
    const confirmed = verified ? core.safeName(verified.username) : '';
    if (verified && verified.result === 'error') {
      return core.json(200, {
        result: 'error',
        message: core.publicMessage(verified.message, 'Unable to check the PIN. Please try again.')
      }, cookie);
    }
    if (!verified || verified.result !== 'success' || !confirmed) {
      return core.json(200, {
        result: 'failure',
        message: 'The PIN does not match this employee. Please try again.'
      }, cookie);
    }

    const hrURL = core.getHrScriptUrl();
    if (!hrURL) {
      return core.json(500, { result: 'error', message: core.missingHrUrlMessage() }, cookie);
    }

    const savedText = await core.postScript(hrURL, {
      action: 'timekeeping_clock',
      username: confirmed,
      clockAction: clockAction,
      comments: comments
    });
    if (core.scriptMissing(savedText)) {
      return core.json(502, {
        result: 'error',
        message: 'The HR script needs to be updated and redeployed before clocking can be saved.'
      }, cookie);
    }

    const saved = core.parseScript(savedText);
    if (!saved || saved.result !== 'success' || !saved.recordedAt) {
      return core.json(200, {
        result: 'error',
        message: core.publicMessage(saved && saved.message, 'The clocking record could not be saved. Please try again.')
      }, cookie);
    }

    return core.json(200, {
      result: 'success',
      username: confirmed,
      action: clockAction,
      recordedAt: String(saved.recordedAt)
    }, cookie);
  } catch (err) {
    console.error('Time Keeping save failed');
    return core.json(500, { result: 'error', message: 'The clocking record could not be saved. Please try again.' });
  }
};
