const core = require('./timekeepingCore');
const credentials = require('./timekeepingCredentials');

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
    const token = core.nfcToken(payload.token);
    if (token && pin) {
      return core.json(200, {
        result: 'failure',
        message: 'The clocking record could not be saved. Please try again.'
      }, cookie);
    }

    let confirmed = '';
    let method = 'Pin';
    if (token) {
      let nfc;
      try {
        nfc = await core.verifyNfcToken(token);
      } catch (err) {
        return core.json(200, {
          result: 'error',
          message: 'The NFC tag could not be checked. Please try again.'
        }, cookie);
      }
      confirmed = nfc && nfc.result === 'success' ? core.safeName(nfc.username) : '';
      if (!confirmed || (username && confirmed.toLowerCase() !== username.toLowerCase())) {
        return core.json(200, {
          result: 'failure',
          message: core.nfcFailureMessage(nfc)
        }, cookie);
      }
      method = 'NFC';
    } else {
      if (!username || !/^\d{8}$/.test(pin)) {
        return core.json(200, {
          result: 'failure',
          message: 'The PIN does not match this employee. Please try again.'
        }, cookie);
      }

      let verified;
      try {
        verified = await credentials.verifyEmployee(username, pin);
      } catch (err) {
        return core.json(200, {
          result: 'error',
          message: 'Unable to check the PIN. Please try again.'
        }, cookie);
      }
      confirmed = verified && verified.ok ? core.safeName(verified.username) : '';
      if (!confirmed) {
        return core.json(200, {
          result: 'failure',
          message: 'The PIN does not match this employee. Please try again.'
        }, cookie);
      }
    }

    const hrURL = core.getHrScriptUrl();
    if (!hrURL) {
      return core.json(500, { result: 'error', message: core.missingHrUrlMessage() }, cookie);
    }

    const savedText = await core.postScript(hrURL, {
      action: 'timekeeping_clock',
      username: confirmed,
      clockAction: clockAction,
      comments: comments,
      method: method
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
