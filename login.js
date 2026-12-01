(function () {
  const AUTH_USERS_URL = '/.netlify/functions/authUsers';
  const AUTH_LOGIN_URL = '/.netlify/functions/authLogin';
  const ADMIN_USER_URL = '/.netlify/functions/timekeepingAdmin';
  const CLOCK_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>';

  const form = document.getElementById('loginForm');
  const usernameLabel = document.getElementById('usernameLabel');
  const usernameSelect = document.getElementById('username');
  const adminUsernameInput = document.getElementById('adminUsername');
  const pinInput = document.getElementById('pin');
  const loginBtn = document.getElementById('loginBtn');
  const loginError = document.getElementById('loginError');
  const loginSubtitle = document.getElementById('loginSubtitle');
  const loginMode = document.getElementById('loginMode');
  const authCard = document.querySelector('.auth-card');

  let adminMode = false;
  let adminUsername = '';
  let adminLoad = null;

  if (SCSAuth.isTimekeepingAdmin()) {
    window.location.replace('/timekeeping/');
    return;
  }

  if (SCSAuth.isAuthenticated()) {
    window.location.replace('/menu.html');
    return;
  }

  pinInput.addEventListener('input', function () {
    pinInput.value = pinInput.value.replace(/\D/g, '').slice(0, 8);
    hideError();
  });

  usernameSelect.addEventListener('change', hideError);

  form.addEventListener('submit', async function (event) {
    event.preventDefault();
    hideError();

    const username = adminMode ? adminUsername : usernameSelect.value.trim();
    const pin = pinInput.value.trim();

    if (!username) {
      showError(adminMode
        ? 'The administrator account could not be loaded.'
        : 'Please select a user.');
      return;
    }

    if (!/^\d{8}$/.test(pin)) {
      showError('Please enter your 8-digit PIN.');
      return;
    }

    setLoading(true);

    try {
      const response = await fetch(AUTH_LOGIN_URL, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(adminMode
          ? { username: username, pin: pin, timekeepingAdmin: true }
          : { username: username, pin: pin })
      });

      const data = JSON.parse(await response.text());

      if (data.result === 'success') {
        if (adminMode) {
          SCSAuth.setSession(data.username || username, { persistent: true });
          window.location.href = '/timekeeping/';
          return;
        }
        SCSAuth.setSession(username);
        window.location.href = '/menu.html';
        return;
      }

      showError(adminMode && data.message ? data.message : 'Invalid PIN.');
      pinInput.value = '';
      pinInput.focus();
    } catch (_) {
      showError('Unable to sign in. Please try again.');
    } finally {
      setLoading(false);
    }
  });

  loadUsers();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountClockToggle);
  } else {
    mountClockToggle();
  }

  async function loadUsers() {
    try {
      const response = await fetch(AUTH_USERS_URL);
      const text = await response.text();
      let data;

      try {
        data = JSON.parse(text);
      } catch (_) {
        throw new Error('Invalid response from server');
      }

      const users = Array.isArray(data.users) ? data.users : [];

      usernameSelect.innerHTML = '';

      if (data.result === 'error' && data.message) {
        usernameSelect.innerHTML = '<option value="">' + data.message + '</option>';
        usernameSelect.disabled = true;
        if (!adminMode) loginBtn.disabled = true;
        return;
      }

      if (!users.length) {
        const emptyMsg = data.message ? String(data.message) : 'No users available';
        usernameSelect.innerHTML = '<option value="">' + emptyMsg + '</option>';
        usernameSelect.disabled = true;
        if (!adminMode) loginBtn.disabled = true;
        return;
      }

      const placeholder = document.createElement('option');
      placeholder.value = '';
      placeholder.textContent = 'Select user…';
      usernameSelect.appendChild(placeholder);

      users.forEach(function (name) {
        const option = document.createElement('option');
        option.value = name;
        option.textContent = name;
        usernameSelect.appendChild(option);
      });

      usernameSelect.disabled = false;
      if (!adminMode) loginBtn.disabled = false;
    } catch (_) {
      usernameSelect.innerHTML = '<option value="">Unable to load users — check Auth script deploy</option>';
      usernameSelect.disabled = true;
      if (!adminMode) loginBtn.disabled = true;
    }
  }

  function mountClockToggle() {
    if (document.getElementById('clockToggle')) return;

    const button = document.createElement('button');
    button.type = 'button';
    button.id = 'clockToggle';
    button.className = 'icon-btn clock-toggle';
    button.setAttribute('aria-pressed', 'false');
    button.setAttribute('aria-label', 'Time Keeping sign in');
    button.title = 'Time Keeping sign in';
    button.setAttribute('data-speech', 'off');
    button.innerHTML = CLOCK_SVG;
    button.addEventListener('click', toggleAdminMode);

    const corner = document.querySelector('.theme-toggle-corner');
    if (corner) {
      corner.appendChild(button);
      return;
    }

    const theme = document.getElementById('themeToggle');
    if (theme && theme.parentNode) {
      theme.parentNode.appendChild(button);
      return;
    }

    const fallback = document.createElement('div');
    fallback.className = 'theme-toggle-corner';
    fallback.appendChild(button);
    document.body.appendChild(fallback);
  }

  function toggleAdminMode() {
    adminMode = !adminMode;
    pinInput.value = '';
    hideError();
    paintAdminMode();
    if (adminMode) loadAdminUsername();
  }

  function paintAdminMode() {
    const button = document.getElementById('clockToggle');
    if (button) {
      button.classList.toggle('is-on', adminMode);
      button.setAttribute('aria-pressed', adminMode ? 'true' : 'false');
      button.setAttribute('aria-label', adminMode ? 'Leave Time Keeping sign in' : 'Time Keeping sign in');
      button.title = adminMode ? 'Leave Time Keeping sign in' : 'Time Keeping sign in';
    }

    if (authCard) authCard.classList.toggle('auth-card-timekeeping', adminMode);
    if (loginMode) loginMode.hidden = !adminMode;
    if (loginSubtitle) {
      loginSubtitle.textContent = adminMode ? 'Time Keeping sign in' : 'Sign in to continue';
    }
    document.title = adminMode ? 'SCS App — Time Keeping sign in' : 'SCS App — Login';

    usernameSelect.hidden = adminMode;
    adminUsernameInput.hidden = !adminMode;
    if (usernameLabel) usernameLabel.htmlFor = adminMode ? 'adminUsername' : 'username';
    if (!adminMode) {
      adminUsernameInput.value = '';
    } else if (adminUsername) {
      adminUsernameInput.value = adminUsername;
    }
    setLoading(false);
  }

  function loadAdminUsername() {
    if (adminUsername) {
      adminUsernameInput.value = adminUsername;
      setLoading(false);
      return;
    }
    if (adminLoad) return;

    adminUsernameInput.value = 'Loading administrator…';
    loginBtn.disabled = true;

    adminLoad = fetch(ADMIN_USER_URL, { credentials: 'same-origin' })
      .then(function (response) { return response.text(); })
      .then(function (text) {
        const data = JSON.parse(text);
        const name = data && data.result === 'success' ? String(data.username || '').trim() : '';
        if (!name || name.indexOf('$2') === 0) throw new Error('missing');
        adminUsername = name;
        if (adminMode) {
          adminUsernameInput.value = name;
          setLoading(false);
        }
      })
      .catch(function () {
        adminUsername = '';
        if (adminMode) {
          adminUsernameInput.value = '';
          showError('The administrator account could not be loaded. Please try again.');
          loginBtn.disabled = true;
        }
      })
      .finally(function () {
        adminLoad = null;
      });
  }

  function showError(message) {
    loginError.textContent = message;
    loginError.hidden = false;
  }

  function hideError() {
    loginError.hidden = true;
  }

  function setLoading(isLoading) {
    if (adminMode) {
      loginBtn.disabled = isLoading || !adminUsername;
    } else {
      loginBtn.disabled = isLoading || usernameSelect.disabled;
    }
    loginBtn.textContent = isLoading ? 'Signing in…' : 'Login';
  }
})();
