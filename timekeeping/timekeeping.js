(function () {
  const EMPLOYEES_URL = '/.netlify/functions/timekeepingEmployees';
  const VERIFY_URL = '/.netlify/functions/timekeepingVerify';
  const NFC_URL = '/.netlify/functions/timekeepingNfc';
  const SUBMIT_URL = '/.netlify/functions/submitTimeRecord';
  const NFC_UNAVAILABLE = 'This browser cannot read NFC tags. Open Time Keeping in Chrome on an Android tablet with NFC. The page uses the tablet’s own reader. iPads, iPhones and desktop browsers cannot scan these tags, and a USB reader is not used here. The tags are MIFARE Classic, so the tablet must be one that can read MIFARE Classic, such as a recent Samsung Galaxy tablet.';

  if (!SCSAuth.isTimekeepingAdmin()) {
    window.location.replace(SCSAuth.isAuthenticated() ? '/menu.html' : '/');
    return;
  }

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
  const nfcInstruction = document.getElementById('nfcInstruction');
  const nfcStatus = document.getElementById('nfcStatus');

  let view = 'admin';
  let employeesLoaded = false;
  let activeEmployee = null;
  let pendingAction = '';
  let saving = false;
  let confirmTimer = null;
  let logoutTimer = null;
  let signedInWith = 'pin';
  let nfcAbort = null;
  let nfcSeen = '';
  let nfcSeenAt = 0;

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
    stopNfcScan();
    activeEmployee = null;
    SCSAuth.clearSession();
    window.location.href = '/';
  });

  backBtn.addEventListener('click', function () {
    if (saving) return;
    if (view === 'menu') showView('admin');
    else if (view === 'nfc') showView('menu');
    else if (view === 'employee') showView('menu');
    else if (view === 'actions') {
      var signedWith = activeEmployee && activeEmployee.method === 'nfc' ? 'nfc' : 'pin';
      activeEmployee = null;
      showView(signedWith === 'nfc' ? 'menu' : 'employee');
    } else if (view === 'comment') showView('actions');
    else if (view === 'note') showView('comment');
  });

  document.getElementById('openTimekeeping').addEventListener('click', function () {
    showView('menu');
  });

  document.getElementById('signInPin').addEventListener('click', function () {
    activeEmployee = null;
    signedInWith = 'pin';
    employeePin.value = '';
    showView('employee');
    loadEmployees();
  });

  document.getElementById('signInNfc').addEventListener('click', function () {
    activeEmployee = null;
    signedInWith = 'nfc';
    startNfcScan();
  });

  document.getElementById('nfcCancel').addEventListener('click', function () {
    if (saving) return;
    activeEmployee = null;
    showView('menu');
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
    if (view === 'nfc' && next !== 'nfc') stopNfcScan();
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

      signedInWith = 'pin';
      activeEmployee = { username: data.username, pin: pin, method: 'pin' };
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
        body: JSON.stringify(employee.method === 'nfc'
          ? { username: employee.username, token: employee.token, action: action, comment: comment }
          : { username: employee.username, pin: employee.pin, action: action, comment: comment })
      });
      if (response.status === 401) {
        endAdminSession();
        return;
      }
      const data = JSON.parse(await response.text());
      if (data.result !== 'success') {
        activeEmployee = null;
        showView(employee.method === 'nfc' ? 'menu' : 'employee');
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
    var method = signedInWith;
    activeEmployee = null;
    pendingAction = '';
    signedInWith = 'pin';
    employeePin.value = '';
    commentField.value = '';
    if (employeeSelect.options.length) employeeSelect.value = '';
    if (method === 'nfc') {
      showView('menu');
      return;
    }
    showView('employee');
    employeeSelect.focus();
  }

  function nfcAvailable() {
    return window.isSecureContext && typeof window.NDEFReader === 'function';
  }

  function stopNfcScan() {
    if (!nfcAbort) return;
    nfcAbort.abort();
    nfcAbort = null;
  }

  function ndefText(record) {
    if (!record || !record.data) return '';
    try {
      var bytes = new Uint8Array(record.data.buffer, record.data.byteOffset, record.data.byteLength);
      var whole = new TextDecoder('utf-8').decode(bytes);
      if (record.recordType === 'text' && bytes.length) {
        var langLength = bytes[0] & 0x3f;
        if (langLength > 0 && langLength <= 16 && 1 + langLength < bytes.length) {
          var decoded = new TextDecoder((bytes[0] & 0x80) ? 'utf-16be' : 'utf-8').decode(bytes.subarray(1 + langLength));
          if (/SCS-[0-9A-F]{32}/i.test(decoded)) return decoded;
        }
      }
      return whole;
    } catch (err) {
      return '';
    }
  }

  function tokenFromMessage(message) {
    var records = message && message.records ? message.records : [];
    for (var i = 0; i < records.length; i++) {
      var match = String(ndefText(records[i])).toUpperCase().match(/SCS-[0-9A-F]{32}/);
      if (match) return match[0];
    }
    return '';
  }

  async function startNfcScan() {
    stopNfcScan();
    nfcSeen = '';
    nfcSeenAt = 0;
    nfcInstruction.textContent = 'Hold your NFC tag against the reader';
    nfcStatus.textContent = 'Starting the reader…';
    showView('nfc');
    if (!nfcAvailable()) {
      nfcInstruction.textContent = 'NFC is not available on this tablet';
      nfcStatus.textContent = NFC_UNAVAILABLE;
      return;
    }

    try {
      var reader = new window.NDEFReader();
      nfcAbort = new AbortController();
      await reader.scan({ signal: nfcAbort.signal });
      if (view !== 'nfc') {
        stopNfcScan();
        return;
      }
      nfcStatus.textContent = 'Hold your NFC tag against the reader';
      reader.addEventListener('reading', function (event) {
        if (view !== 'nfc' || saving) return;
        var token = tokenFromMessage(event.message);
        if (!token) {
          nfcStatus.textContent = 'This tag has no SCS token. Hold an employee tag against the reader, or sign in with a PIN.';
          return;
        }
        var now = Date.now();
        if (token === nfcSeen && now - nfcSeenAt < 4000) return;
        nfcSeen = token;
        nfcSeenAt = now;
        verifyNfc(token);
      });
      reader.addEventListener('readingerror', function () {
        if (view !== 'nfc') return;
        nfcStatus.textContent = 'The tag could not be read. Hold it flat against the reader and try again.';
      });
    } catch (err) {
      if (view !== 'nfc') return;
      var name = err && err.name;
      nfcInstruction.textContent = 'NFC is not available on this tablet';
      if (name === 'NotAllowedError') {
        nfcStatus.textContent = 'Chrome blocked NFC. Allow NFC for this site when Chrome asks, then tap Sign in with NFC again.';
      } else if (name === 'NotSupportedError') {
        nfcStatus.textContent = NFC_UNAVAILABLE;
      } else {
        nfcStatus.textContent = 'The NFC reader could not be started. ' + NFC_UNAVAILABLE;
      }
    }
  }

  async function verifyNfc(token) {
    if (saving || view !== 'nfc') return;
    hideError();
    saving = true;
    nfcStatus.textContent = 'Checking the tag…';

    try {
      var response = await fetch(NFC_URL, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: token })
      });
      if (response.status === 401) {
        endAdminSession();
        return;
      }
      var data = JSON.parse(await response.text());
      if (view !== 'nfc') return;
      if (data.result !== 'success' || !data.username) {
        nfcSeenAt = Date.now();
        nfcStatus.textContent = 'Hold your NFC tag against the reader';
        showError(data.message || 'Unrecognised NFC tag. Please try again or sign in with your PIN.');
        return;
      }

      signedInWith = 'nfc';
      activeEmployee = { username: data.username, token: token, method: 'nfc' };
      employeeHeading.textContent = data.username;
      showView('actions');
    } catch (err) {
      if (view === 'nfc') {
        nfcStatus.textContent = 'Hold your NFC tag against the reader';
        showError('The NFC tag could not be checked. Please try again.');
      }
    } finally {
      saving = false;
    }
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
    stopNfcScan();
    activeEmployee = null;
    SCSAuth.clearSession();
    window.location.href = '/';
  }
})();
