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
      return core.json(400, { result: 'failure', message: 'The NFC tag could not be read.' });
    }

    const token = core.nfcToken(payload.token);
    if (!token) {
      return core.json(200, {
        result: 'failure',
        message: 'Unrecognised NFC tag. Please try again or sign in with your PIN.'
      }, core.refreshCookie(event, admin));
    }

    let checked;
    try {
      checked = await core.verifyNfcToken(token);
    } catch (err) {
      return core.json(200, {
        result: 'error',
        message: 'The NFC tag could not be checked. Please try again.'
      }, core.refreshCookie(event, admin));
    }

    const username = checked && checked.result === 'success' ? core.safeName(checked.username) : '';
    if (!username) {
      return core.json(200, {
        result: 'failure',
        message: core.nfcFailureMessage(checked)
      }, core.refreshCookie(event, admin));
    }

    return core.json(200, {
      result: 'success',
      username: username
    }, core.refreshCookie(event, admin));
  } catch (err) {
    console.error('Time Keeping NFC verification failed');
    return core.json(500, { result: 'error', message: 'The NFC tag could not be checked. Please try again.' });
  }
};
