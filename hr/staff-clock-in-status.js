const app = document.getElementById('app');
const STAFF_CSV_URL =
  'https://docs.google.com/spreadsheets/d/e/2PACX-1vRwmwFtehlAvkStjr7fPHhvV6tYNL6iGBprG2S5cKb5uXJprHkuiIJxyx17-vF4S3QKjmTRCoFIbu-a/pub?gid=2069425380&single=true&output=csv';

const COL_STAFF_ID = 2;
const COL_DEPARTMENT = 3;
const COL_WORK_STATUS = 4;
const COL_DATE_TIME = 5;

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, function (match) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[match];
  });
}

function parseCSV(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    const next = text[i + 1];

    if (char === '"' && inQuotes && next === '"') {
      cell += '"';
      i++;
    } else if (char === '"') {
      inQuotes = !inQuotes;
    } else if (char === ',' && !inQuotes) {
      row.push(cell);
      cell = '';
    } else if ((char === '\n' || char === '\r') && !inQuotes) {
      if (char === '\r' && next === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += char;
    }
  }

  row.push(cell);
  if (row.length > 1 || String(row[0] || '').trim()) rows.push(row);
  return rows;
}

function cellText(row, index) {
  return String(row && row[index] != null ? row[index] : '').trim();
}

function displayCell(value) {
  return value ? value : '-';
}

function parseStaffClockCsv(text) {
  const source = String(text || '').replace(/^\uFEFF/, '');
  const parsed = parseCSV(source);
  const rows = [];

  for (let i = 1; i < parsed.length; i++) {
    const record = parsed[i];
    const staffId = cellText(record, COL_STAFF_ID);
    if (!staffId) continue;

    rows.push({
      staffId: staffId,
      department: displayCell(cellText(record, COL_DEPARTMENT)),
      workStatus: displayCell(cellText(record, COL_WORK_STATUS)),
      dateTime: displayCell(cellText(record, COL_DATE_TIME))
    });
  }

  return rows;
}

function cellMarkup(label, value) {
  const blank = value === '-' ? ' class="hr-clock-blank"' : '';
  return '<td data-label="' + escapeHTML(label) + '"><span' + blank + '>' + escapeHTML(value) + '</span></td>';
}

function statusMarkup(value) {
  const key = String(value || '').trim().toLowerCase();
  let className = '';
  if (key === 'clock in') className = 'hr-status-badge hr-status-badge--clock-in';
  else if (key === 'clock out') className = 'hr-status-badge hr-status-badge--clock-out';
  else if (value === '-') className = 'hr-clock-blank';
  const classAttr = className ? ' class="' + className + '"' : '';
  return '<td data-label="WORK STATUS"><span' + classAttr + '>' + escapeHTML(value) + '</span></td>';
}

function showLoading() {
  app.innerHTML =
    '<p class="hr-welcome">Staff Clock In Status</p>' +
    '<p class="hr-intro">Current clock-in status for all staff.</p>' +
    '<p class="status hr-clock-loading" role="status" aria-live="polite">' +
      '<span class="hr-clock-spinner" aria-hidden="true"></span>' +
      'Loading staff clock in status…' +
    '</p>';
}

function showError(message) {
  app.innerHTML =
    '<p class="hr-welcome">Staff Clock In Status</p>' +
    '<div class="hr-form-card">' +
      '<p class="status text-error" role="alert">' + escapeHTML(message) + '</p>' +
      '<div class="actions">' +
        '<a href="index.html" class="btn btn-ghost">Back</a>' +
        '<button type="button" class="btn btn-primary" onclick="loadStaffClockInStatus()">Try again</button>' +
      '</div>' +
    '</div>';
}

function renderTable(rows) {
  if (!rows.length) {
    app.innerHTML =
      '<p class="hr-welcome">Staff Clock In Status</p>' +
      '<div class="hr-form-card">' +
        '<p class="hr-intro">No staff records were found.</p>' +
        '<div class="actions">' +
          '<a href="index.html" class="btn btn-ghost">Back</a>' +
          '<button type="button" class="btn btn-primary" onclick="loadStaffClockInStatus()">Try again</button>' +
        '</div>' +
      '</div>';
    return;
  }

  const bodyRows = rows.map(function (row) {
    return '<tr>' +
      cellMarkup('STAFF ID', row.staffId) +
      cellMarkup('DEPARTMENT', row.department) +
      statusMarkup(row.workStatus) +
      cellMarkup('DATE TIME', row.dateTime) +
    '</tr>';
  }).join('');

  const countLabel = rows.length === 1 ? '1 staff member' : rows.length + ' staff members';

  app.innerHTML =
    '<p class="hr-welcome">Staff Clock In Status</p>' +
    '<p class="hr-intro">' + escapeHTML(countLabel) + '.</p>' +
    '<div class="table-wrap hr-clock-table">' +
      '<table>' +
        '<thead>' +
          '<tr>' +
            '<th>STAFF ID</th>' +
            '<th>DEPARTMENT</th>' +
            '<th>WORK STATUS</th>' +
            '<th>DATE TIME</th>' +
          '</tr>' +
        '</thead>' +
        '<tbody>' + bodyRows + '</tbody>' +
      '</table>' +
    '</div>';
}

function loadStaffClockInStatus() {
  if (!app) return;
  showLoading();

  const url = STAFF_CSV_URL + '&cb=' + Date.now();

  fetch(url, { cache: 'no-store', redirect: 'follow' })
    .then(function (response) {
      if (!response.ok) {
        throw new Error('Staff clock in status could not be retrieved.');
      }
      return response.text();
    })
    .then(function (text) {
      if (!text || /^\s*</.test(text)) {
        throw new Error('Staff clock in status could not be retrieved.');
      }
      renderTable(parseStaffClockCsv(text));
    })
    .catch(function (err) {
      console.error(err);
      showError('Staff clock in status could not be retrieved. Check your connection and try again.');
    });
}

window.loadStaffClockInStatus = loadStaffClockInStatus;
loadStaffClockInStatus();
