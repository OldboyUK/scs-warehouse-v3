const core = require('./timekeepingCore');
const credentials = require('./timekeepingCredentials');

exports.handler = async function (event) {
  try {
    if (event.httpMethod !== 'GET' && event.httpMethod !== 'POST') {
      return core.json(405, { result: 'error', users: [], message: 'Method Not Allowed' });
    }

    const admin = core.requireAdmin(event);
    if (!admin) {
      return core.json(401, { result: 'error', users: [], message: 'unauthorised' });
    }

    const records = await credentials.loadEmployees();
    const users = records.map(function (record) { return record.username; });
    if (!users.length) {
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
