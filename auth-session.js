(function (global) {
  const SESSION_KEY = 'scs_auth_session';
  const SESSION_MS = 8 * 60 * 60 * 1000;

  function getSession() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (!raw) return null;

      const data = JSON.parse(raw);
      if (!data || !data.username) {
        localStorage.removeItem(SESSION_KEY);
        return null;
      }

      // Time Keeping stations stay signed in until Log out. Every other
      // session still expires after 8 hours.
      if (data.persistent === true) {
        if (data.role !== 'timekeeping') {
          localStorage.removeItem(SESSION_KEY);
          return null;
        }
        return data;
      }

      if (!data.expiresAt || Date.now() > data.expiresAt) {
        localStorage.removeItem(SESSION_KEY);
        return null;
      }

      return data;
    } catch (_) {
      localStorage.removeItem(SESSION_KEY);
      return null;
    }
  }

  function setSession(username, options) {
    const persistent = !!(options && options.persistent);
    const record = {
      username: String(username || '').trim()
    };

    if (persistent) {
      record.persistent = true;
      record.role = 'timekeeping';
    } else {
      record.expiresAt = Date.now() + SESSION_MS;
    }

    localStorage.setItem(SESSION_KEY, JSON.stringify(record));
  }

  function clearSession() {
    try { localStorage.removeItem(SESSION_KEY); } catch (err) { /* ignore */ }
    try {
      fetch('/.netlify/functions/authLogout', {
        method: 'POST',
        credentials: 'same-origin',
        keepalive: true
      });
    } catch (err) { /* the local flag is already gone */ }
  }

  function isAuthenticated() {
    return !!getSession();
  }

  function isTimekeepingAdmin() {
    const session = getSession();
    return !!(session && session.persistent === true && session.role === 'timekeeping');
  }

  function getUsername() {
    const session = getSession();
    return session ? session.username : null;
  }

  function onTimekeepingPage() {
    const path = window.location.pathname || '';
    return path === '/timekeeping' || path.indexOf('/timekeeping/') === 0;
  }

  function requireAuth(loginPath) {
    if (isTimekeepingAdmin()) {
      if (!onTimekeepingPage()) {
        window.location.href = '/timekeeping/';
        return false;
      }
      return true;
    }
    if (isAuthenticated()) return true;
    window.location.href = loginPath || 'login.html';
    return false;
  }

  global.SCSAuth = {
    getSession,
    setSession,
    clearSession,
    isAuthenticated,
    isTimekeepingAdmin,
    getUsername,
    requireAuth
  };
})(window);
