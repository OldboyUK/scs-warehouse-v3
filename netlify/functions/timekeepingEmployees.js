const core = require('./timekeepingCore');

exports.handler = async function (event) {
  try {
    if (event.httpMethod !== 'GET' && event.httpMethod !== 'POST') {
      return core.json(405, { result: 'error', users: [], message: 'Method Not Allowed' });
    }

    const admin = core.requireAdmin(event);
    if (!admin) {
      return core.json(401, { result: 'error', users: [], message: 'unauthorised' });
    }

    const scriptURL = core.getAuthScriptUrl();
    if (!scriptURL) {
      return core.json(500, { result: 'error', users: [], message: core.missingAuthUrlMessage() });
    }

    const text = await core.postScript(scriptURL, { action: 'timekeeping_employees' });
    if (core.scriptMissing(text)) {
      return core.json(502, {
        result: 'error',
        users: [],
        message: 'SCS Auth script needs to be updated and redeployed before employees can sign in.'
      });
    }

    const parsed = core.parseScript(text);
    const users = [];
    const seen = {};
    const source = parsed && Array.isArray(parsed.users) ? parsed.users : [];
    source.forEach(function (value) {
      const name = core.safeName(value);
      const key = name.toLowerCase();
      if (!name || seen[key]) return;
      seen[key] = true;
      users.push(name);
    });

    if (!parsed || parsed.result !== 'success') {
      return core.json(200, {
        result: 'error',
        users: [],
        message: 'The employee list could not be loaded.'
      }, core.refreshCookie(event, admin));
    }

    return core.json(200, { result: 'success', users: users }, core.refreshCookie(event, admin));
  } catch (err) {
    console.error('Time Keeping employee list failed');
    return core.json(500, { result: 'error', users: [], message: 'The employee list could not be loaded.' });
  }
};
