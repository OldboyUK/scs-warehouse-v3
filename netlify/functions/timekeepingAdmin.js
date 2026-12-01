const core = require('./timekeepingCore');

exports.handler = async function (event) {
  try {
    if (event.httpMethod !== 'GET' && event.httpMethod !== 'POST') {
      return core.json(405, { result: 'error', message: 'Method Not Allowed' });
    }

    const scriptURL = core.getAuthScriptUrl();
    if (!scriptURL) {
      return core.json(500, { result: 'error', message: core.missingAuthUrlMessage() });
    }

    const text = await core.postScript(scriptURL, { action: 'timekeeping_admin_user' });
    if (core.scriptMissing(text)) {
      return core.json(502, {
        result: 'error',
        message: 'SCS Auth script needs to be updated and redeployed before Time Keeping can sign in.'
      });
    }

    const parsed = core.parseScript(text);
    const username = parsed ? core.safeName(parsed.username) : '';
    if (!parsed || parsed.result !== 'success' || !username) {
      return core.json(200, {
        result: 'error',
        message: 'The administrator account could not be loaded.'
      });
    }

    return core.json(200, { result: 'success', username: username });
  } catch (err) {
    console.error('Time Keeping admin lookup failed');
    return core.json(500, { result: 'error', message: 'The administrator account could not be loaded.' });
  }
};
