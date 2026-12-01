(function () {
  const EMPLOYEES_URL = '/.netlify/functions/timekeepingEmployees';
  const VERIFY_URL = '/.netlify/functions/timekeepingVerify';
  const SUBMIT_URL = '/.netlify/functions/submitTimeRecord';

  if (!SCSAuth.isTimekeepingAdmin()) {
    window.location.replace(SCSAuth.isAuthenticated() ? '/menu.html' : '/');
    return;
  }

  const adminName = document.getElementById('adminName');
  const logoutBtn = document.getElementById('logoutBtn');
  const backBtn = document.getElementById('backBtn');
  const errorEl = document.getElementById('tkError');
  const views = Array.prototype.slice.call(document.querySelectorAll('[data-view]'));
  const employeeSelect = document.getElementById('employeeName');
  const employeePin = document.getElementById('employeePin');
  const employeeLoginBtn = document.getElementById('employeeLoginBtn');
  const employeeForm = document.getElementById('employeeForm');
  const employeeHeading = document.getElementById('employeeHeading');
  const commentForm = document.getElementById('commentForm');
  const commentField = document.getElementById('employeeComment');
  const confirmName = document.getElementById('confirmName');
  const confirmAction = document.getElementById('confirmAction');
  const confirmWhen = document.getElementById('confirmWhen');

  let view = 'admin';
  let employeesLoaded = false;
  let activeEmployee = null;
  let pendingAction = '';
  let saving = false;
  let confirmTimer = null;
  let logoutTimer = null;

  adminName.textContent = SCSAuth.getUsername() || 'Administrator';

  logoutBtn.addEventListener('click', function () {
    if (logoutBtn.getAttribute('data-confirm') !== 'yes') {
      logoutBtn.setAttribute('data-confirm', 'yes');
      logoutBtn.textContent = 'Confirm log out';
      clearTimeout(logoutTimer);
      logoutTimer = setTimeout(function () {
        logoutBtn.removeAttribute('data-confirm');
        logoutBtn.textContent = 'Log out';
      }, 4000);
      return;
    }
    clearTimeout(logoutTimer);
    clearTimeout(confirmTimer);
    activeEmployee = null;
    SCSAuth.clearSession();
    window.location.href = '/';
  });

  backBtn.addEventListener('click', function () {
    if (saving) return;
    if (view === 'menu') showView('admin');
    else if (view === 'employee') showView('menu');
    else if (view === 'actions') {
      activeEmployee = null;
      showView('employee');
    } else if (view === 'comment') showView('actions');
    else if (view === 'note') showView('comment');
  });

  document.getElementById('openTimekeeping').addEventListener('click', function () {
    showView('menu');
  });

  document.getElementById('signInPin').addEventListener('click', function () {
    activeEmployee = null;
    employeePin.value = '';
    showView('employee');
    loadEmployees();
  });

  employeePin.addEventListener('input', function () {
    employeePin.value = employeePin.value.replace(/\D/g, '').slice(0, 8);
    hideError();
  });

  employeeSelect.addEventListener('change', hideError);

  employeeForm.addEventListener('submit', function (event) {
    event.preventDefault();
    verifyEmployee();
  });

  document.querySelectorAll('[data-action]').forEach(function (button) {
    button.addEventListener('click', function () {
      if (!activeEmployee || saving) return;
      pendingAction = button.getAttribute('data-action') || '';
      commentField.value = '';
      showView('comment');
    });
  });

  document.getElementById('commentYes').addEventListener('click', function () {
    if (saving) return;
    commentField.value = '';
    showView('note');
    commentField.focus();
  });

  document.getElementById('commentNo').addEventListener('click', function () {
    submitRecord('');
  });

  commentForm.addEventListener('submit', function (event) {
    event.preventDefault();
    submitRecord(commentField.value);
  });

  document.getElementById('nextEmployee').addEventListener('click', function () {
    returnToEmployeeLogin();
  });

  function showView(next) {
    view = next;
    views.forEach(function (section) {
      section.classList.toggle('hidden', section.getAttribute('data-view') !== next);
    });
    backBtn.classList.toggle('hidden', next === 'admin' || next === 'confirm');
    if (next !== 'confirm') clearTimeout(confirmTimer);
    hideError();
  }

  function showError(message) {
    errorEl.textContent = message;
    errorEl.hidden = false;
  }

  function hideError() {
    errorEl.hidden = true;
  }

  async function loadEmployees() {
    if (employeesLoaded) return;
    employeeSelect.disabled = true;
    employeeLoginBtn.disabled = true;
    employeeSelect.innerHTML = '<option value="">Loading employees…</option>';

    try {
      const response = await fetch(EMPLOYEES_URL, { credentials: 'same-origin' });
      if (response.status === 401) {
        endAdminSession();
        return;
      }
      const data = JSON.parse(await response.text());
      const users = Array.isArray(data.users) ? data.users : [];
      if (data.result !== 'success' || !users.length) {
        employeeSelect.innerHTML = '<option value="">No employees available</option>';
        showError(data.message || 'The employee list could not be loaded.');
        return;
      }

      employeeSelect.innerHTML = '';
      const placeholder = document.createElement('option');
      placeholder.value = '';
      placeholder.textContent = 'Select your name…';
      employeeSelect.appendChild(placeholder);
      users.forEach(function (name) {
        const option = document.createElement('option');
        option.value = name;
        option.textContent = name;
        employeeSelect.appendChild(option);
      });
      employeeSelect.disabled = false;
      employeeLoginBtn.disabled = false;
      employeesLoaded = true;
    } catch (err) {
      employeeSelect.innerHTML = '<option value="">Unable to load employees</option>';
      showError('The employee list could not be loaded.');
    }
  }

  async function verifyEmployee() {
    if (saving) return;
    hideError();

    const username = employeeSelect.value.trim();
    const pin = employeePin.value.trim();
    if (!username) {
      showError('Please select your name.');
      return;
    }
    if (!/^\d{8}$/.test(pin)) {
      showError('Please enter your 8-digit PIN.');
      return;
    }

    saving = true;
    employeeLoginBtn.disabled = true;
    employeeLoginBtn.textContent = 'Checking…';

    try {
      const response = await fetch(VERIFY_URL, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username, pin: pin })
      });
      if (response.status === 401) {
        endAdminSession();
        return;
      }
      const data = JSON.parse(await response.text());
      if (data.result !== 'success' || !data.username) {
        employeePin.value = '';
        employeePin.focus();
        showError(data.message || 'The PIN does not match this employee. Please try again.');
        return;
      }

      activeEmployee = { username: data.username, pin: pin };
      employeePin.value = '';
      employeeHeading.textContent = data.username;
      showView('actions');
    } catch (err) {
      showError('Unable to check the PIN. Please try again.');
    } finally {
      saving = false;
      employeeLoginBtn.disabled = !employeesLoaded;
      employeeLoginBtn.textContent = 'Continue';
    }
  }

  async function submitRecord(comment) {
    if (saving || !activeEmployee || !pendingAction) return;
    hideError();
    saving = true;
    setBusy(true);

    const employee = activeEmployee;
    const action = pendingAction;

    try {
      const response = await fetch(SUBMIT_URL, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: employee.username,
          pin: employee.pin,
          action: action,
          comment: comment
        })
      });
      if (response.status === 401) {
        endAdminSession();
        return;
      }
      const data = JSON.parse(await response.text());
      if (data.result !== 'success') {
        activeEmployee = null;
        showView('employee');
        showError(data.message || 'The clocking record could not be saved. Please try again.');
        return;
      }

      activeEmployee = null;
      pendingAction = '';
      commentField.value = '';
      confirmName.textContent = data.username || employee.username;
      confirmAction.textContent = data.action || action;
      confirmWhen.textContent = data.recordedAt || '';
      showView('confirm');
      clearTimeout(confirmTimer);
      confirmTimer = setTimeout(returnToEmployeeLogin, 5000);
    } catch (err) {
      showError('The clocking record could not be saved. Please try again.');
    } finally {
      saving = false;
      setBusy(false);
    }
  }

  function returnToEmployeeLogin() {
    clearTimeout(confirmTimer);
    activeEmployee = null;
    pendingAction = '';
    employeePin.value = '';
    commentField.value = '';
    if (employeeSelect.options.length) employeeSelect.value = '';
    showView('employee');
    employeeSelect.focus();
  }

  function setBusy(isBusy) {
    document.querySelectorAll('[data-action], #commentYes, #commentNo, #commentSubmit').forEach(function (button) {
      button.disabled = isBusy;
    });
    if (isBusy) {
      document.getElementById('commentNo').textContent = 'Saving…';
      document.getElementById('commentSubmit').textContent = 'Saving…';
    } else {
      document.getElementById('commentNo').textContent = 'No';
      document.getElementById('commentSubmit').textContent = 'Submit';
    }
  }

  function endAdminSession() {
    clearTimeout(confirmTimer);
    activeEmployee = null;
    SCSAuth.clearSession();
    window.location.href = '/';
  }
})();
