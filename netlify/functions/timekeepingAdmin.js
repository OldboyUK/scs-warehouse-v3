const core = require('./timekeepingCore');
const credentials = require('./timekeepingCredentials');

exports.handler = async function (event) {
  try {
    if (event.httpMethod !== 'GET' && event.httpMethod !== 'POST') {
      return core.json(405, { result: 'error', message: 'Method Not Allowed' });
    }

    const admin = await credentials.loadAdmin();
    return core.json(200, { result: 'success', username: admin.username });
  } catch (err) {
    console.error('Time Keeping admin lookup failed');
    return core.json(200, {
      result: 'error',
      message: 'The administrator account could not be loaded.'
    });
  }
};
