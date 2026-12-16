(function () {
  if (!window.SCSAuth || !SCSAuth.isAuthenticated() || !window.ScheduleData || !window.ScheduleProducts) return;

  var data = window.ScheduleData;
  var products = window.ScheduleProducts;
  var MOVE_SLOP = 4;
  var laneMap = {};
  var editingId = null;
  var editorMode = null;
  var editorBlockType = '';
  var editorSnapshot = null;
  var draft = null;
  var editorCategory = '';
  var currentMatch = null;
  var filling = false;
  var drag = null;
  var skipClick = false;
  var gestureHandled = false;
  var navigating = false;
  var yearToken = 0;
  var scrollLock = false;
  var view = 'production';

  var scroll = document.getElementById('scheduleScroll');
  var grid = document.getElementById('scheduleGrid');
  var runSuffix = document.getElementById('runSuffix');
  var modal = document.getElementById('blockEditor');
  var cipChoice = document.getElementById('cipChoice');
  var cipType = document.getElementById('cipType');
  var customChoice = document.getElementById('customChoice');
  var editorTitle = document.getElementById('editorTitle');
  var editorLane = document.getElementById('editorLane');
  var editorError = document.getElementById('editorError');
  var editorCustomer = document.getElementById('editorCustomer');
  var editorProduct = document.getElementById('editorProduct');
  var editorLiquid = document.getElementById('editorLiquid');
  var editorFormat = document.getElementById('editorFormat');
  var editorDate = document.getElementById('editorDate');
  var editorDateDay = document.getElementById('editorDateDay');
  var editorDateWrap = document.getElementById('editorDateWrap');
  var editorFree = document.getElementById('editorFree');
  var editorFreeLabel = document.getElementById('editorFreeLabel');
  var editorAllDayWrap = document.getElementById('editorAllDayWrap');
  var editorAllDay = document.getElementById('editorAllDay');
  var customRecall = { start: 180, end: 240 };
  var editorDetails = document.getElementById('editorDetails');
  var editorCard = document.querySelector('#blockEditor .sch-modal-card');
  var editorVolume = document.getElementById('editorVolume');
  var editorVolumeError = document.getElementById('editorVolumeError');
  var editorStart = document.getElementById('editorStart');
  var editorEnd = document.getElementById('editorEnd');
  var editorDuration = document.getElementById('editorDuration');
  var editorRecur = document.getElementById('editorRecur');
  var editorRecurOn = document.getElementById('editorRecurOn');
  var editorRecurFields = document.getElementById('editorRecurFields');
  var editorRecurEvery = document.getElementById('editorRecurEvery');
  var editorRecurUntil = document.getElementById('editorRecurUntil');
  var editorRecurCount = document.getElementById('editorRecurCount');
  var editorSpan = document.getElementById('editorSpan');
  var editorSpanOn = document.getElementById('editorSpanOn');
  var editorSpanFields = document.getElementById('editorSpanFields');
  var editorSpanEnd = document.getElementById('editorSpanEnd');
  var editorSpanCount = document.getElementById('editorSpanCount');
  var editorSpanCountWrap = document.getElementById('editorSpanCountWrap');
  var editorSpanDays = document.getElementById('editorSpanDays');
  var editorSpanEndWrap = document.getElementById('editorSpanEndWrap');
  var editorTimes = document.querySelector('#blockEditor .sch-times');
  var editorSpanLegacy = false;
  var spanDayState = [];
  var recurConfirm = document.getElementById('recurConfirm');
  var recurConfirmTitle = document.getElementById('recurConfirmTitle');
  var recurConfirmIntro = document.getElementById('recurConfirmIntro');
  var recurConfirmBody = document.getElementById('recurConfirmBody');
  var recurConfirmResult = document.getElementById('recurConfirmResult');
  var recurConfirmBack = document.getElementById('recurConfirmBack');
  var recurConfirmYes = document.getElementById('recurConfirmYes');
  var recurPlan = null;
  var recurPhase = '';
  var lastRecurError = '';
  var editorSwatches = document.getElementById('editorSwatches');
  var editorStatus = document.getElementById('editorStatus');
  var editorCustomerList = document.getElementById('editorCustomerList');
  var editorDelete = document.getElementById('editorDelete');
  var editorDismiss = document.getElementById('editorDismiss');
  var editorConfirm = document.getElementById('editorConfirm');
  var editorActions = document.getElementById('editorActions');
  var sourceStatus = document.getElementById('sourceStatus');
  var sourceMessage = document.getElementById('sourceMessage');
  var sourceRetry = document.getElementById('sourceRetry');
  var statusLegend = document.getElementById('statusLegend');
  var scheduleTitle = document.getElementById('scheduleTitle');
  var tabProduction = document.getElementById('tabProduction');
  var tabBlending = document.getElementById('tabBlending');
  var tabAppointments = document.getElementById('tabAppointments');
  var yearSelect = document.getElementById('yearSelect');
  var weekJump = document.getElementById('weekJump');
  var weekPrev = document.getElementById('weekPrev');
  var weekNext = document.getElementById('weekNext');
  var scheduleKey = document.getElementById('scheduleKey');
  var keyModal = document.getElementById('keyModal');
  var keyTitle = document.getElementById('keyTitle');
  var keyBody = document.getElementById('keyBody');
  var keyClose = document.getElementById('keyClose');
  var currentWeek = document.getElementById('currentWeek');
  var scheduleBackup = document.getElementById('scheduleBackup');
  var mainMenu = document.getElementById('mainMenu');
  var leaveMenu = document.getElementById('leaveMenu');
  var activeCustomer = '';
  var customerMatches = [];
  var customerIndex = -1;
  var customerQuiet = false;
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  function el(className, text) {
    var node = document.createElement('div');
    node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function activeCategories() {
    if (view === 'blending') return data.BLENDING_CATEGORIES;
    if (view === 'appointments') return data.APPOINTMENT_CATEGORIES;
    return data.CATEGORIES;
  }

  function laneCount() {
    return activeCategories().length;
  }

  function isLaneBlock(block) {
    return !!(block && (block.blockType === 'cip' || block.blockType === 'custom'));
  }

  function laneKey(week, day, category) {
    return week + '|' + day + '|' + category;
  }

  function ukDate(date) {
    var day = date.getDate();
    var month = date.getMonth() + 1;
    return (day < 10 ? '0' : '') + day + '-' + (month < 10 ? '0' : '') + month + '-' + date.getFullYear();
  }

  function weekHeading(iso) {
    var info = data.productionInfo(iso);
    if (!info) return '';
    var monday = data.parseISODate(info.weekCommencing);
    var number = info.week < 10 ? '0' + info.week : String(info.week);
    return 'Week ' + number + ' (W/C ' + ukDate(monday) + ')';
  }

  function blockElement(id) {
    return grid.querySelector('.prod-block[data-id="' + CSS.escape(id) + '"]');
  }

  function blockElements(id) {
    return Array.prototype.slice.call(grid.querySelectorAll('.prod-block[data-id="' + CSS.escape(id) + '"]'));
  }

  function removeBlockNodes(id) {
    blockElements(id).forEach(function (node) {
      var span = node.parentElement;
      if (span && span.classList.contains('sch-cip-span')) span.remove();
      else node.remove();
    });
  }

  function markBlockChrome(id) {
    blockElements(id).forEach(function (node) {
      node.classList.toggle('is-editing', id === editingId);
      node.classList.toggle('is-active', !!(drag && drag.id === id));
    });
  }

  function visibleHours(lane) {
    var weekGrid = lane && lane.closest('.sch-grid');
    return weekGrid && weekGrid.classList.contains('is-night') ? 24 : data.DAY_HOURS;
  }

  function hourAt(lane, clientY) {
    var rect = lane.getBoundingClientRect();
    var span = visibleHours(lane);
    var hourHeight = rect.height / span;
    if (!hourHeight) return 0;
    var hour = Math.floor((clientY - rect.top) / hourHeight);
    if (hour < 0) hour = 0;
    if (hour > span - 1) hour = span - 1;
    return hour;
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function durationText(start, end) {
    var hours = (end - start) / 60;
    return hours === 1 ? '1 hour' : hours + ' hours';
  }

  function endOptionLabel(offset) {
    var label = data.minutesToLabel(offset);
    return offset === data.DAY_LENGTH ? label + ' (next day)' : label;
  }

  function fillBlockText(text, block) {
    if (!text) return;
    if (block.product !== 'PLACEHOLDER') {
      text.textContent = block.text || '';
      return;
    }
    text.textContent = '';
    String(block.text || '').split('\n').forEach(function (line) {
      if (!String(line).trim()) return;
      if (line === 'PLACEHOLDER') {
        var pill = document.createElement('span');
        pill.className = 'prod-placeholder';
        pill.textContent = 'PLACEHOLDER';
        text.appendChild(pill);
        return;
      }
      var row = document.createElement('span');
      row.textContent = line;
      text.appendChild(row);
    });
  }

  function paint(node, block, segment) {
    if (!node || !block) return;
    var start = segment ? segment.startOffset : block.startOffset;
    var end = segment ? segment.endOffset : block.endOffset;
    var role = segment ? segment.role : 'only';
    node.dataset.start = String(start);
    node.dataset.end = String(end);
    node.dataset.role = role;
    var periodLabel = node.querySelector('.prod-period');
    if (segment && segment.periodId) {
      node.dataset.periodId = segment.periodId;
      if (!periodLabel) {
        periodLabel = document.createElement('p');
        periodLabel.className = 'prod-period';
        var textNode = node.querySelector('.prod-text');
        if (textNode) node.insertBefore(periodLabel, textNode);
        else node.appendChild(periodLabel);
      }
      periodLabel.textContent = 'Day ' + (segment.periodIndex + 1) + ' of ' + segment.periodCount;
    } else if (periodLabel) {
      periodLabel.remove();
      if (node.dataset.periodId) delete node.dataset.periodId;
    }
    node.classList.toggle('is-multiday', role !== 'only');
    node.classList.toggle('is-span-first', role === 'first');
    node.classList.toggle('is-span-middle', role === 'middle');
    node.classList.toggle('is-span-last', role === 'last');
    node.style.top = 'calc(var(--sch-hour) * ' + (start / 60) + ')';
    node.style.height = 'calc(var(--sch-hour) * ' + ((end - start) / 60) + ')';
    node.style.background = block.backgroundColour;
    node.style.color = data.textColour(block.backgroundColour);
    fillBlockText(node.querySelector('.prod-text'), block);
    var notes = block.schedule === 'blending' ? String(block.freeText || '').trim() : '';
    var note = node.querySelector('.prod-note');
    if (notes) {
      if (!note) {
        note = document.createElement('p');
        note.className = 'prod-note';
        node.appendChild(note);
      }
      note.textContent = notes;
      node.appendChild(note);
    } else if (note) {
      note.remove();
    }
    var white = block.schedule !== 'appointments' && products.isWhiteLabel(block.liquidCode);
    node.classList.toggle('has-flag', white);
    var flag = node.querySelector('.prod-flag');
    if (white) {
      if (!flag) {
        flag = document.createElement('span');
        flag.className = 'prod-flag';
        node.appendChild(flag);
      }
      flag.textContent = 'White Label';
    } else if (flag) {
      flag.remove();
    }
    var spoken = (block.text || 'Empty block').replace(/\s*\n\s*/g, ', ');
    var label = spoken + ', ' +
      data.minutesToLabel(block.startOffset) + ' to ' + endOptionLabel(block.endOffset);
    if (block.endDate) {
      label = spoken + ', ' + spokenDate(data.blockDate(block.weekCommencing, block.day)) + ' ' +
        data.minutesToLabel(block.startOffset) + ' to ' + spokenDate(block.endDate) + ' ' +
        endOptionLabel(block.endOffset);
    }
    if (white) label += ', white label';
    if (notes) {
      node.appendChild(note);
      label += ', notes ' + notes.replace(/\s*\n\s*/g, ', ');
    }
    node.title = label;
    node.setAttribute('aria-label', label);
  }

  function renderBlock(block, segment) {
    var node = document.createElement('div');
    node.className = 'prod-block';
    node.dataset.id = block.id;
    node.setAttribute('role', 'button');
    node.tabIndex = 0;
    node.setAttribute('draggable', 'false');
    var north = document.createElement('span');
    north.className = 'prod-handle prod-handle-n';
    north.dataset.edge = 'start';
    north.setAttribute('role', 'slider');
    north.setAttribute('aria-label', 'Adjust start time');
    north.setAttribute('draggable', 'false');
    var south = document.createElement('span');
    south.className = 'prod-handle prod-handle-s';
    south.dataset.edge = 'end';
    south.setAttribute('role', 'slider');
    south.setAttribute('aria-label', 'Adjust end time');
    south.setAttribute('draggable', 'false');
    var text = document.createElement('p');
    text.className = 'prod-text';
    node.appendChild(north);
    node.appendChild(text);
    node.appendChild(south);
    if (isLaneBlock(block)) {
      var west = document.createElement('span');
      west.className = 'prod-handle prod-handle-w';
      west.dataset.edge = 'lanes-west';
      west.setAttribute('aria-label', 'Cover lanes to the left');
      west.setAttribute('draggable', 'false');
      var east = document.createElement('span');
      east.className = 'prod-handle prod-handle-e';
      east.dataset.edge = 'lanes-east';
      east.setAttribute('aria-label', 'Cover lanes to the right');
      east.setAttribute('draggable', 'false');
      node.appendChild(west);
      node.appendChild(east);
    }
    paint(node, block, segment);
    return node;
  }

  function renderBlocks() {
    scroll.querySelectorAll('.sch-cip-span').forEach(function (node) { node.remove(); });
    Object.keys(laneMap).forEach(function (key) {
      laneMap[key].querySelectorAll('.prod-block').forEach(function (node) { node.remove(); });
    });
    var state = data.getState();
    state.blocks.forEach(function (block) {
      if ((block.schedule || 'production') !== view) return;
      attachBlock(block);
    });
    paintConflicts();
  }

  function conflictMark() {
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    var triangle = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    triangle.setAttribute('fill', '#ffffff');
    triangle.setAttribute('d', 'M12 2.6 1.6 21.2h20.8L12 2.6z');
    var bang = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    bang.setAttribute('fill', '#c40000');
    bang.setAttribute('d', 'M11 9.2h2v6.2h-2zm0 7.4h2v2h-2z');
    svg.appendChild(triangle);
    svg.appendChild(bang);
    return svg;
  }

  function mergeConflictZones(zones) {
    if (!zones.length) return [];
    zones.sort(function (a, b) { return a.start - b.start || a.end - b.end; });
    var merged = [{ start: zones[0].start, end: zones[0].end }];
    for (var i = 1; i < zones.length; i++) {
      var last = merged[merged.length - 1];
      if (zones[i].start <= last.end) {
        if (zones[i].end > last.end) last.end = zones[i].end;
      } else {
        merged.push({ start: zones[i].start, end: zones[i].end });
      }
    }
    return merged;
  }

  function mountConflict(overlay, lane, items, zone) {
    var span = null;
    var spanCount = 1;
    var spanStart = 0;
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if ((item.kind !== 'cip' && item.kind !== 'custom') || item.end <= zone.start || item.start >= zone.end) continue;
      var node = blockElement(item.id);
      var host = node && node.closest('.sch-cip-span');
      if (!host) continue;
      span = host;
      spanCount = item.span || 1;
      spanStart = item.column;
    }
    if (!span) {
      lane.appendChild(overlay);
      return;
    }
    var laneColumn = parseInt(lane.style.gridColumn, 10);
    var index = laneColumn - spanStart;
    if (!(index >= 0) || index >= spanCount) {
      lane.appendChild(overlay);
      return;
    }
    overlay.style.left = 'calc(' + (index * 100 / spanCount) + '% + 2px)';
    overlay.style.width = 'calc(' + (100 / spanCount) + '% - 4px)';
    overlay.style.right = 'auto';
    span.appendChild(overlay);
  }

  var conflictFrame = 0;

  function paintConflicts() {
    if (conflictFrame) return;
    conflictFrame = window.requestAnimationFrame(function () {
      conflictFrame = 0;
      paintConflictNow();
    });
  }

  function paintConflictNow() {
    try {
      grid.querySelectorAll('.sch-conflict').forEach(function (node) { node.remove(); });
      grid.querySelectorAll('.prod-block.is-conflict').forEach(function (node) {
        node.classList.remove('is-conflict');
      });
      if (view !== 'production') return;
      var lanes = {};
      data.getState().blocks.forEach(function (block) {
        if ((block.schedule || 'production') !== 'production') return;
        var pieces = isLaneBlock(block)
          ? [{ week: block.weekCommencing, day: block.day, start: Number(block.startOffset), end: Number(block.endOffset), span: block.laneSpan || 1, category: block.category }]
          : data.blockSegments(block).map(function (segment) {
            return {
              week: segment.weekCommencing,
              day: segment.day,
              start: segment.startOffset,
              end: segment.endOffset,
              span: 1,
              category: block.category
            };
          });
        pieces.forEach(function (piece) {
        var start = piece.start;
        var end = piece.end;
        if (!(end > start)) return;
        var startIndex = categoryIndex(piece.category);
        if (startIndex < 0) return;
        var span = piece.span || 1;
        for (var i = 0; i < span; i++) {
          var category = data.CATEGORIES[startIndex + i];
          if (!category) break;
          var key = laneKey(piece.week, piece.day, category.id);
          var lane = laneMap[key];
          if (!lane) continue;
          if (!lanes[key]) lanes[key] = [];
          lanes[key].push({
            id: block.id,
            start: start,
            end: end,
            kind: isLaneBlock(block) ? block.blockType : 'booking',
            span: span,
            column: parseInt(lane.style.gridColumn, 10) - i
          });
        }
        });
      });
      Object.keys(lanes).forEach(function (key) {
        var items = lanes[key];
        if (items.length < 2) return;
        var zones = [];
        var involved = {};
        for (var a = 0; a < items.length; a++) {
          for (var b = a + 1; b < items.length; b++) {
            var overlapStart = Math.max(items[a].start, items[b].start);
            var overlapEnd = Math.min(items[a].end, items[b].end);
            if (overlapEnd <= overlapStart) continue;
            zones.push({ start: overlapStart, end: overlapEnd });
            involved[items[a].id] = true;
            involved[items[b].id] = true;
          }
        }
        if (!zones.length) return;
        Object.keys(involved).forEach(function (id) {
          blockElements(id).forEach(function (node) { node.classList.add('is-conflict'); });
        });
        var lane = laneMap[key];
        if (!lane) return;
        var limit = visibleHours(lane) * 60;
        mergeConflictZones(zones).forEach(function (zone) {
          if (zone.start >= limit) return;
          var start = zone.start;
          var end = zone.end > limit ? limit : zone.end;
          if (end <= start) return;
          var overlay = document.createElement('div');
          overlay.className = 'sch-conflict';
          var minutes = end - start;
          if (minutes < 90) overlay.classList.add('is-compact');
          if (minutes < 45) overlay.classList.add('is-tight');
          overlay.style.top = 'calc(var(--sch-hour) * ' + (start / 60) + ')';
          overlay.style.height = 'calc(var(--sch-hour) * ' + ((end - start) / 60) + ')';
          overlay.setAttribute('aria-hidden', 'true');
          var mark = document.createElement('span');
          mark.className = 'sch-conflict-mark';
          mark.appendChild(conflictMark());
          var label = document.createElement('span');
          label.className = 'sch-conflict-label';
          label.textContent = 'CONFLICT –\nOVERLAP';
          overlay.appendChild(mark);
          overlay.appendChild(label);
          mountConflict(overlay, lane, items, zone);
        });
      });
    } catch (err) {
      grid.querySelectorAll('.sch-conflict').forEach(function (node) { node.remove(); });
      grid.querySelectorAll('.prod-block.is-conflict').forEach(function (node) {
        node.classList.remove('is-conflict');
      });
    }
  }

  function categoryIndex(id) {
    var lists = [activeCategories(), data.CATEGORIES, data.BLENDING_CATEGORIES, data.APPOINTMENT_CATEGORIES];
    for (var list = 0; list < lists.length; list++) {
      var categories = lists[list];
      for (var i = 0; i < categories.length; i++) {
        if (categories[i].id === id) return i;
      }
    }
    return -1;
  }

  function positionCipSpan(span, block) {
    var lane = laneMap[laneKey(block.weekCommencing, block.day, block.category)];
    if (!lane) return;
    var grid = lane.closest('.sch-grid');
    if (span.parentElement !== grid) grid.appendChild(span);
    var dayIndex = 0;
    data.DAYS.forEach(function (day, index) {
      if (day.id === block.day) dayIndex = index;
    });
    var start = Math.max(0, categoryIndex(block.category));
    var count = block.laneSpan || 1;
    if (stackedDays()) {
      span.style.gridColumn = (2 + start) + ' / span ' + count;
      span.style.gridRow = String(dayBand(dayIndex) + 2);
    } else {
      span.style.gridColumn = (2 + dayIndex * laneCount() + start) + ' / span ' + count;
      span.style.gridRow = '3';
    }
    span.dataset.week = block.weekCommencing;
    span.dataset.day = block.day;
    span.dataset.category = block.category;
  }

  function attachBlock(block) {
    if (!isLaneBlock(block)) {
      var segments = data.blockSegments(block);
      var first = null;
      segments.forEach(function (segment) {
        var lane = laneMap[laneKey(segment.weekCommencing, segment.day, block.category)];
        if (!lane) return;
        var piece = renderBlock(block, segment);
        lane.appendChild(piece);
        if (!first) first = piece;
      });
      return first;
    }
    var node = renderBlock(block);
    var span = document.createElement('div');
    span.className = 'sch-cip-span';
    span.appendChild(node);
    positionCipSpan(span, block);
    return node;
  }

  function stackedDays() {
    return window.matchMedia('(max-width: 800px)').matches;
  }

  function dayBand(dayIndex) {
    // A phone stacks days with one blank row between them. Desktop keeps five rows per day.
    var stride = stackedDays() ? 6 : 5;
    return 1 + dayIndex * stride;
  }

  function dayIndexFor(id) {
    for (var i = 0; i < data.DAYS.length; i++) {
      if (data.DAYS[i].id === id) return i;
    }
    return 0;
  }

  function buildTimeColumn(dayId, copy) {
    var time = el('sch-time' + (copy ? ' sch-time-copy' : ''));
    time.dataset.day = dayId;
    for (var hour = 0; hour < 24; hour++) {
      var tick = el('sch-tick', hour === 0 ? '' : data.minutesToLabel(hour * 60));
      if (hour >= data.DAY_HOURS) tick.classList.add('is-overnight');
      tick.style.top = 'calc(var(--sch-hour) * ' + hour + ')';
      time.appendChild(tick);
    }
    return time;
  }

  function placeGrid(target) {
    var stacked = stackedDays();
    var lanes = laneCount();
    var corner = target.querySelector('.sch-corner:not(.sch-corner-copy)');
    if (corner) {
      corner.style.gridColumn = '1';
      corner.style.gridRow = '1 / span 2';
    }
    var copies = target.querySelectorAll('.sch-corner-copy');
    for (var c = 0; c < copies.length; c++) {
      copies[c].style.gridColumn = '1';
      copies[c].style.gridRow = dayBand(dayIndexFor(copies[c].dataset.day)) + ' / span 2';
    }
    var heads = target.querySelectorAll('.sch-day');
    for (var h = 0; h < heads.length; h++) {
      var headDay = dayIndexFor(heads[h].dataset.day);
      heads[h].style.gridColumn = stacked ? ('2 / span ' + lanes) : ((2 + headDay * lanes) + ' / span ' + lanes);
      heads[h].style.gridRow = stacked ? String(dayBand(headDay)) : '1';
    }
    var cats = target.querySelectorAll('.sch-cat');
    for (var i = 0; i < cats.length; i++) {
      var catDay = dayIndexFor(cats[i].dataset.day);
      var catIndex = Number(cats[i].dataset.cat);
      cats[i].style.gridColumn = String(stacked ? (2 + catIndex) : (2 + catDay * lanes + catIndex));
      cats[i].style.gridRow = stacked ? String(dayBand(catDay) + 1) : '2';
    }
    var times = target.querySelectorAll('.sch-time');
    for (var t = 0; t < times.length; t++) {
      if (stacked) {
        times[t].style.gridColumn = '1';
        times[t].style.gridRow = String(dayBand(dayIndexFor(times[t].dataset.day)) + 2);
      } else if (!times[t].classList.contains('sch-time-copy')) {
        times[t].style.gridColumn = '1';
        times[t].style.gridRow = '3';
      }
    }
    var laneNodes = target.querySelectorAll('.sch-lane');
    for (var n = 0; n < laneNodes.length; n++) {
      var laneDay = dayIndexFor(laneNodes[n].dataset.day);
      var laneCat = categoryIndex(laneNodes[n].dataset.category);
      laneNodes[n].style.gridColumn = String(stacked ? (2 + laneCat) : (2 + laneDay * lanes + laneCat));
      laneNodes[n].style.gridRow = stacked ? String(dayBand(laneDay) + 2) : '3';
    }
    var notes = target.querySelectorAll('.sch-day-note');
    for (var r = 0; r < notes.length; r++) {
      var noteDay = dayIndexFor(notes[r].dataset.day);
      var noteRow = notes[r].dataset.noteRow || '4';
      if (stacked) {
        notes[r].style.gridColumn = '1 / -1';
        notes[r].style.gridRow = String(dayBand(noteDay) + (noteRow === '5' ? 4 : 3));
      } else {
        notes[r].style.gridColumn = (2 + noteDay * lanes) + ' / span ' + lanes;
        notes[r].style.gridRow = noteRow;
      }
    }
  }

  function restackGrids() {
    var boards = grid.querySelectorAll('.sch-grid');
    for (var i = 0; i < boards.length; i++) placeGrid(boards[i]);
    var blocks = data.getState().blocks;
    for (var b = 0; b < blocks.length; b++) {
      if (!isLaneBlock(blocks[b])) continue;
      if ((blocks[b].schedule || 'production') !== view) continue;
      var node = blockElement(blocks[b].id);
      if (!node) continue;
      var span = node.parentElement;
      if (span && span.classList.contains('sch-cip-span')) positionCipSpan(span, blocks[b]);
    }
  }

  function buildWeekGrid(target, week) {
    var corner = el('sch-corner', 'Time');
    target.appendChild(corner);

    var lanes = laneCount();
    var categories = activeCategories();
    data.DAYS.forEach(function (day, dayIndex) {
      if (dayIndex > 0) {
        var extraCorner = el('sch-corner sch-corner-copy', 'Time');
        extraCorner.dataset.day = day.id;
        target.appendChild(extraCorner);
      }
      var head = el('sch-day is-day-end');
      head.dataset.day = day.id;
      var name = document.createElement('span');
      name.textContent = day.label;
      var when = document.createElement('span');
      when.className = 'sch-day-date';
      when.textContent = ukDate(data.parseISODate(dayDate(week, dayIndex)));
      head.appendChild(name);
      head.appendChild(when);
      target.appendChild(head);
      target.appendChild(buildTimeColumn(day.id, dayIndex > 0));
    });

    data.DAYS.forEach(function (day, dayIndex) {
      categories.forEach(function (category, categoryIndex) {
        var classes = 'sch-cat' + (categoryIndex === categories.length - 1 ? ' is-day-end' : '');
        var cell = el(classes, category.label);
        cell.dataset.day = day.id;
        cell.dataset.cat = String(categoryIndex);
        cell.style.gridColumn = String(2 + dayIndex * lanes + categoryIndex);
        cell.style.gridRow = '2';
        target.appendChild(cell);
      });
    });

    data.DAYS.forEach(function (day, dayIndex) {
      categories.forEach(function (category, categoryIndex) {
        var classes = 'sch-lane' + (categoryIndex === categories.length - 1 ? ' is-day-end' : '');
        var lane = el(classes);
        lane.dataset.week = week;
        lane.dataset.day = day.id;
        lane.dataset.category = category.id;
        lane.style.gridColumn = String(2 + dayIndex * lanes + categoryIndex);
        lane.style.gridRow = '3';
        lane.setAttribute('role', 'group');
        lane.setAttribute('aria-label', day.label + ' ' + category.label);
        lane.appendChild(el('sch-midnight'));
        target.appendChild(lane);
        laneMap[laneKey(week, day.id, category.id)] = lane;
      });
    });

    var gutter = el('sch-note-gutter');
    gutter.style.gridColumn = '1';
    gutter.style.gridRow = '4 / span 2';
    target.appendChild(gutter);

    data.DAYS.forEach(function (day, dayIndex) {
      addDayNote(target, week, day, dayIndex, 'important', 'Important', '4');
      addDayNote(target, week, day, dayIndex, 'absence', 'Staff A/L or absence', '5');
    });
    placeGrid(target);
  }

  function weekHasSaturdayBlock(week) {
    var blocks = data.getState().blocks;
    for (var i = 0; i < blocks.length; i++) {
      if ((blocks[i].schedule || 'production') !== view) continue;
      if (blocks[i].weekCommencing === week && blocks[i].day === 'saturday') return true;
    }
    return false;
  }

  function saturdayControl(board, week) {
    var wrap = document.createElement('div');
    wrap.className = 'sch-saturday-wrap';
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'sch-switch sch-saturday-toggle';
    button.setAttribute('aria-label', 'Toggle Saturday');
    var text = document.createElement('span');
    text.textContent = 'Toggle Saturday';
    wrap.appendChild(button);
    wrap.appendChild(text);
    wrap.addEventListener('click', function (event) {
      event.preventDefault();
      if (navigating || button.disabled) return;
      var next = !button.classList.contains('is-on');
      if (!next && weekHasSaturdayBlock(week)) return;
      data.setSaturdayRunning(week, next, view);
      data.persist('week');
      paintSaturday(board);
    });
    return wrap;
  }

  function paintSaturday(board) {
    if (!board) return;
    var week = board.dataset.week;
    var locked = weekHasSaturdayBlock(week);
    var running = locked || data.isSaturdayRunning(week, view);
    var weekGrid = board.querySelector('.sch-grid');
    if (weekGrid) weekGrid.classList.toggle('is-saturday-off', !running);
    var button = board.querySelector('.sch-saturday-toggle');
    var wrap = board.querySelector('.sch-saturday-wrap');
    if (button) {
      button.classList.toggle('is-on', running);
      button.disabled = locked;
      button.setAttribute('aria-pressed', running ? 'true' : 'false');
    }
    if (wrap) wrap.classList.toggle('is-locked', locked);
  }

  function fitDayNote(input) {
    input.style.height = '28px';
    var next = input.scrollHeight;
    if (next < 28) next = 28;
    if (next > 72) next = 72;
    input.style.height = next + 'px';
  }

  function dayDate(week, dayIndex) {
    var monday = data.parseISODate(week);
    var date = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + dayIndex);
    return data.dateISO(date);
  }

  function addDayNote(target, week, day, dayIndex, field, label, row) {
    var date = dayDate(week, dayIndex);
    var saved = data.getState().dayNotes[date] || {};
    var box = document.createElement('label');
    box.className = 'sch-day-note' + (dayIndex === data.DAYS.length - 1 ? ' is-day-end' : '');
    box.dataset.day = day.id;
    box.dataset.noteRow = row;
    box.style.gridColumn = (2 + dayIndex * laneCount()) + ' / span ' + laneCount();
    box.style.gridRow = row;
    var caption = document.createElement('span');
    caption.textContent = label;
    var input = document.createElement('textarea');
    input.rows = 1;
    input.maxLength = 2000;
    input.dataset.date = date;
    input.dataset.field = field;
    input.value = saved[field] || '';
    input.setAttribute('aria-label', day.label + ' ' + label);
    input.addEventListener('input', function () {
      if (navigating) {
        input.value = saved[field] || '';
        return;
      }
      fitDayNote(input);
      data.setDayNote(date, field, input.value);
      data.persist('notes');
    });
    input.addEventListener('keydown', function (event) {
      if (event.key !== 'Enter' || event.shiftKey) return;
      event.preventDefault();
      input.blur();
    });
    box.appendChild(caption);
    box.appendChild(input);
    target.appendChild(box);
  }

  function categoryLabel(id) {
    var lists = [data.CATEGORIES, data.BLENDING_CATEGORIES, data.APPOINTMENT_CATEGORIES];
    for (var list = 0; list < lists.length; list++) {
      for (var i = 0; i < lists[list].length; i++) {
        if (lists[list][i].id === id) return lists[list][i].label;
      }
    }
    return id;
  }

  function dayLabel(id) {
    for (var i = 0; i < data.DAYS.length; i++) {
      if (data.DAYS[i].id === id) return data.DAYS[i].label;
    }
    return id;
  }

  function fillStartOptions(selected) {
    editorStart.innerHTML = '';
    for (var offset = 0; offset <= data.DAY_LENGTH - 60; offset += 60) {
      var option = document.createElement('option');
      option.value = String(offset);
      option.textContent = data.minutesToLabel(offset);
      editorStart.appendChild(option);
    }
    editorStart.value = String(selected);
  }

  function fillEndOptions(start, selected) {
    editorEnd.innerHTML = '';
    var from = spanOpen() && chosenEndDate() ? 60 : start + 60;
    for (var offset = from; offset <= data.DAY_LENGTH; offset += 60) {
      var option = document.createElement('option');
      option.value = String(offset);
      option.textContent = endOptionLabel(offset);
      editorEnd.appendChild(option);
    }
    editorEnd.value = String(selected);
  }

  function markSwatch(colour) {
    var chosen = '';
    editorSwatches.querySelectorAll('.sch-swatch').forEach(function (swatch) {
      var selected = swatch.dataset.colour === colour;
      swatch.classList.toggle('is-selected', selected);
      swatch.setAttribute('aria-pressed', selected ? 'true' : 'false');
      if (selected) chosen = colour;
    });
    if (view !== 'production') {
      editorStatus.textContent = '';
      editorStatus.hidden = true;
    } else {
      editorStatus.hidden = false;
      editorStatus.textContent = data.statusLabel(chosen || colour);
    }
  }

  function refreshDuration(block) {
    if (spanPeriodsOpen() && spanDayState.length >= 2) {
      var first = spanDayState[0].date;
      var last = spanDayState[spanDayState.length - 1].date;
      editorDuration.textContent = spanDayState.length + ' days, ' + spokenDate(first) + ' to ' + spokenDate(last);
      return;
    }
    var endDate = chosenEndDate();
    if (endDate) {
      editorDuration.textContent = spokenDate(editorStartDate()) + ' ' + data.minutesToLabel(block.startOffset) +
        ' to ' + spokenDate(endDate) + ' ' + endOptionLabel(block.endOffset);
      return;
    }
    editorDuration.textContent = durationText(block.startOffset, block.endOffset);
  }

  function closeEditor() {
    if (editingId) {
      blockElements(editingId).forEach(function (node) { node.classList.remove('is-editing'); });
    }
    editingId = null;
    editorMode = null;
    editorBlockType = '';
    editorCard.classList.remove('is-cip');
    editorCard.classList.remove('is-custom');
    if (editorAllDayWrap) editorAllDayWrap.hidden = true;
    if (editorAllDay) editorAllDay.checked = false;
    if (editorStart) editorStart.disabled = false;
    if (editorEnd) editorEnd.disabled = false;
    if (editorFreeLabel) editorFreeLabel.textContent = 'Notes (Optional)';
    editorSnapshot = null;
    editorCategory = '';
    modal.hidden = true;
    editorActions.classList.remove('is-adding');
  }

  function copyBlock(block) {
    return {
      day: block.day,
      category: block.category,
      startOffset: block.startOffset,
      endOffset: block.endOffset,
      weekCommencing: block.weekCommencing,
      customer: block.customer,
      product: block.product,
      liquidCode: block.liquidCode,
      packingFormat: block.packingFormat,
      volume: block.volume,
      legacyText: block.legacyText,
      backgroundColour: block.backgroundColour,
      laneSpan: block.laneSpan || 1,
      endDate: block.endDate || '',
      periods: (block.periods || []).map(function (period) {
        return { id: period.id, date: period.date, startTime: period.startTime, endTime: period.endTime };
      }),
      freeText: block.freeText || ''
    };
  }

  function placeBlock(block) {
    if (!isLaneBlock(block) && (block.endDate || (block.periods && block.periods.length >= 2) || blockElements(block.id).length > 1)) {
      removeBlockNodes(block.id);
      var placed = attachBlock(block);
      markBlockChrome(block.id);
      paintConflicts();
      return placed;
    }
    var node = blockElement(block.id);
    if (!node) return null;
    if (isLaneBlock(block)) {
      var span = node.parentElement;
      if (!span || !span.classList.contains('sch-cip-span')) {
        span = document.createElement('div');
        span.className = 'sch-cip-span';
        span.appendChild(node);
      }
      positionCipSpan(span, block);
    } else {
      if (node.parentElement && node.parentElement.classList.contains('sch-cip-span')) {
        node.parentElement.remove();
      }
      var lane = laneMap[laneKey(block.weekCommencing, block.day, block.category)];
      if (lane && node.parentElement !== lane) lane.appendChild(node);
    }
    paint(node, block);
    paintConflicts();
    return node;
  }

  function restoreSnapshot() {
    if (!editingId || !editorSnapshot) return;
    var restored = data.updateBlock(editingId, {
      day: editorSnapshot.day,
      category: editorSnapshot.category,
      startOffset: editorSnapshot.startOffset,
      endOffset: editorSnapshot.endOffset,
      customer: editorSnapshot.customer,
      product: editorSnapshot.product,
      liquidCode: editorSnapshot.liquidCode,
      packingFormat: editorSnapshot.packingFormat,
      volume: editorSnapshot.volume,
      legacyText: editorSnapshot.legacyText,
      backgroundColour: editorSnapshot.backgroundColour,
      weekCommencing: editorSnapshot.weekCommencing,
      laneSpan: editorSnapshot.laneSpan,
      endDate: editorSnapshot.endDate || '',
      periods: editorSnapshot.periods || [],
      freeText: editorSnapshot.freeText || ''
    });
    if (restored) {
      removeBlockNodes(restored.id);
      attachBlock(restored);
      markBlockChrome(restored.id);
      paintConflicts();
    }
  }

  function dismissEditor() {
    if (editorMode === 'add') {
      draft = null;
      closeEditor();
      return;
    }
    if (!editingId) return;
    var week = editorSnapshot && editorSnapshot.weekCommencing;
    restoreSnapshot();
    closeEditor();
    if (week) applyNightWeek(week);
  }

  function showFormError(message) {
    editorError.textContent = message || '';
    editorError.hidden = !message;
  }

  function volumeProblem(raw) {
    var text = String(raw == null ? '' : raw).trim();
    if (!text) return 'Enter the packing volume in litres.';
    if (!/^\d+(\.\d+)?$/.test(text)) return 'Enter a number of litres.';
    var value = Number(text);
    if (value < 100 || value > 1000000) return 'Volume must be between 100 and 1,000,000 litres.';
    return '';
  }

  function readVolume() {
    var problem = volumeProblem(editorVolume.value);
    return problem ? null : Number(editorVolume.value.trim());
  }

  function refreshVolumeMessage() {
    var text = String(editorVolume.value || '').trim();
    var problem = text ? volumeProblem(text) : '';
    editorVolumeError.textContent = problem;
    editorVolumeError.hidden = !problem;
    editorVolume.setAttribute('aria-invalid', problem ? 'true' : 'false');
  }

  function spokenDate(iso) {
    var date = data.parseISODate(iso);
    if (!date) return iso;
    var names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    return names[date.getDay()] + ' ' + date.getDate() + ' ' + MONTHS[date.getMonth()] + ' ' + date.getFullYear();
  }

  function currentRecurrence() {
    if (view !== 'production' || editorMode !== 'add' || !editorRecurOn.checked || !draft) return null;
    var interval = Number(editorRecurEvery.value);
    if (!Number.isInteger(interval) || interval < 1 || interval > 20) return null;
    if (!data.parseISODate(editorRecurUntil.value)) return null;
    var start = editorStartDate();
    if (!data.dayIdFor(start)) return null;
    return data.recurrenceDates(start, interval, editorRecurUntil.value);
  }

  function recurrenceProblem() {
    if (view !== 'production' || editorMode !== 'add' || !editorRecurOn.checked) return '';
    if (!draft) return 'This production run could not be repeated.';
    var interval = Number(editorRecurEvery.value);
    if (!Number.isInteger(interval) || interval < 1 || interval > 20) return 'Choose how often this production run should repeat.';
    if (!data.parseISODate(editorRecurUntil.value)) return 'Choose the last production date.';
    var dates = currentRecurrence();
    if (!dates) return 'Choose a nearer cut-off date. One series can create at most 260 bookings.';
    if (!dates.length) return 'The cut-off date is before this production run.';
    return '';
  }

  function updateRecurCount() {
    var dates = editorRecurOn.checked ? currentRecurrence() : null;
    if (!dates || !dates.length) {
      editorRecurCount.hidden = true;
      editorRecurCount.textContent = '';
      return;
    }
    editorRecurCount.hidden = false;
    editorRecurCount.textContent = 'This will create ' + dates.length + ' production booking' +
      (dates.length === 1 ? '' : 's') + ', from ' + spokenDate(dates[0]) + ' to ' + spokenDate(dates[dates.length - 1]) + '.';
  }

  function syncRecur() {
    var show = editorMode === 'add' && view === 'production' && editorBlockType !== 'cip' && editorBlockType !== 'custom';
    editorRecur.hidden = !show;
    if (!show) {
      editorRecurOn.checked = false;
      editorRecurFields.hidden = true;
      editorRecurCount.hidden = true;
    } else {
      editorRecurFields.hidden = !editorRecurOn.checked;
    }
    if (show) {
      editorConfirm.textContent = editorRecurOn.checked ? 'Create Multiple Production Blocks' : 'Create Production Block';
    }
  }

  function productionDateActive() {
    return view === 'production' && editorBlockType !== 'cip' && editorBlockType !== 'custom';
  }

  function ukSlash(iso) {
    var date = data.parseISODate(iso);
    if (!date) return '';
    var day = date.getDate();
    var month = date.getMonth() + 1;
    return (day < 10 ? '0' : '') + day + '/' + (month < 10 ? '0' : '') + month + '/' + date.getFullYear();
  }

  function paintProductionDate(iso) {
    if (!editorDateWrap) return;
    var show = productionDateActive();
    editorDateWrap.hidden = !show;
    if (!show) return;
    editorDate.value = iso || '';
    var day = iso ? data.dayIdFor(iso) : '';
    editorDateDay.textContent = day ? (dayLabel(day) + ' \u2013 ' + ukSlash(iso)) : '';
  }

  function rememberedProductionDate() {
    if (draft) return data.blockDate(draft.weekCommencing, draft.day);
    if (editingId) {
      var block = data.getBlock(editingId);
      if (block) return data.blockDate(block.weekCommencing, block.day);
    }
    return '';
  }

  function applyProductionDate(iso) {
    var parsed = data.parseISODate(iso);
    var day = parsed ? data.dayIdFor(iso) : '';
    if (!parsed || !day) {
      showFormError('Choose a Monday to Saturday production date.');
      paintProductionDate(rememberedProductionDate());
      refreshSubmit();
      return;
    }
    var week = data.mondayISO(parsed);
    if (spanPeriodsOpen()) {
      var shiftProblem = shiftSpanDays(iso);
      if (shiftProblem) {
        showFormError(shiftProblem);
        paintProductionDate(spanDayState.length ? spanDayState[0].date : rememberedProductionDate());
        refreshSubmit();
        return;
      }
      if (draft) {
        draft.day = day;
        draft.weekCommencing = week;
        draft.periods = spanPayload();
      }
      commitSpanDays();
      editorLane.textContent = weekHeading(week) + ' \u00b7 ' + dayLabel(day) + ' \u00b7 ' + categoryLabel(editorCategory);
      paintProductionDate(iso);
      return;
    }
    if (draft) {
      draft.day = day;
      draft.weekCommencing = week;
    } else if (editingId && editorMode === 'edit') {
      var previous = data.getBlock(editingId);
      var nights = previous ? data.blockWeeks(previous) : [];
      var updated = data.updateBlock(editingId, {
        day: day,
        weekCommencing: week,
        endDate: chosenEndDate()
      });
      if (updated) {
        removeBlockNodes(updated.id);
        attachBlock(updated);
        markBlockChrome(updated.id);
        data.blockWeeks(updated).forEach(function (item) {
          if (nights.indexOf(item) === -1) nights.push(item);
        });
        nights.forEach(releaseNight);
        paintConflicts();
      }
    }
    editorLane.textContent = weekHeading(week) + ' \u00b7 ' + dayLabel(day) + ' \u00b7 ' + categoryLabel(editorCategory);
    if (editorError.textContent === 'Choose a Monday to Saturday production date.') showFormError('');
    paintProductionDate(iso);
    var timing = draft || (editingId ? data.getBlock(editingId) : null);
    if (timing) refreshDuration(timing);
    refreshSubmit();
  }

  function showBookingWeek(week) {
    var info = data.productionInfo(week);
    if (!info || availableYears().indexOf(info.year) === -1) return;
    if (String(yearSelect.value) !== String(info.year)) showYear(info.year, week, true);
  }

  function editorStartDate() {
    if (productionDateActive() && editorDate && data.dayIdFor(editorDate.value)) return editorDate.value;
    if (draft) return data.blockDate(draft.weekCommencing, draft.day);
    if (!editingId) return '';
    var block = data.getBlock(editingId);
    return block ? data.blockDate(block.weekCommencing, block.day) : '';
  }

  function spanOpen() {
    return view === 'production' && editorBlockType !== 'cip' && editorSpanOn.checked;
  }

  function spanPeriodsOpen() {
    return spanOpen() && !editorSpanLegacy;
  }

  function chosenEndDate() {
    if (!spanOpen() || spanPeriodsOpen()) return '';
    var start = editorStartDate();
    var end = editorSpanEnd.value;
    var parsed = data.parseISODate(end);
    if (!start || !parsed || end <= start || parsed.getDay() === 0) return '';
    if (data.daysBetween(start, end) > 28) return '';
    return end;
  }

  function spanPayload() {
    return spanDayState.map(function (day) {
      return {
        id: day.id,
        date: day.date,
        startTime: data.offsetToClock(day.start),
        endTime: data.offsetToClock(day.end)
      };
    });
  }

  function spanPeriodProblem() {
    if (!spanPeriodsOpen()) return '';
    if (spanDayState.length < 2) return 'Choose at least two production days.';
    if (spanDayState.length > 14) return 'A production run can cover up to 14 working days.';
    var seen = {};
    var i;
    for (i = 0; i < spanDayState.length; i++) {
      var day = spanDayState[i];
      if (!data.dayIdFor(day.date)) return 'Choose a Monday to Saturday production date.';
      if (seen[day.date]) return 'Each production day needs its own date.';
      seen[day.date] = true;
      if (!(day.end > day.start)) return 'The end time must be later than the start time.';
    }
    var dates = spanDayState.map(function (day) { return day.date; }).sort();
    if (data.daysBetween(dates[0], dates[dates.length - 1]) > 42) {
      return 'Keep the production days within 42 days of the first day.';
    }
    return '';
  }

  function buildSpanDays(count, fromDate, start, end) {
    var days = [];
    var cursor = fromDate;
    var guard = 0;
    while (days.length < count && cursor && guard < 80) {
      guard += 1;
      if (data.dayIdFor(cursor)) {
        days.push({ id: data.newId(), date: cursor, start: start, end: end });
      }
      cursor = data.addDaysISO(cursor, 1);
    }
    return days;
  }

  function paintSpanDays() {
    if (!editorSpanDays) return;
    editorSpanDays.textContent = '';
    spanDayState.forEach(function (day, index) {
      var section = document.createElement('section');
      section.className = 'sch-span-day';
      var title = document.createElement('h3');
      title.textContent = 'Day ' + (index + 1);
      section.appendChild(title);
      var dateLabel = document.createElement('label');
      dateLabel.textContent = 'Date';
      var dateInput = document.createElement('input');
      dateInput.type = 'date';
      dateInput.value = day.date;
      dateInput.addEventListener('change', function () {
        if (filling) return;
        if (index === 0) applyProductionDate(dateInput.value);
        else setSpanDate(index, dateInput.value);
      });
      dateLabel.appendChild(dateInput);
      section.appendChild(dateLabel);
      section.appendChild(spanTimeControl('Start', day, index, 'start'));
      section.appendChild(spanTimeControl('End', day, index, 'end'));
      editorSpanDays.appendChild(section);
    });
  }

  function spanTimeControl(label, day, index, edge) {
    var field = document.createElement('label');
    field.appendChild(document.createTextNode(label));
    var select = document.createElement('select');
    var selected = edge === 'start' ? day.start : day.end;
    var from = edge === 'start' ? 0 : day.start + 60;
    var to = edge === 'start' ? data.DAY_LENGTH - 60 : data.DAY_LENGTH;
    for (var offset = from; offset <= to; offset += 60) {
      var option = document.createElement('option');
      option.value = String(offset);
      option.textContent = edge === 'end' ? endOptionLabel(offset) : data.minutesToLabel(offset);
      select.appendChild(option);
    }
    select.value = String(selected);
    select.addEventListener('change', function () {
      if (filling) return;
      day[edge] = Number(select.value);
      if (edge === 'start' && day.end <= day.start) day.end = Math.min(day.start + 60, data.DAY_LENGTH);
      paintSpanDays();
      commitSpanDays();
    });
    field.appendChild(select);
    return field;
  }

  function setSpanDate(index, iso) {
    var previous = spanDayState[index].date;
    if (!data.dayIdFor(iso) || spanDayState.some(function (day, i) { return i !== index && day.date === iso; })) {
      showFormError(data.dayIdFor(iso) ? 'Each production day needs its own date.' : 'Choose a Monday to Saturday production date.');
      paintSpanDays();
      return;
    }
    var dates = spanDayState.map(function (day, i) { return i === index ? iso : day.date; }).sort();
    if (data.daysBetween(dates[0], dates[dates.length - 1]) > 42) {
      showFormError('Keep the production days within 42 days of the first day.');
      paintSpanDays();
      return;
    }
    spanDayState[index].date = iso;
    if (editorError.textContent === 'Each production day needs its own date.' ||
        editorError.textContent === 'Choose a Monday to Saturday production date.' ||
        editorError.textContent === 'Keep the production days within 42 days of the first day.') showFormError('');
    paintSpanDays();
    commitSpanDays();
    if (spanDayState[index].date === previous) return;
  }

  function loadSpanEditor(block) {
    editorSpanLegacy = false;
    spanDayState = [];
    editorSpanEnd.value = block && block.endDate ? block.endDate : '';
    editorSpanOn.checked = false;
    if (block && block.periods && block.periods.length >= 2) {
      editorSpanOn.checked = true;
      spanDayState = block.periods.map(function (period) {
        return {
          id: period.id,
          date: period.date,
          start: data.clockToOffset(period.startTime, false),
          end: data.clockToOffset(period.endTime, true)
        };
      });
    } else if (block && block.endDate) {
      var segments = data.blockSegments(block);
      if (segments.length >= 2 && segments.length <= 14) {
        editorSpanOn.checked = true;
        spanDayState = segments.map(function (segment) {
          return {
            id: data.newId(),
            date: data.blockDate(segment.weekCommencing, segment.day),
            start: segment.startOffset,
            end: segment.endOffset
          };
        });
      } else {
        editorSpanLegacy = true;
        editorSpanOn.checked = true;
      }
    }
    if (editorSpanCount) editorSpanCount.value = String(Math.max(2, spanDayState.length || 2));
  }

  function resizeSpanDays(count) {
    var start = spanDayState.length ? spanDayState[0].start : Number(editorStart.value);
    var end = spanDayState.length ? spanDayState[0].end : Number(editorEnd.value);
    if (!spanDayState.length) spanDayState = buildSpanDays(count, editorStartDate(), start, end);
    else if (count > spanDayState.length) {
      var more = buildSpanDays(count - spanDayState.length, data.addDaysISO(spanDayState[spanDayState.length - 1].date, 1), start, end);
      spanDayState = spanDayState.concat(more);
    } else spanDayState = spanDayState.slice(0, count);
    if (editorSpanCount) editorSpanCount.value = String(spanDayState.length);
    paintSpanDays();
    commitSpanDays();
  }

  function shiftSpanDays(iso) {
    if (!spanPeriodsOpen() || !spanDayState.length || spanDayState[0].date === iso) return '';
    var shift = data.daysBetween(spanDayState[0].date, iso);
    if (shift == null) return 'Choose a Monday to Saturday production date.';
    var next = spanDayState.map(function (day) {
      return {
        id: day.id,
        date: data.addDaysISO(day.date, shift),
        start: day.start,
        end: day.end
      };
    });
    var seen = {};
    for (var i = 0; i < next.length; i++) {
      if (!data.dayIdFor(next[i].date) || seen[next[i].date]) return 'Choose a Monday to Saturday production date.';
      seen[next[i].date] = true;
    }
    var dates = next.map(function (day) { return day.date; }).sort();
    if (data.daysBetween(dates[0], dates[dates.length - 1]) > 42) return 'Keep the production days within 42 days of the first day.';
    spanDayState = next;
    paintSpanDays();
    return '';
  }

  function commitSpanDays() {
    if (filling || !spanPeriodsOpen()) return;
    var problem = spanPeriodProblem();
    if (problem) {
      showFormError(problem);
      refreshSubmit();
      return;
    }
    var payload = spanPayload();
    if (draft) draft.periods = payload;
    if (editingId && editorMode === 'edit') {
      var previous = data.getBlock(editingId);
      var nights = previous ? data.blockWeeks(previous) : [];
      var updated = data.updateBlock(editingId, { periods: payload });
      if (updated) {
        removeBlockNodes(updated.id);
        attachBlock(updated);
        markBlockChrome(updated.id);
        data.blockWeeks(updated).forEach(function (week) {
          if (nights.indexOf(week) === -1) nights.push(week);
        });
        nights.forEach(releaseNight);
        paintConflicts();
      }
    }
    var timing = draft || (editingId ? data.getBlock(editingId) : null);
    if (timing) refreshDuration(timing);
    refreshSubmit();
  }

  function spanProblem() {
    if (spanPeriodsOpen()) return spanPeriodProblem();
    if (!spanOpen()) return '';
    var start = editorStartDate();
    var end = editorSpanEnd.value;
    if (!end) return 'Choose the last day of this production run.';
    if (!start || end < start) return 'The end date cannot be earlier than the start date.';
    if (end === start) return '';
    var parsed = data.parseISODate(end);
    if (!parsed || parsed.getDay() === 0) return 'Choose a Monday to Saturday end date.';
    if (data.daysBetween(start, end) > 28) return 'A production run can cover up to 28 days.';
    return '';
  }

  function syncSpan() {
    var show = view === 'production' && editorBlockType !== 'cip' && editorBlockType !== 'custom' && (editorMode === 'add' || editorMode === 'edit');
    editorSpan.hidden = !show;
    if (!show) {
      editorSpanOn.checked = false;
      editorSpanFields.hidden = true;
      if (editorTimes) editorTimes.hidden = false;
      return;
    }
    editorSpanFields.hidden = !editorSpanOn.checked;
    if (editorSpanCountWrap) editorSpanCountWrap.hidden = !editorSpanOn.checked || editorSpanLegacy;
    if (editorSpanDays) editorSpanDays.hidden = !editorSpanOn.checked || editorSpanLegacy;
    if (editorSpanEndWrap) editorSpanEndWrap.hidden = !editorSpanOn.checked || !editorSpanLegacy;
    if (editorTimes) editorTimes.hidden = spanPeriodsOpen();
  }

  function refreshEndChoices(start, end) {
    filling = true;
    fillEndOptions(start, end);
    filling = false;
  }

  function formReady() {
    if (editorBlockType === 'cip') return true;
    if (editorBlockType === 'custom') return String(editorFree.value || '').trim().length > 0;
    if (view === 'appointments') return String(editorDetails.value || '').trim().length > 0;
    if (productionDateActive() && !data.dayIdFor(editorDate.value)) return false;
    if (spanProblem() || recurrenceProblem()) return false;
    return products.ready() &&
      !!canonicalCustomer(editorCustomer.value) &&
      currentMatch &&
      !currentMatch.ambiguous &&
      editorProduct.value &&
      (view === 'blending' || editorFormat.value) &&
      readVolume() != null;
  }

  function refreshSubmit() {
    var extra = spanProblem() || recurrenceProblem();
    if (extra) showFormError(extra);
    else if (editorError.textContent === lastRecurError) showFormError('');
    lastRecurError = extra;
    updateRecurCount();
    editorConfirm.disabled = !formReady();
  }

  function fillSelect(select, values, placeholder, current) {
    var chosen = current || '';
    select.innerHTML = '';
    var blank = document.createElement('option');
    blank.value = '';
    blank.textContent = placeholder;
    select.appendChild(blank);
    var seen = false;
    values.forEach(function (value) {
      var option = document.createElement('option');
      option.value = value;
      option.textContent = value;
      if (value === 'PLACEHOLDER') option.className = 'sch-placeholder-option';
      if (value === chosen) seen = true;
      select.appendChild(option);
    });
    if (chosen && !seen) {
      var extra = document.createElement('option');
      extra.value = chosen;
      extra.textContent = chosen;
      if (chosen === 'PLACEHOLDER') extra.className = 'sch-placeholder-option';
      select.appendChild(extra);
    }
    select.value = chosen;
    if (select === editorProduct) select.classList.toggle('is-placeholder', chosen === 'PLACEHOLDER');
    select.disabled = !products.ready();
  }

  function applyLiquid() {
    currentMatch = null;
    editorLiquid.value = '';
    var customerName = canonicalCustomer(editorCustomer.value);
    if (!products.ready() || !customerName || !editorProduct.value) {
      if (products.ready()) showFormError('');
      return;
    }
    if (view === 'production' && editorProduct.value === 'PLACEHOLDER') {
      currentMatch = { customer: customerName, product: 'PLACEHOLDER', liquidCode: '' };
      editorLiquid.value = '';
      showFormError('');
      return;
    }
    var result = products.lookup(customerName, editorProduct.value);
    if (!result) {
      showFormError('The selected customer and product could not be found among active products in PRODUCT DATABASE.');
      return;
    }
    if (result.ambiguous) {
      showFormError('This customer and product have more than one liquid code (' + result.codes.join(', ') + '). Check PRODUCT DATABASE before continuing.');
      return;
    }
    currentMatch = result;
    editorLiquid.value = result.liquidCode;
    showFormError('');
  }

  function customerQuery(value) {
    return String(value || '').trim().toLowerCase();
  }

  function canonicalCustomer(value) {
    var query = customerQuery(value);
    if (!query || !products.ready()) return '';
    var list = products.customers();
    for (var i = 0; i < list.length; i++) {
      if (list[i].trim().toLowerCase() === query) return list[i];
    }
    return '';
  }

  function matchingCustomers(value) {
    var query = customerQuery(value);
    var list = products.customers();
    if (!query) return list;
    return list.filter(function (name) {
      return name.trim().toLowerCase().indexOf(query) !== -1;
    });
  }

  function isCustomerOpen() {
    return editorCustomerList && !editorCustomerList.hidden;
  }

  function closeCustomerList() {
    editorCustomerList.hidden = true;
    editorCustomerList.innerHTML = '';
    editorCustomer.setAttribute('aria-expanded', 'false');
    editorCustomer.removeAttribute('aria-activedescendant');
    customerIndex = -1;
    customerMatches = [];
  }

  function markCustomerOption(scroll) {
    var options = editorCustomerList.querySelectorAll('.sch-customer-option');
    options.forEach(function (option, index) {
      var selected = index === customerIndex;
      option.classList.toggle('is-active', selected);
      option.setAttribute('aria-selected', selected ? 'true' : 'false');
      if (selected) {
        editorCustomer.setAttribute('aria-activedescendant', option.id);
        if (scroll && option.scrollIntoView) option.scrollIntoView({ block: 'nearest' });
      }
    });
  }

  function openCustomerList() {
    if (!products.ready() || editorCustomer.disabled) return;
    customerMatches = matchingCustomers(editorCustomer.value);
    editorCustomerList.innerHTML = '';
    if (!customerMatches.length) {
      var empty = document.createElement('p');
      empty.className = 'sch-customer-empty';
      empty.textContent = customerQuery(editorCustomer.value)
        ? 'No matching customers found'
        : 'No customers available';
      editorCustomerList.appendChild(empty);
      customerIndex = -1;
      editorCustomer.removeAttribute('aria-activedescendant');
    } else {
      customerMatches.forEach(function (name, index) {
        var option = document.createElement('button');
        option.type = 'button';
        option.className = 'sch-customer-option';
        option.id = 'editorCustomerOption' + index;
        option.setAttribute('role', 'option');
        option.tabIndex = -1;
        option.dataset.index = String(index);
        option.textContent = name;
        option.addEventListener('mouseenter', function () {
          customerIndex = index;
          markCustomerOption(false);
        });
        editorCustomerList.appendChild(option);
      });
      customerIndex = 0;
      markCustomerOption(false);
    }
    editorCustomerList.hidden = false;
    editorCustomer.setAttribute('aria-expanded', 'true');
  }

  function moveCustomer(delta) {
    if (!customerMatches.length) return;
    if (customerIndex < 0) customerIndex = delta > 0 ? 0 : customerMatches.length - 1;
    else customerIndex = Math.max(0, Math.min(customerMatches.length - 1, customerIndex + delta));
    markCustomerOption(true);
  }

  function syncCustomerFromInput() {
    if (filling) return;
    var next = canonicalCustomer(editorCustomer.value);
    if (next === activeCustomer) {
      refreshSubmit();
      return;
    }
    activeCustomer = next;
    filling = true;
    fillSelect(
      editorProduct,
      productChoices(next),
      next ? 'Select a product' : 'Select a customer first',
      ''
    );
    editorProduct.disabled = !products.ready() || !next;
    filling = false;
    applyLiquid();
    refreshSubmit();
  }

  function chooseCustomer(name) {
    if (!name) return;
    customerQuiet = true;
    editorCustomer.value = name;
    closeCustomerList();
    syncCustomerFromInput();
    editorCustomer.focus();
    customerQuiet = false;
  }

  function focusCustomerField() {
    customerQuiet = true;
    editorCustomer.focus();
    customerQuiet = false;
  }

  function productChoices(customerName) {
    if (!customerName) return [];
    var list = products.productsFor(customerName);
    if (view === 'production' && list.indexOf('PLACEHOLDER') === -1) list.push('PLACEHOLDER');
    return list;
  }

  function fillForm(customer, product, format) {
    var raw = String(customer || '');
    var canonical = canonicalCustomer(raw);
    activeCustomer = canonical;
    editorCustomer.value = canonical || raw;
    editorCustomer.disabled = !products.ready();
    closeCustomerList();
    fillSelect(
      editorProduct,
      productChoices(canonical),
      canonical ? 'Select a product' : 'Select a customer first',
      product
    );
    editorProduct.disabled = !products.ready() || !canonical;
    fillSelect(editorFormat, products.formatsFor(editorCategory), 'Select a packing format', format);
    applyLiquid();
  }

  function selectedColour() {
    var swatch = editorSwatches.querySelector('.sch-swatch.is-selected');
    return swatch ? swatch.dataset.colour : data.DEFAULT_COLOUR;
  }

  function selectedMatch(customerName) {
    if (view === 'production' && editorProduct.value === 'PLACEHOLDER') {
      return { customer: customerName, product: 'PLACEHOLDER', liquidCode: '' };
    }
    return customerName ? products.lookup(customerName, editorProduct.value) : null;
  }

  function productPatch(match, volume) {
    if (view === 'appointments') {
      return {
        customer: '',
        product: '',
        liquidCode: '',
        packingFormat: '',
        freeText: editorDetails.value,
        volume: null,
        legacyText: '',
        backgroundColour: selectedColour(),
        startOffset: Number(editorStart.value),
        endOffset: Number(editorEnd.value)
      };
    }
    var patch = {
      customer: match.customer,
      product: match.product,
      liquidCode: match.liquidCode,
      packingFormat: view === 'blending' ? '' : editorFormat.value,
      freeText: view === 'blending' ? editorFree.value : '',
      volume: volume,
      legacyText: '',
      backgroundColour: selectedColour(),
      startOffset: Number(editorStart.value),
      endOffset: Number(editorEnd.value)
    };
    if (view === 'production') {
      if (spanPeriodsOpen()) {
        patch.periods = spanPayload();
        patch.endDate = '';
        if (spanDayState.length) {
          patch.day = data.dayIdFor(spanDayState[0].date);
          patch.weekCommencing = data.mondayISO(data.parseISODate(spanDayState[0].date));
          patch.startOffset = spanDayState[0].start;
          patch.endOffset = spanDayState[0].end;
        }
      } else {
        patch.endDate = chosenEndDate();
        patch.periods = [];
        if (productionDateActive() && data.dayIdFor(editorDate.value)) {
          patch.day = data.dayIdFor(editorDate.value);
          patch.weekCommencing = data.mondayISO(data.parseISODate(editorDate.value));
        }
      }
    }
    return patch;
  }

  function reportSeries(created) {
    var pending = data.persist('block');
    var done = function () {
      var saved = 0;
      var missed = null;
      created.forEach(function (block) {
        var live = data.getBlock(block.id);
        if (live && Number(live.version) > 0) saved += 1;
        else if (!missed) missed = block;
      });
      var when = missed ? spokenDate(data.blockDate(missed.weekCommencing, missed.day)) : 'The remaining bookings';
      var detail = saved
        ? ('Saved ' + saved + ' of ' + created.length + ' recurring bookings. ' + when + ' onwards are still on this computer.')
        : ('None of the ' + created.length + ' recurring bookings could be saved. They are still on this computer.');
      if (saved < created.length) data.noteUnsaved(detail);
      return { saved: saved, total: created.length, detail: detail };
    };
    if (pending && pending.then) return pending.then(done, done);
    return Promise.resolve(done());
  }

  function createRecurring(plan) {
    var dates = plan.dates;
    if (!dates || !dates.length) return null;
    var template = {
      day: plan.day,
      category: plan.category,
      startOffset: plan.startOffset,
      endOffset: plan.endOffset,
      backgroundColour: plan.colour,
      customer: plan.match.customer,
      product: plan.match.product,
      liquidCode: plan.match.liquidCode,
      packingFormat: plan.packingFormat,
      freeText: '',
      volume: plan.volume,
      schedule: 'production'
    };
    var spanDays = plan.endDate && plan.startDate && !(plan.periods && plan.periods.length >= 2)
      ? data.daysBetween(plan.startDate, plan.endDate) : 0;
    var made = [];
    for (var i = 0; i < dates.length; i++) {
      var when = data.parseISODate(dates[i]);
      var shifted = plan.periods && plan.periods.length >= 2
        ? data.shiftPeriods(plan.periods, data.daysBetween(plan.startDate, dates[i]))
        : [];
      if (plan.periods && plan.periods.length >= 2 && shifted.length < 2) {
        made.forEach(function (block) {
          data.removeBlock(block.id);
          removeBlockNodes(block.id);
        });
        showFormError('The recurring bookings could not be created.');
        return null;
      }
      var created = data.addBlock(Object.assign({}, template, {
        weekCommencing: data.mondayISO(when),
        endDate: shifted.length >= 2 ? '' : (spanDays > 0 ? data.addDaysISO(dates[i], spanDays) : ''),
        periods: shifted
      }));
      if (!created) {
        made.forEach(function (block) {
          data.removeBlock(block.id);
          removeBlockNodes(block.id);
        });
        showFormError('The recurring bookings could not be created.');
        return null;
      }
      made.push(created);
      attachBlock(created);
    }
    var weeks = {};
    made.forEach(function (block) {
      data.blockWeeks(block).forEach(function (week) { weeks[week] = true; });
    });
    Object.keys(weeks).forEach(function (week) {
      releaseNight(week);
      paintSaturday(boardFor(week));
    });
    paintConflicts();
    var series = made.slice();
    var firstWeek = plan.weekCommencing;
    draft = null;
    closeEditor();
    showBookingWeek(firstWeek);
    return reportSeries(series);
  }

  function recurRow(label, value) {
    var row = document.createElement('div');
    row.className = 'sch-recur-row';
    var key = document.createElement('span');
    key.className = 'sch-recur-key';
    key.textContent = label;
    var val = document.createElement('span');
    val.className = 'sch-recur-val';
    val.textContent = value || '\u2014';
    row.appendChild(key);
    row.appendChild(val);
    return row;
  }

  function fillRecurSummary(plan) {
    var dates = plan.dates;
    var total = dates.length;
    var noun = total === 1 ? 'production block' : 'production blocks';
    recurConfirmBody.textContent = '';
    var production = document.createElement('section');
    production.className = 'sch-recur-section';
    var productionTitle = document.createElement('h3');
    productionTitle.textContent = 'Production details';
    production.appendChild(productionTitle);
    production.appendChild(recurRow('Customer', plan.match.customer));
    production.appendChild(recurRow('Product', plan.match.product));
    production.appendChild(recurRow('Liquid Code', plan.match.liquidCode));
    production.appendChild(recurRow('Packing Format', plan.packingFormat));
    production.appendChild(recurRow('Production date', spokenDate(plan.startDate)));
    production.appendChild(recurRow('Volume', data.formatVolume(plan.volume)));
    production.appendChild(recurRow('Production lane', categoryLabel(plan.category)));
    production.appendChild(recurRow('Production day', dayLabel(plan.day)));
    production.appendChild(recurRow('Start time', data.minutesToLabel(plan.startOffset)));
    production.appendChild(recurRow('End time', endOptionLabel(plan.endOffset)));
    if (plan.periods && plan.periods.length >= 2) {
      plan.periods.forEach(function (period, index) {
        production.appendChild(recurRow(
          'Day ' + (index + 1),
          spokenDate(period.date) + ', ' + period.startTime + ' to ' + period.endTime
        ));
      });
    } else if (plan.endDate) {
      production.appendChild(recurRow('Production end date', spokenDate(plan.endDate)));
      var covered = data.daysBetween(plan.startDate, plan.endDate);
      production.appendChild(recurRow('Days covered', (covered + 1) + ' days, through ' + spokenDate(plan.endDate)));
    }
    var colour = document.createElement('div');
    colour.className = 'sch-recur-row';
    var colourKey = document.createElement('span');
    colourKey.className = 'sch-recur-key';
    colourKey.textContent = 'Selected colour';
    var colourVal = document.createElement('span');
    colourVal.className = 'sch-recur-val';
    var swatch = document.createElement('span');
    swatch.className = 'sch-recur-swatch';
    swatch.style.background = plan.colour;
    colourVal.appendChild(swatch);
    colour.appendChild(colourKey);
    colour.appendChild(colourVal);
    production.appendChild(colour);
    var recurrence = document.createElement('section');
    recurrence.className = 'sch-recur-section';
    var recurrenceTitle = document.createElement('h3');
    recurrenceTitle.textContent = 'Recurrence details';
    recurrence.appendChild(recurrenceTitle);
    recurrence.appendChild(recurRow('First production date', spokenDate(dates[0])));
    recurrence.appendChild(recurRow('Repeat frequency', 'Every ' + plan.interval + (plan.interval === 1 ? ' week' : ' weeks')));
    recurrence.appendChild(recurRow('Final production date', spokenDate(plan.until)));
    var totalLine = document.createElement('p');
    totalLine.className = 'sch-recur-total';
    totalLine.textContent = total + ' ' + noun + ' will be created';
    recurrence.appendChild(totalLine);
    recurConfirmBody.appendChild(production);
    recurConfirmBody.appendChild(recurrence);
  }

  function openRecurConfirm(match, volume) {
    if (recurPhase === 'working') return;
    var dates = currentRecurrence();
    if (!dates || !dates.length || !draft) {
      refreshSubmit();
      return;
    }
    recurPlan = {
      dates: dates.slice(),
      match: { customer: match.customer, product: match.product, liquidCode: match.liquidCode },
      volume: volume,
      day: data.dayIdFor(editorStartDate()) || draft.day,
      weekCommencing: data.mondayISO(data.parseISODate(editorStartDate())) || draft.weekCommencing,
      category: draft.category,
      startOffset: Number(editorStart.value),
      endOffset: Number(editorEnd.value),
      colour: selectedColour(),
      packingFormat: editorFormat.value,
      interval: Number(editorRecurEvery.value),
      until: editorRecurUntil.value,
      startDate: editorStartDate(),
      endDate: spanPeriodsOpen() ? '' : chosenEndDate(),
      periods: spanPeriodsOpen() ? spanPayload() : []
    };
    recurPhase = 'review';
    recurConfirmTitle.textContent = 'Review recurring production bookings';
    recurConfirmIntro.hidden = false;
    recurConfirmBody.hidden = false;
    fillRecurSummary(recurPlan);
    recurConfirmResult.hidden = true;
    recurConfirmResult.textContent = '';
    recurConfirmBack.disabled = false;
    recurConfirmBack.textContent = 'Go Back';
    recurConfirmYes.hidden = false;
    recurConfirmYes.disabled = false;
    recurConfirmYes.textContent = 'Confirm & Create Blocks';
    recurConfirm.hidden = false;
    recurConfirmBack.focus();
  }

  function closeRecurReview() {
    if (recurPhase === 'working') return;
    recurConfirm.hidden = true;
    recurPlan = null;
    recurPhase = '';
    if (!modal.hidden) editorConfirm.focus();
  }

  function showRecurOutcome(report) {
    recurPhase = 'done';
    if (report && report.saved >= report.total && report.total > 0) {
      closeRecurReview();
      return;
    }
    recurConfirmIntro.hidden = true;
    recurConfirmBody.hidden = true;
    recurConfirmYes.hidden = true;
    recurConfirmBack.disabled = false;
    recurConfirmBack.textContent = 'Close';
    recurConfirmResult.hidden = false;
    recurConfirmResult.className = 'sch-recur-result is-problem';
    recurConfirmResult.textContent = report && report.detail
      ? report.detail
      : 'The recurring bookings could not be created.';
    recurConfirmBack.focus();
  }

  function confirmRecurSeries() {
    if (recurPhase !== 'review' || !recurPlan) return;
    var plan = recurPlan;
    recurPhase = 'working';
    recurConfirmResult.hidden = true;
    recurConfirmYes.disabled = true;
    recurConfirmBack.disabled = true;
    recurConfirmYes.textContent = 'Creating\u2026';
    var pending = createRecurring(plan);
    if (!pending) {
      recurPhase = 'review';
      recurConfirmYes.disabled = false;
      recurConfirmBack.disabled = false;
      recurConfirmYes.textContent = 'Confirm & Create Blocks';
      recurConfirmResult.hidden = false;
      recurConfirmResult.className = 'sch-recur-result is-problem';
      recurConfirmResult.textContent = 'The recurring bookings could not be created. Nothing from this attempt was kept.';
      return;
    }
    recurPlan = null;
    pending.then(showRecurOutcome, function () {
      showRecurOutcome(null);
    });
  }

  function confirmEditor() {
    if (!formReady()) {
      refreshVolumeMessage();
      refreshSubmit();
      return;
    }
    if ((editorBlockType === 'cip' || editorBlockType === 'custom') && editorMode === 'edit') {
      var lanePatch = {
        startOffset: Number(editorStart.value),
        endOffset: Number(editorEnd.value)
      };
      if (editorBlockType === 'custom') lanePatch.freeText = String(editorFree.value || '').trim();
      var cipUpdated = data.updateBlock(editingId, lanePatch);
      if (cipUpdated) placeBlock(cipUpdated);
      data.persist('block');
      if (cipUpdated) releaseNight(cipUpdated.weekCommencing);
      closeEditor();
      return;
    }
    var volume = view === 'appointments' ? null : readVolume();
    var customerName = view === 'appointments' ? '' : canonicalCustomer(editorCustomer.value);
    var match = view === 'appointments' ? { customer: '', product: '', liquidCode: '' } : selectedMatch(customerName);
    if (view !== 'appointments' && (!match || match.ambiguous)) {
      if (editorMode === 'edit') restoreSnapshot();
      applyLiquid();
      refreshSubmit();
      return;
    }
    showFormError('');
    if (editorMode === 'add') {
      if (!draft) return;
      if (view === 'production' && editorRecurOn.checked) {
        openRecurConfirm(match, volume);
        return;
      }
      var bookedDay = draft.day;
      var bookedWeek = draft.weekCommencing;
      if (view === 'production' && data.dayIdFor(editorStartDate())) {
        bookedDay = data.dayIdFor(editorStartDate());
        bookedWeek = data.mondayISO(data.parseISODate(editorStartDate()));
      }
      var created = data.addBlock({
        day: bookedDay,
        category: draft.category,
        startOffset: Number(editorStart.value),
        endOffset: Number(editorEnd.value),
        backgroundColour: selectedColour(),
        customer: view === 'appointments' ? '' : match.customer,
        product: view === 'appointments' ? '' : match.product,
        liquidCode: view === 'appointments' ? '' : match.liquidCode,
        packingFormat: view === 'production' ? editorFormat.value : '',
        freeText: view === 'appointments' ? editorDetails.value : (view === 'blending' ? editorFree.value : ''),
        volume: view === 'appointments' ? null : volume,
        schedule: view,
        weekCommencing: bookedWeek,
        endDate: view === 'production' && !spanPeriodsOpen() ? chosenEndDate() : '',
        periods: view === 'production' && spanPeriodsOpen() ? spanPayload() : []
      });
      if (!created) {
        showFormError(view === 'appointments' ? 'The appointment could not be created.' : (view === 'blending' ? 'The blending booking could not be created.' : 'The production block could not be created.'));
        return;
      }
      attachBlock(created);
      data.persist('block');
      data.blockWeeks(created).forEach(releaseNight);
      data.blockWeeks(created).forEach(function (week) { paintSaturday(boardFor(week)); });
      var createdWeek = created.weekCommencing;
      draft = null;
      closeEditor();
      if (view === 'production') showBookingWeek(createdWeek);
      return;
    }
    if (!editingId) return;
    var before = data.getBlock(editingId);
    var nights = before ? data.blockWeeks(before) : [];
    var updated = data.updateBlock(editingId, productPatch(match, volume));
    if (updated) {
      placeBlock(updated);
      data.blockWeeks(updated).forEach(function (week) {
        if (nights.indexOf(week) === -1) nights.push(week);
      });
    }
    data.persist('block');
    nights.forEach(releaseNight);
    var savedWeek = updated ? updated.weekCommencing : '';
    closeEditor();
    if (view === 'production') showBookingWeek(savedWeek);
  }

  function setEditorMode(mode) {
    editorMode = mode;
    var adding = mode === 'add';
    var blending = view === 'blending';
    var appointments = view === 'appointments';
    editorCard.classList.toggle('is-blending', blending);
    editorCard.classList.toggle('is-appointments', appointments);
    editorSwatches.querySelectorAll('.sch-swatch').forEach(function (swatch) {
      var label = view === 'production' ? data.statusLabel(swatch.dataset.colour) : 'Colour';
      swatch.title = label;
      swatch.setAttribute('aria-label', label);
    });
    editorActions.classList.toggle('is-adding', adding);
    editorDelete.tabIndex = adding ? -1 : 0;
    editorDismiss.textContent = adding ? 'Cancel' : 'Back';
    editorConfirm.textContent = adding ? (appointments ? 'Create Appointment' : (blending ? 'Create Blending Booking' : 'Create Production Block')) : 'Save changes';
    syncRecur();
    editorTitle.textContent = appointments
      ? (adding ? 'Create appointment' : 'Edit appointment')
      : (blending
        ? (adding ? 'Create blending booking' : 'Edit blending booking')
        : (adding ? 'Create production block' : 'Edit production block'));
    syncSpan();
  }

  function openEditor(id, mode) {
    var block = data.getBlock(id);
    if (!block) return;
    if (editingId && editingId !== id) {
      var previous = blockElement(editingId);
      if (previous) previous.classList.remove('is-editing');
    }
    editingId = id;
    editorBlockType = block.blockType === 'cip' ? 'cip' : (block.blockType === 'custom' ? 'custom' : '');
    editorCard.classList.toggle('is-cip', editorBlockType === 'cip');
    editorCard.classList.toggle('is-custom', editorBlockType === 'custom');
    editorCategory = block.category;
    draft = null;
    editorSnapshot = copyBlock(block);
    loadSpanEditor(block);
    setEditorMode(mode);
    if (editorBlockType === 'cip') {
      editorTitle.textContent = 'CIP';
      editorConfirm.textContent = 'Save changes';
    }
    if (editorBlockType === 'custom') {
      editorTitle.textContent = 'Custom';
      editorConfirm.textContent = 'Save changes';
      if (editorFreeLabel) editorFreeLabel.textContent = 'Please enter custom text';
      if (editorAllDayWrap) editorAllDayWrap.hidden = false;
    }
    markBlockChrome(id);
    filling = true;
    paintSpanDays();
    editorLane.textContent = weekHeading(block.weekCommencing) + ' · ' + dayLabel(block.day) + ' · ' + categoryLabel(block.category);
    fillForm(block.customer, block.product, block.packingFormat);
    editorFree.value = editorBlockType === 'custom' || view === 'blending' ? (block.freeText || '') : '';
    if (editorBlockType === 'custom' && editorAllDay) {
      var wholeDay = block.startOffset === 0 && block.endOffset === data.NIGHT_AFTER;
      editorAllDay.checked = wholeDay;
      editorStart.disabled = wholeDay;
      editorEnd.disabled = wholeDay;
      if (!wholeDay) {
        customRecall.start = block.startOffset;
        customRecall.end = block.endOffset;
      }
    }
    editorDetails.value = view === 'appointments' ? (block.freeText || '') : '';
    paintProductionDate(data.blockDate(block.weekCommencing, block.day));
    editorVolume.value = block.volume == null ? '' : String(block.volume);
    fillStartOptions(block.startOffset);
    fillEndOptions(block.startOffset, block.endOffset);
    refreshDuration(block);
    markSwatch(block.backgroundColour);
    filling = false;
    refreshVolumeMessage();
    refreshSubmit();
    modal.hidden = false;
    if (editorBlockType === 'custom') editorFree.focus();
    else if (editorBlockType === 'cip') editorDismiss.focus();
    else if (view === 'appointments') editorDetails.focus();
    else if (products.ready()) focusCustomerField();
  }

  function openCreate(day, category, hour, week) {
    if (editorMode === 'edit') dismissEditor();
    else if (editorMode === 'add') closeEditor();
    editorBlockType = '';
    editorCard.classList.remove('is-cip');
    editorCard.classList.remove('is-custom');
    editorCategory = category;
    draft = {
      day: day,
      category: category,
      startOffset: hour * 60,
      endOffset: hour * 60 + 60,
      backgroundColour: data.DEFAULT_COLOUR,
      weekCommencing: week || data.getState().weekCommencing
    };
    editingId = null;
    editorSnapshot = null;
    editorRecurOn.checked = false;
    editorRecurEvery.value = '';
    editorRecurUntil.value = '';
    editorSpanLegacy = false;
    spanDayState = [];
    editorSpanOn.checked = false;
    editorSpanEnd.value = '';
    setEditorMode('add');
    filling = true;
    paintSpanDays();
    editorLane.textContent = weekHeading(draft.weekCommencing) + ' · ' + dayLabel(day) + ' · ' + categoryLabel(category);
    editorFree.value = '';
    editorDetails.value = '';
    fillForm('', '', '');
    editorVolume.value = '';
    fillStartOptions(draft.startOffset);
    fillEndOptions(draft.startOffset, draft.endOffset);
    paintProductionDate(data.blockDate(draft.weekCommencing, draft.day));
    refreshDuration(draft);
    markSwatch(draft.backgroundColour);
    filling = false;
    showFormError(view === 'appointments' || products.ready() ? '' : (products.status().message || 'Product lists are still loading.'));
    refreshVolumeMessage();
    refreshSubmit();
    modal.hidden = false;
    if (view === 'appointments') editorDetails.focus();
    else if (products.ready()) focusCustomerField();
  }

  function applyTimes(start, end) {
    if (!editingId) return;
    var patch = { startOffset: start, endOffset: end };
    if (view === 'production' && editorBlockType !== 'cip' && editorBlockType !== 'custom') patch.endDate = chosenEndDate();
    var previous = data.getBlock(editingId);
    var nights = previous ? data.blockWeeks(previous) : [];
    var updated = data.updateBlock(editingId, patch);
    if (!updated) return;
    placeBlock(updated);
    data.blockWeeks(updated).forEach(function (week) {
      if (nights.indexOf(week) === -1) nights.push(week);
    });
    nights.forEach(previewNight);
    filling = true;
    fillEndOptions(updated.startOffset, updated.endOffset);
    editorStart.value = String(updated.startOffset);
    if (updated.endDate) editorEnd.value = String(updated.endOffset);
    filling = false;
    refreshDuration(updated);
  }

  function createBlock(day, category, hour, week) {
    openCreate(day, category, hour, week);
  }

  function finishDrag(commit) {
    if (!drag) return;
    var info = drag;
    drag = null;
    gestureHandled = true;
    document.body.classList.remove('sch-dragging', 'sch-moving', 'sch-spanning');
    try {
      if (document.documentElement.hasPointerCapture && document.documentElement.hasPointerCapture(info.pointerId)) {
        document.documentElement.releasePointerCapture(info.pointerId);
      }
    } catch (err) { /* capture may already be gone */ }

    if (info.id) blockElements(info.id).forEach(function (node) { node.classList.remove('is-active'); });
    clearDropTarget();

    if (!commit) {
      var movedWeeks = [];
      if (info.kind !== 'create' && info.id) {
        var current = data.getBlock(info.id);
        if (current) movedWeeks = data.blockWeeks(current);
        var restored = data.updateBlock(info.id, {
          day: info.day,
          category: info.category,
          weekCommencing: info.week,
          startOffset: info.startOffset,
          endOffset: info.endOffset,
          laneSpan: info.laneSpan,
          endDate: info.endDate || ''
        });
        if (restored) {
          placeBlock(restored);
          data.blockWeeks(restored).forEach(function (week) {
            if (movedWeeks.indexOf(week) === -1) movedWeeks.push(week);
          });
        }
      }
      if (movedWeeks.indexOf(info.week) === -1) movedWeeks.push(info.week);
      movedWeeks.forEach(function (week) {
        applyNightWeek(week);
        paintSaturday(boardFor(week));
      });
      return;
    }

    if (info.kind === 'create') {
      if (!info.moved) createBlock(info.day, info.category, info.hour, info.week);
      return;
    }

    var block = data.getBlock(info.id);
    if (!block) return;
    var changed = block.startOffset !== info.startOffset ||
      block.endOffset !== info.endOffset ||
      block.day !== info.day ||
      block.category !== info.category ||
      block.weekCommencing !== info.week ||
      (block.endDate || '') !== (info.endDate || '') ||
      (block.laneSpan || 1) !== (info.laneSpan || 1);
    if (changed) data.persist('block');
    var nights = data.blockWeeks(block);
    if (nights.indexOf(info.week) === -1) nights.push(info.week);
    Object.keys(info.nightAtStart || {}).forEach(function (week) {
      if (nights.indexOf(week) === -1) nights.push(week);
    });
    nights.forEach(function (week) {
      releaseNight(week);
      paintSaturday(boardFor(week));
    });
    if (!changed) openEditor(info.id, 'edit');
  }

  function markCipLanes(week, day, category, span) {
    clearDropTarget();
    var start = categoryIndex(category);
    if (start < 0) return;
    for (var i = 0; i < span; i++) {
      var lane = laneMap[laneKey(week, day, data.CATEGORIES[start + i].id)];
      if (lane) lane.classList.add('is-drop-target');
    }
  }

  function laneIndexAt(week, day, clientX) {
    var categories = data.CATEGORIES;
    var last = 0;
    for (var i = 0; i < categories.length; i++) {
      var lane = laneMap[laneKey(week, day, categories[i].id)];
      if (!lane) continue;
      var rect = lane.getBoundingClientRect();
      if (clientX < rect.left) return i === 0 ? 0 : i;
      if (clientX < rect.right) return i;
      last = i;
    }
    return last;
  }

  function clearDropTarget() {
    grid.querySelectorAll('.sch-lane.is-drop-target').forEach(function (lane) {
      lane.classList.remove('is-drop-target');
    });
  }

  function laneUnderPoint(clientX, clientY) {
    var stack = document.elementsFromPoint(clientX, clientY);
    for (var i = 0; i < stack.length; i++) {
      if (!stack[i].closest) continue;
      var lane = stack[i].closest('.sch-lane');
      if (lane && scroll.contains(lane)) return lane;
    }
    return null;
  }

  function nudgeScroll(clientX, clientY) {
    var rect = scroll.getBoundingClientRect();
    if (clientX > rect.right - 48) scroll.scrollLeft += 28;
    else if (clientX < rect.left + 24) scroll.scrollLeft -= 28;
    if (clientY > rect.bottom - 36) scroll.scrollTop += 18;
    else if (clientY < rect.top + 28) scroll.scrollTop -= 18;
  }

  function movePeriod(clientX, clientY, delta) {
    var block = data.getBlock(drag.id);
    if (!block || !block.periods || block.periods.length < 2) return;
    var periods = block.periods.map(function (period) {
      return { id: period.id, date: period.date, startTime: period.startTime, endTime: period.endTime };
    });
    var period = null;
    periods.forEach(function (item) { if (item.id === drag.periodId) period = item; });
    if (!period) return;
    var length = drag.endOffset - drag.startOffset;
    var start = drag.startOffset;
    var end = drag.endOffset;
    var lane = null;
    if (drag.kind === 'move') {
      lane = laneUnderPoint(clientX, clientY);
      if (lane && lane.dataset.category !== drag.category) lane = null;
      clearDropTarget();
      var otherWeek = lane && lane.dataset.week !== drag.week;
      if (otherWeek) {
        start = drag.startOffset;
        end = drag.endOffset;
      } else {
        start = drag.startOffset + delta;
        end = start + length;
        if (start < 0) {
          start = 0;
          end = length;
        }
        if (end > data.DAY_LENGTH) {
          end = data.DAY_LENGTH;
          start = end - length;
        }
        var nightAlreadyOpen = drag.nightAtStart[drag.week] || data.isNightManual(drag.week, view);
        if (!nightAlreadyOpen && end > data.NIGHT_AFTER) {
          end = data.NIGHT_AFTER;
          start = Math.max(0, end - length);
        }
      }
      if (lane) {
        var dropDate = data.blockDate(lane.dataset.week, lane.dataset.day);
        var duplicate = periods.some(function (item) { return item.id !== period.id && item.date === dropDate; });
        if (data.dayIdFor(dropDate) && !duplicate) period.date = dropDate;
        lane.classList.add('is-drop-target');
        drag.lane = lane;
      }
    } else if (drag.kind === 'start') {
      start = clamp(drag.startOffset + delta, 0, drag.endOffset - 60);
    } else if (drag.kind === 'end') {
      end = clamp(drag.endOffset + delta, drag.startOffset + 60, data.DAY_LENGTH);
    } else return;
    period.startTime = data.offsetToClock(start);
    period.endTime = data.offsetToClock(end);
    var dates = periods.map(function (item) { return item.date; }).sort();
    if (data.daysBetween(dates[0], dates[dates.length - 1]) > 42) return;
    var previous = data.blockWeeks(block);
    var updated = data.updateBlock(drag.id, { periods: periods });
    if (!updated) return;
    removeBlockNodes(updated.id);
    attachBlock(updated);
    markBlockChrome(updated.id);
    var covered = data.blockWeeks(updated);
    covered.forEach(function (week) {
      if (drag.nightAtStart[week] === undefined) drag.nightAtStart[week] = othersNeedNight(week, drag.id);
      if (drag.nightAtStart[week] || data.bookingNeedsNight(updated, week)) previewNight(week);
      else applyNightWeek(week);
    });
    previous.forEach(function (week) {
      if (covered.indexOf(week) === -1) restoreDragNight(week);
    });
    paintConflicts();
  }

  function trackMove(clientX, clientY) {
    if (!drag) return;
    var dx = clientX - drag.x;
    var dy = clientY - drag.y;
    if (drag.touchPending) {
      if (Math.hypot(dx, dy) < 12) return;
      drag.touchPending = false;
      if (Math.abs(dy) > Math.abs(dx)) {
        endPointer({ pointerId: drag.pointerId, pointerType: 'touch', clientX: clientX, clientY: clientY }, false);
        return;
      }
      if (drag.id) blockElements(drag.id).forEach(function (node) { node.classList.add('is-active'); });
    }
    if (!drag.moved && Math.hypot(dx, dy) < MOVE_SLOP) return;
    drag.moved = true;
    skipClick = true;
    if (drag.kind === 'create') return;

    nudgeScroll(clientX, clientY);
    document.body.classList.remove('sch-dragging', 'sch-moving', 'sch-spanning');
    document.body.classList.add(
      drag.kind === 'move' ? 'sch-moving' :
      (drag.kind === 'lanes-west' || drag.kind === 'lanes-east' ? 'sch-spanning' : 'sch-dragging')
    );
    var previousWeek = drag.lane.dataset.week;
    var hourHeight = drag.lane.getBoundingClientRect().height / visibleHours(drag.lane);
    var delta = Math.round(dy / hourHeight) * 60;
    var start = drag.startOffset;
    var end = drag.endOffset;
    var patch = {};
    if (drag.periodId) {
      movePeriod(clientX, clientY, delta);
      return;
    }
    if (drag.endDate && (drag.kind === 'move' || drag.kind === 'start' || drag.kind === 'end')) {
      var originDate = data.blockDate(drag.week, drag.day);
      if (drag.kind === 'move') {
        var minDelta = Math.max(-drag.startOffset, 60 - drag.endOffset);
        var maxDelta = Math.min(data.DAY_LENGTH - 60 - drag.startOffset, data.DAY_LENGTH - drag.endOffset);
        var applied = clamp(delta, minDelta, maxDelta);
        var lane = laneUnderPoint(clientX, clientY);
        if (lane && lane.dataset.category !== drag.category) lane = null;
        clearDropTarget();
        if (lane && lane.dataset.week !== drag.week) applied = 0;
        start = drag.startOffset + applied;
        end = drag.endOffset + applied;
        patch.endDate = drag.endDate;
        if (lane) {
          var dropDate = data.blockDate(lane.dataset.week, lane.dataset.day);
          var shift = data.daysBetween(drag.grabDate, dropDate);
          var newStart = shift == null ? '' : data.addDaysISO(originDate, shift);
          var newEnd = shift == null ? '' : data.addDaysISO(drag.endDate, shift);
          var startId = data.dayIdFor(newStart);
          var endId = data.dayIdFor(newEnd);
          if (startId && endId) {
            var startOn = data.parseISODate(newStart);
            patch.day = startId;
            patch.weekCommencing = data.mondayISO(startOn);
            patch.endDate = newEnd;
          }
          lane.classList.add('is-drop-target');
          drag.lane = lane;
        }
      } else if (drag.kind === 'start') {
        end = drag.endOffset;
        patch.endDate = drag.endDate;
        start = clamp(drag.startOffset + delta, 0, data.DAY_LENGTH - 60);
        var startLane = laneUnderPoint(clientX, clientY);
        if (startLane && startLane.dataset.category === drag.category) {
          var earlier = data.blockDate(startLane.dataset.week, startLane.dataset.day);
          if (earlier && earlier < drag.endDate && earlier !== originDate && data.dayIdFor(earlier)) {
            var earlierDate = data.parseISODate(earlier);
            patch.day = data.dayIdFor(earlier);
            patch.weekCommencing = data.mondayISO(earlierDate);
            start = clamp(hourAt(startLane, clientY) * 60, 0, data.DAY_LENGTH - 60);
          } else if (earlier === drag.endDate) {
            patch.endDate = '';
            start = clamp(hourAt(startLane, clientY) * 60, 0, drag.endOffset - 60);
          }
        }
      } else {
        start = drag.startOffset;
        end = clamp(drag.endOffset + delta, 60, data.DAY_LENGTH);
        patch.endDate = drag.endDate;
        var endLane = laneUnderPoint(clientX, clientY);
        if (endLane && endLane.dataset.category === drag.category) {
          var later = data.blockDate(endLane.dataset.week, endLane.dataset.day);
          if (later && later !== drag.endDate && later > originDate && data.dayIdFor(later) && data.daysBetween(originDate, later) <= 28) {
            patch.endDate = later;
            end = clamp((hourAt(endLane, clientY) + 1) * 60, 60, data.DAY_LENGTH);
          } else if (later === originDate) {
            patch.endDate = '';
            end = clamp((hourAt(endLane, clientY) + 1) * 60, drag.startOffset + 60, data.DAY_LENGTH);
          }
        }
      }
    } else if (drag.kind === 'lanes-west' || drag.kind === 'lanes-east') {
      var edge = laneIndexAt(drag.week, drag.day, clientX);
      var far = drag.startIndex + drag.laneSpan - 1;
      if (drag.kind === 'lanes-east') {
        patch.laneSpan = Math.max(edge, drag.startIndex) - drag.startIndex + 1;
        patch.category = data.CATEGORIES[drag.startIndex].id;
      } else {
        var nextStart = Math.min(edge, far);
        patch.category = data.CATEGORIES[nextStart].id;
        patch.laneSpan = far - nextStart + 1;
      }
      markCipLanes(drag.week, drag.day, patch.category, patch.laneSpan);
    } else if (drag.kind === 'move') {
      var length = end - start;
      var lane = laneUnderPoint(clientX, clientY);
      if (lane && (drag.blockType === 'cip' || drag.blockType === 'custom') && view !== 'production') lane = null;
      else if (lane && view !== 'appointments' && drag.blockType !== 'cip' && drag.blockType !== 'custom' && lane.dataset.category !== drag.category) lane = null;
      clearDropTarget();
      var otherWeek = lane && lane.dataset.week !== drag.week;
      if (otherWeek) {
        start = drag.startOffset;
        end = drag.endOffset;
      } else {
        start = drag.startOffset + delta;
        end = start + length;
        if (start < 0) {
          start = 0;
          end = length;
        }
        if (end > data.DAY_LENGTH) {
          end = data.DAY_LENGTH;
          start = end - length;
        }
        var nightAlreadyOpen = drag.nightAtStart[drag.week] || data.isNightManual(drag.week, view);
        if (!nightAlreadyOpen && end > data.NIGHT_AFTER) {
          end = data.NIGHT_AFTER;
          start = Math.max(0, end - length);
        }
      }
      if (lane) {
        patch.day = lane.dataset.day;
        patch.weekCommencing = lane.dataset.week;
        if (drag.blockType === 'cip' || drag.blockType === 'custom') {
          var hit = categoryIndex(lane.dataset.category);
          var span = drag.laneSpan || 1;
          var origin = hit - (drag.grabOffset || 0);
          if (origin < 0) origin = 0;
          if (origin + span > data.CATEGORIES.length) origin = data.CATEGORIES.length - span;
          patch.category = data.CATEGORIES[origin].id;
          patch.laneSpan = span;
          markCipLanes(lane.dataset.week, lane.dataset.day, patch.category, span);
        } else {
          patch.category = lane.dataset.category;
          lane.classList.add('is-drop-target');
        }
        drag.lane = lane;
      }
    } else if (drag.kind === 'start') {
      start = clamp(drag.startOffset + delta, 0, drag.endOffset - 60);
    } else if (drag.kind === 'end') {
      end = clamp(drag.endOffset + delta, drag.startOffset + 60, data.DAY_LENGTH);
    }
    patch.startOffset = start;
    patch.endOffset = end;
    var updated = data.updateBlock(drag.id, patch);
    if (updated) {
      placeBlock(updated);
      if (drag.endDate || updated.endDate) {
        var covered = data.blockWeeks(updated);
        covered.forEach(function (week) {
          if (drag.nightAtStart[week] === undefined) {
            drag.nightAtStart[week] = othersNeedNight(week, drag.id);
          }
          if (drag.nightAtStart[week] || data.bookingNeedsNight(updated)) previewNight(week);
          else applyNightWeek(week);
        });
        Object.keys(drag.nightAtStart).forEach(function (week) {
          if (covered.indexOf(week) === -1) restoreDragNight(week);
        });
      } else {
        if (drag.nightAtStart[updated.weekCommencing] === undefined) {
          drag.nightAtStart[updated.weekCommencing] = othersNeedNight(updated.weekCommencing, drag.id);
        }
        if (updated.weekCommencing === drag.week && (drag.nightAtStart[drag.week] || data.needsNight(updated.endOffset))) {
          previewNight(updated.weekCommencing);
        } else {
          applyNightWeek(updated.weekCommencing);
        }
        if (previousWeek && previousWeek !== updated.weekCommencing) restoreDragNight(previousWeek);
      }
    }
  }

  function onPointerMove(event) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    trackMove(event.clientX, event.clientY);
  }

  function onMouseMove(event) {
    if (!drag || event.buttons === 0) return;
    trackMove(event.clientX, event.clientY);
  }

  function endPointer(event, commit) {
    if (!drag) return;
    var foreign = event && event.pointerId != null && event.pointerId !== drag.pointerId;
    if (foreign && (!event.pointerType || event.pointerType !== 'mouse')) return;
    if (commit && event.clientX != null) trackMove(event.clientX, event.clientY);
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerCancel);
    window.removeEventListener('mousemove', onMouseMove);
    window.removeEventListener('mouseup', onMouseUp);
    finishDrag(commit);
  }

  function onPointerUp(event) {
    endPointer(event, true);
  }

  function onMouseUp(event) {
    if (!drag || drag.settled) return;
    endPointer({ pointerId: drag.pointerId, clientX: event.clientX, clientY: event.clientY }, true);
  }

  function onPointerCancel(event) {
    if (!drag) return;
    if (!event.pointerType || event.pointerType === 'mouse') {
      if (drag.moved) endPointer({ pointerId: drag.pointerId, pointerType: 'mouse', clientX: drag.x, clientY: drag.y }, true);
      return;
    }
    endPointer(event, false);
  }

  function onPointerDown(event) {
    if (event.button !== 0) return;
    if (drag) endPointer({ pointerId: drag.pointerId, pointerType: 'mouse', clientX: drag.x, clientY: drag.y }, !!drag.moved);
    gestureHandled = false;
    navigating = false;
    if (event.target.closest && event.target.closest('.sch-day-note, .sch-modal, .sch-context')) return;
    var handle = event.target.closest && event.target.closest('.prod-handle');
    var blockNode = event.target.closest && event.target.closest('.prod-block');
    var lane = event.target.closest && event.target.closest('.sch-lane');
    var spanHost = blockNode && blockNode.closest('.sch-cip-span');
    if (!lane && spanHost) {
      lane = laneMap[laneKey(spanHost.dataset.week, spanHost.dataset.day, spanHost.dataset.category)];
    }
    if (!lane || !scroll.contains(lane)) return;

    if (event.pointerType === 'mouse') event.preventDefault();

    if (blockNode) {
      var moving = data.getBlock(blockNode.dataset.id);
      var spanning = isLaneBlock(moving);
      drag = {
        kind: handle ? handle.dataset.edge : 'move',
        pointerId: event.pointerId,
        id: blockNode.dataset.id,
        blockType: spanning ? moving.blockType : 'booking',
        x: event.clientX,
        y: event.clientY,
        moved: false,
        lane: lane,
        week: moving ? moving.weekCommencing : lane.dataset.week,
        day: moving ? moving.day : lane.dataset.day,
        category: moving ? moving.category : lane.dataset.category,
        laneSpan: moving && moving.laneSpan ? moving.laneSpan : 1,
        startIndex: Math.max(0, categoryIndex(moving ? moving.category : lane.dataset.category)),
        grabOffset: 0,
        periodId: blockNode.dataset.periodId || '',
        startOffset: blockNode.dataset.periodId ? Number(blockNode.dataset.start) : (moving ? moving.startOffset : Number(blockNode.dataset.start)),
        endOffset: blockNode.dataset.periodId ? Number(blockNode.dataset.end) : (moving ? moving.endOffset : Number(blockNode.dataset.end)),
        endDate: blockNode.dataset.periodId ? '' : (moving && moving.endDate ? moving.endDate : ''),
        grabDate: data.blockDate(lane.dataset.week, lane.dataset.day),
        nightAtStart: {},
        touchPending: event.pointerType === 'touch' && !handle
      };
      if (spanning) {
        var hitIndex = laneIndexAt(drag.week, drag.day, event.clientX);
        drag.grabOffset = Math.max(0, Math.min(drag.laneSpan - 1, hitIndex - drag.startIndex));
      }
      drag.nightAtStart[drag.week] = weekNeedsNight(drag.week);
      if (!drag.touchPending) blockElements(drag.id).forEach(function (node) { node.classList.add('is-active'); });
    } else {
      drag = {
        kind: 'create',
        pointerId: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        moved: false,
        lane: lane,
        week: lane.dataset.week,
        day: lane.dataset.day,
        category: lane.dataset.category,
        hour: hourAt(lane, event.clientY),
        touchPending: event.pointerType === 'touch'
      };
    }

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  }

  function availableYears() {
    var current = data.productionInfo(data.mondayISO(new Date()));
    var years = {};
    var year;
    for (year = current.year - 1; year <= current.year + 2; year++) {
      if (year !== 2025) years[year] = true;
    }
    data.getState().blocks.forEach(function (block) {
      var info = data.productionInfo(block.weekCommencing);
      if (info && info.year !== 2025) years[info.year] = true;
    });
    return Object.keys(years).map(Number).sort(function (a, b) { return a - b; });
  }

  function fillYearSelect(selected) {
    yearSelect.innerHTML = '';
    availableYears().forEach(function (year) {
      var option = document.createElement('option');
      option.value = String(year);
      option.textContent = String(year);
      yearSelect.appendChild(option);
    });
    yearSelect.value = String(selected);
  }

  function fillWeekJump(year, selected) {
    weekJump.innerHTML = '';
    data.productionWeeks(year).forEach(function (info) {
      var option = document.createElement('option');
      option.value = info.weekCommencing;
      option.textContent = weekHeading(info.weekCommencing);
      weekJump.appendChild(option);
    });
    if (selected) weekJump.value = selected;
  }

  function boardFor(week) {
    return grid.querySelector('.sch-board[data-week="' + week + '"]');
  }

  function weekNeedsNight(week) {
    return othersNeedNight(week, null);
  }

  function othersNeedNight(week, ignoreId) {
    var blocks = data.getState().blocks;
    for (var i = 0; i < blocks.length; i++) {
      if (ignoreId && blocks[i].id === ignoreId) continue;
      if ((blocks[i].schedule || 'production') !== view) continue;
      if (!data.bookingNeedsNight(blocks[i], week)) continue;
      if (data.blockWeeks(blocks[i]).indexOf(week) !== -1) return true;
    }
    return false;
  }

  function restoreDragNight(week) {
    var board = boardFor(week);
    if (!board) return;
    if (drag && drag.nightAtStart && drag.nightAtStart[week]) {
      previewNight(week);
      return;
    }
    applyNight(board);
  }

  function paintNight(board, on, locked) {
    var weekGrid = board.querySelector('.sch-grid');
    var button = board.querySelector('.sch-night .sch-switch');
    var note = board.querySelector('.sch-night-note');
    if (weekGrid) weekGrid.classList.toggle('is-night', !!on);
    if (button) {
      button.classList.toggle('is-on', !!on);
      button.disabled = !!locked;
      button.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    var row = board.querySelector('.sch-night');
    if (row) row.classList.toggle('is-locked', !!locked);
    if (note) note.hidden = !locked;
    paintConflicts();
  }

  function applyNight(board) {
    if (!board) return;
    var required = weekNeedsNight(board.dataset.week);
    board.dataset.nightRequired = required ? 'true' : 'false';
    paintNight(board, required || data.isNightManual(board.dataset.week, view), required);
  }

  function applyNightWeek(week) {
    applyNight(boardFor(week));
  }

  function previewNight(week) {
    var board = boardFor(week);
    if (!board) return;
    var required = weekNeedsNight(week);
    if (required) {
      board.dataset.nightRequired = 'true';
      paintNight(board, true, true);
      return;
    }
    var keep = board.dataset.nightRequired === 'true' || data.isNightManual(week, view);
    paintNight(board, keep, false);
  }

  function releaseNight(week) {
    var board = boardFor(week);
    if (!board) return;
    var required = weekNeedsNight(week);
    if (board.dataset.nightRequired === 'true' && !required && !data.isNightManual(week, view)) {
      data.setNightManual(week, true, view);
      data.persist('week');
    }
    applyNight(board);
  }

  function bindNightToggle(board, week) {
    var wrap = document.createElement('div');
    wrap.className = 'sch-night-wrap';
    var label = document.createElement('div');
    label.className = 'sch-night';
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'sch-switch';
    button.setAttribute('aria-label', 'Toggle Night Shift');
    label.appendChild(button);
    label.appendChild(document.createTextNode('Toggle Night Shift'));
    label.addEventListener('click', function (event) {
      event.preventDefault();
      if (navigating || button.disabled) return;
      data.setNightManual(week, !button.classList.contains('is-on'), view);
      data.persist('week');
      applyNight(board);
    });
    var note = document.createElement('p');
    note.className = 'sch-night-note';
    note.hidden = true;
    note.textContent = view === 'appointments'
      ? 'Night shift required – appointment scheduled beyond 20:00'
      : (view === 'blending'
        ? 'Night shift required – booking scheduled beyond 20:00'
        : 'Night shift required – production scheduled beyond 20:00');
    wrap.appendChild(label);
    wrap.appendChild(note);
    return wrap;
  }

  function markActive(iso) {
    var boards = grid.querySelectorAll('.sch-board');
    for (var i = 0; i < boards.length; i++) {
      boards[i].classList.toggle('is-active', boards[i].dataset.week === iso);
    }
    paintWeekSteps(iso);
  }

  function paintWeekSteps(iso) {
    if (!weekPrev || !weekNext) return;
    var year = Number(yearSelect.value) || data.loadedYear();
    var weeks = data.productionWeeks(year);
    var index = -1;
    for (var i = 0; i < weeks.length; i++) {
      if (weeks[i].weekCommencing === iso) index = i;
    }
    weekPrev.disabled = index <= 0 && year - 1 === 2025;
    weekNext.disabled = false;
  }

  function stepWeek(delta) {
    if (navigating) return;
    var year = Number(yearSelect.value);
    var weeks = data.productionWeeks(year);
    var iso = data.getState().weekCommencing;
    var index = -1;
    for (var i = 0; i < weeks.length; i++) {
      if (weeks[i].weekCommencing === iso) index = i;
    }
    if (index < 0) return;
    var next = weeks[index + delta];
    if (!next) {
      var neighbourYear = year + (delta < 0 ? -1 : 1);
      if (neighbourYear === 2025) return;
      var neighbour = data.productionWeeks(neighbourYear);
      next = delta < 0 ? neighbour[neighbour.length - 1] : neighbour[0];
      if (!next) return;
      showYear(neighbourYear, next.weekCommencing, true);
      return;
    }
    if (weekJump.value !== next.weekCommencing) weekJump.value = next.weekCommencing;
    data.setMeta({ weekCommencing: next.weekCommencing });
    runSuffix.value = data.runSuffixFor(next.weekCommencing);
    scrollToWeek(next.weekCommencing, true);
  }

  function monthDivider(monthIndex, year) {
    var month = document.createElement('h2');
    month.className = 'sch-month';
    var pill = document.createElement('span');
    pill.className = 'sch-month-pill';
    pill.dataset.month = String(monthIndex);
    var icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.setAttribute('aria-hidden', 'true');
    icon.classList.add('sch-month-icon');
    var shape = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    shape.setAttribute('fill', 'none');
    shape.setAttribute('stroke', 'currentColor');
    shape.setAttribute('stroke-width', '2');
    shape.setAttribute('stroke-linecap', 'round');
    shape.setAttribute('stroke-linejoin', 'round');
    shape.setAttribute('d', 'M8 3v3M16 3v3M4.5 9h15M6 5.5h12a1.5 1.5 0 0 1 1.5 1.5v11A1.5 1.5 0 0 1 18 19.5H6A1.5 1.5 0 0 1 4.5 18V7A1.5 1.5 0 0 1 6 5.5z');
    icon.appendChild(shape);
    var monthText = document.createElement('span');
    monthText.textContent = MONTHS[monthIndex] + ' ' + year;
    pill.appendChild(icon);
    pill.appendChild(monthText);
    month.appendChild(pill);
    return month;
  }

  function renderYear(year) {
    Object.keys(laneMap).forEach(function (key) { delete laneMap[key]; });
    var weeks = data.productionWeeks(year);
    var today = data.productionInfo(data.mondayISO(new Date()));
    var fragment = document.createDocumentFragment();
    var lastMonth = '';
    weeks.forEach(function (info) {
      var monday = data.parseISODate(info.weekCommencing);
      var monthKey = monday.getFullYear() + '-' + monday.getMonth();
      if (monthKey !== lastMonth) {
        fragment.appendChild(monthDivider(monday.getMonth(), monday.getFullYear()));
        lastMonth = monthKey;
      }
      var board = document.createElement('section');
      board.className = 'sch-board';
      board.dataset.week = info.weekCommencing;
      if (today && today.weekCommencing === info.weekCommencing) board.classList.add('is-current');
      var head = document.createElement('div');
      head.className = 'sch-board-head';
      var label = document.createElement('div');
      label.className = 'sch-board-label';
      var title = document.createElement('h3');
      title.className = 'sch-board-title';
      title.textContent = weekHeading(info.weekCommencing);
      var suffix = document.createElement('span');
      suffix.className = 'sch-board-suffix';
      suffix.textContent = info.suffix;
      var weekGrid = el('sch-grid');
      label.appendChild(title);
      label.appendChild(suffix);
      label.appendChild(bindNightToggle(board, info.weekCommencing));
      head.appendChild(label);
      head.appendChild(saturdayControl(board, info.weekCommencing));
      board.appendChild(head);
      board.appendChild(weekGrid);
      fragment.appendChild(board);
      buildWeekGrid(weekGrid, info.weekCommencing);
    });
    grid.innerHTML = '';
    grid.appendChild(fragment);
    renderBlocks();
    var boards = grid.querySelectorAll('.sch-board');
    for (var index = 0; index < boards.length; index++) {
      applyNight(boards[index]);
      paintSaturday(boards[index]);
    }
    window.requestAnimationFrame(function () {
      var fields = grid.querySelectorAll('.sch-day-note textarea');
      for (var i = 0; i < fields.length; i++) fitDayNote(fields[i]);
    });
  }

  function scrollToWeek(iso, smooth) {
    var board = grid.querySelector('.sch-board[data-week="' + iso + '"]');
    if (!board) return;
    markActive(iso);
    var top = board.getBoundingClientRect().top - scroll.getBoundingClientRect().top + scroll.scrollTop;
    if (top < 0) top = 0;
    scrollLock = true;
    scroll.scrollTo({ top: top, behavior: smooth ? 'smooth' : 'auto' });
    window.setTimeout(function () { scrollLock = false; }, smooth ? 800 : 80);
  }

  function showYear(year, weekIso, smooth) {
    var weeks = data.productionWeeks(year);
    if (!weeks.length) return;
    var iso = weekIso;
    var found = false;
    for (var i = 0; i < weeks.length; i++) {
      if (weeks[i].weekCommencing === iso) found = true;
    }
    if (!found) iso = weeks[0].weekCommencing;
    if (editorMode) dismissEditor();
    navigating = true;
    fillYearSelect(year);
    fillWeekJump(year, iso);
    data.setMeta({ weekCommencing: iso });
    runSuffix.value = data.runSuffixFor(iso);
    if (data.peekYear(year) || !data.loadedYear()) {
      try {
        renderYear(year);
        markActive(iso);
        window.requestAnimationFrame(function () { scrollToWeek(iso, false); });
      } catch (err) { /* draw what we can, then load the year */ }
    }
    var token = ++yearToken;
    data.loadYear(year).then(function () {
      if (token !== yearToken) return;
      try { renderYear(year); } catch (err) { /* keep the grid usable */ }
      data.setMeta({ weekCommencing: iso });
      runSuffix.value = data.runSuffixFor(iso);
      markActive(iso);
      window.requestAnimationFrame(function () {
        window.requestAnimationFrame(function () { scrollToWeek(iso, !!smooth); });
      });
    }).catch(function () {
      if (token !== yearToken) return;
      try { renderYear(year); } catch (err) { /* keep the grid usable */ }
      markActive(iso);
    }).then(function () {
      if (token === yearToken) navigating = false;
    }, function () {
      if (token === yearToken) navigating = false;
    });
  }

  function syncVisibleWeek() {
    if (scrollLock || navigating) return;
    var edge = scroll.getBoundingClientRect().top + 12;
    var boards = grid.querySelectorAll('.sch-board');
    var chosen = null;
    for (var i = 0; i < boards.length; i++) {
      if (boards[i].getBoundingClientRect().top <= edge) chosen = boards[i];
      else break;
    }
    if (!chosen) chosen = boards[0];
    if (!chosen) return;
    var iso = chosen.dataset.week;
    if (iso === data.getState().weekCommencing && chosen.classList.contains('is-active')) return;
    markActive(iso);
    if (weekJump.value !== iso) weekJump.value = iso;
    runSuffix.value = data.runSuffixFor(iso);
    data.setMeta({ weekCommencing: iso });
  }

  var lastSaveInfo = null;

  function paintSaveStatus(info) {
    var saveStatus = document.getElementById('saveStatus');
    if (info) lastSaveInfo = info;
    else info = lastSaveInfo;
    if (!saveStatus || !info) return;
    saveStatus.classList.toggle('is-problem', info.tone === 'problem');
    saveStatus.classList.toggle('is-error', info.tone === 'error');
    saveStatus.replaceChildren();
    if (!window.matchMedia('(max-width: 800px)').matches) {
      saveStatus.textContent = info.message;
      return;
    }
    var main = info.message;
    var note = '';
    if (info.message.indexOf('Google Sheets backup is not set up') !== -1) {
      main = 'Saved';
      note = 'Sheets: not set';
    } else if (info.message.indexOf('Google Sheets backup failed') !== -1) {
      main = 'Saved';
      note = 'Sheets: will retry';
    } else if (info.message.indexOf('Google Sheets backup is waiting') !== -1) {
      main = 'Saved';
      note = 'Sheets: waiting';
    } else if (info.message === 'Saved' || info.message === 'Saving…') {
      main = info.message === 'Saving…' ? 'Saving…' : 'Saved';
    }
    var line = document.createElement('span');
    line.className = 'sch-save-main' + (main === 'Saved' ? ' has-check' : '');
    line.textContent = main;
    saveStatus.appendChild(line);
    if (note) {
      var extra = document.createElement('span');
      extra.className = 'sch-save-note';
      extra.textContent = note;
      saveStatus.appendChild(extra);
    }
  }

  function bindScheduleStatus() {
    var conflictDialog = document.getElementById('conflictDialog');
    var conflictText = document.getElementById('conflictText');
    var conflictTheirs = document.getElementById('conflictTheirs');
    var conflictMine = document.getElementById('conflictMine');
    data.onStatus(paintSaveStatus);
    data.onConflict(function (message, decide) {
      conflictText.textContent = message;
      conflictDialog.hidden = false;
      conflictTheirs.onclick = function () {
        conflictDialog.hidden = true;
        decide('theirs');
      };
      conflictMine.onclick = function () {
        conflictDialog.hidden = true;
        decide('mine');
      };
      conflictTheirs.focus();
    });
    data.onApplied(function () {
      var top = scroll.scrollTop;
      var left = scroll.scrollLeft;
      var iso = weekJump.value;
      renderYear(Number(yearSelect.value));
      scroll.scrollTop = top;
      scroll.scrollLeft = left;
      if (iso) markActive(iso);
    });
  }

  function switchSchedule(next) {
    if (next !== 'production' && next !== 'blending' && next !== 'appointments') return;
    if (next === view) return;
    if (!modal.hidden) dismissEditor();
    view = next;
    document.body.classList.toggle('is-blending', view === 'blending');
    document.body.classList.toggle('is-appointments', view === 'appointments');
    tabProduction.setAttribute('aria-selected', view === 'production' ? 'true' : 'false');
    tabBlending.setAttribute('aria-selected', view === 'blending' ? 'true' : 'false');
    tabAppointments.setAttribute('aria-selected', view === 'appointments' ? 'true' : 'false');
    scheduleTitle.textContent = view === 'appointments' ? 'Appointments' : (view === 'blending' ? 'Blending Schedule' : 'Production Schedule');
    scroll.setAttribute('aria-label', view === 'appointments' ? 'Appointments' : (view === 'blending' ? 'Blending schedule' : 'Production schedule'));
    renderLegend();
    var iso = data.getState().weekCommencing;
    renderYear(data.loadedYear() || Number(yearSelect.value));
    window.requestAnimationFrame(function () { scrollToWeek(iso, false); });
  }

  function bindMeta() {
    tabProduction.addEventListener('click', function () { switchSchedule('production'); });
    tabBlending.addEventListener('click', function () { switchSchedule('blending'); });
    tabAppointments.addEventListener('click', function () { switchSchedule('appointments'); });
    yearSelect.addEventListener('change', function () {
      if (navigating) return;
      var year = Number(yearSelect.value);
      var current = data.productionInfo(data.mondayISO(new Date()));
      var iso = current && current.year === year ? current.weekCommencing : data.productionWeeks(year)[0].weekCommencing;
      showYear(year, iso, false);
    });
    weekJump.addEventListener('change', function () {
      if (navigating) return;
      var iso = weekJump.value;
      data.setMeta({ weekCommencing: iso });
      runSuffix.value = data.runSuffixFor(iso);
      scrollToWeek(iso, true);
    });
    if (weekPrev) weekPrev.addEventListener('click', function () { stepWeek(-1); });
    if (weekNext) weekNext.addEventListener('click', function () { stepWeek(1); });
    if (scheduleKey) scheduleKey.addEventListener('click', openKey);
    if (keyClose) keyClose.addEventListener('click', closeKey);
    if (keyModal) {
      keyModal.addEventListener('pointerdown', function (event) {
        if (event.target === keyModal) closeKey();
      });
    }
    var mobileMedia = window.matchMedia('(max-width: 800px)');
    var onMobileChange = function () {
      restackGrids();
      paintSaveStatus();
    };
    if (mobileMedia.addEventListener) mobileMedia.addEventListener('change', onMobileChange);
    else if (mobileMedia.addListener) mobileMedia.addListener(onMobileChange);
    currentWeek.addEventListener('click', function () {
      var current = data.productionInfo(data.mondayISO(new Date()));
      if (!current) return;
      if (String(yearSelect.value) !== String(current.year)) {
        showYear(current.year, current.weekCommencing, true);
        return;
      }
      if (weekJump.value !== current.weekCommencing) weekJump.value = current.weekCommencing;
      data.setMeta({ weekCommencing: current.weekCommencing });
      runSuffix.value = current.suffix;
      scrollToWeek(current.weekCommencing, true);
    });
    if (scheduleBackup) scheduleBackup.addEventListener('click', requestBackup);
    mainMenu.addEventListener('click', function () {
      leaveMenu.hidden = false;
      document.getElementById('leaveMenuNo').focus();
    });
    document.getElementById('leaveMenuNo').addEventListener('click', function () {
      leaveMenu.hidden = true;
    });
    document.getElementById('leaveMenuYes').addEventListener('click', function () {
      window.location.href = '../menu.html';
    });
    var scrollTimer = null;
    scroll.addEventListener('scroll', function () {
      if (scrollLock || navigating) return;
      if (scrollTimer) window.clearTimeout(scrollTimer);
      scrollTimer = window.setTimeout(function () {
        scrollTimer = null;
        syncVisibleWeek();
      }, 60);
    });
  }

  function requestBackup() {
    if (!scheduleBackup || scheduleBackup.disabled) return;
    var label = scheduleBackup.textContent;
    scheduleBackup.disabled = true;
    scheduleBackup.textContent = 'Backing up…';
    fetch('/.netlify/functions/schedule-backup-now', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: '{}'
    }).then(function (response) {
      return response.json().then(function (body) {
        return { ok: response.ok, status: response.status, body: body || {} };
      }, function () {
        return { ok: false, status: response.status, body: {} };
      });
    }).then(function (result) {
      var saveStatus = document.getElementById('saveStatus');
      if (result.ok && result.body.configured && result.body.full) {
        scheduleBackup.textContent = 'Backed up';
        if (saveStatus) {
          saveStatus.textContent = 'Saved. Google Sheets backup sent.';
          saveStatus.classList.remove('is-error');
        }
      } else if (result.ok && result.body.configured === false) {
        scheduleBackup.textContent = 'Not set up';
      } else {
        scheduleBackup.textContent = 'Backup failed';
        if (saveStatus && result.body && result.body.message) {
          saveStatus.textContent = result.body.message;
          saveStatus.classList.add('is-error');
        }
      }
    }).catch(function () {
      scheduleBackup.textContent = 'Backup failed';
    }).then(function () {
      window.setTimeout(function () {
        scheduleBackup.disabled = false;
        scheduleBackup.textContent = label;
      }, 2500);
    });
  }

  function bindEditor() {
    data.STATUSES.forEach(function (status) {
      var colour = status.colour;
      var swatch = document.createElement('button');
      swatch.type = 'button';
      swatch.className = 'sch-swatch';
      swatch.dataset.colour = colour;
      swatch.style.background = colour;
      swatch.title = status.label;
      swatch.setAttribute('aria-label', status.label);
      swatch.setAttribute('aria-pressed', 'false');
      swatch.addEventListener('click', function () {
        if (editorBlockType === 'cip' || editorBlockType === 'custom') return;
        if (editorMode === 'add' && draft) {
          draft.backgroundColour = colour;
          markSwatch(colour);
          return;
        }
        if (!editingId) return;
        var updated = data.updateBlock(editingId, { backgroundColour: colour });
        paint(blockElement(editingId), updated);
        markSwatch(updated.backgroundColour);
      });
      editorSwatches.appendChild(swatch);
    });

    editorRecurEvery.innerHTML = '';
    var recurBlank = document.createElement('option');
    recurBlank.value = '';
    recurBlank.textContent = 'Select a frequency';
    editorRecurEvery.appendChild(recurBlank);
    for (var every = 1; every <= 20; every++) {
      var recurOption = document.createElement('option');
      recurOption.value = String(every);
      recurOption.textContent = 'Every ' + every + (every === 1 ? ' week' : ' weeks');
      editorRecurEvery.appendChild(recurOption);
    }
    if (editorSpanCount) {
      editorSpanCount.innerHTML = '';
      for (var days = 2; days <= 14; days++) {
        var dayOption = document.createElement('option');
        dayOption.value = String(days);
        dayOption.textContent = days + ' days';
        editorSpanCount.appendChild(dayOption);
      }
      editorSpanCount.addEventListener('change', function () {
        if (filling || !spanPeriodsOpen()) return;
        resizeSpanDays(Number(editorSpanCount.value));
      });
    }
    editorRecurOn.addEventListener('change', function () {
      syncRecur();
      refreshSubmit();
    });
    editorSpanOn.addEventListener('change', function () {
      if (editorSpanOn.checked && !editorSpanLegacy) {
        if (spanDayState.length < 2) resizeSpanDays(Number(editorSpanCount && editorSpanCount.value) || 2);
        else {
          paintSpanDays();
          commitSpanDays();
        }
      } else if (!editorSpanOn.checked) {
        editorSpanLegacy = false;
        spanDayState = [];
        if (draft) draft.periods = [];
        if (editingId && editorMode === 'edit') {
          var cleared = data.updateBlock(editingId, { periods: [] });
          if (cleared) placeBlock(cleared);
        }
        paintSpanDays();
      }
      syncSpan();
      if (spanPeriodsOpen()) {
        refreshSubmit();
        return;
      }
      var start = Number(editorStart.value);
      var end = Number(editorEnd.value);
      if (!chosenEndDate() && end <= start) end = Math.min(start + 60, data.DAY_LENGTH);
      if (editorMode === 'add' && draft) {
        draft.endOffset = end;
        refreshEndChoices(start, end);
        refreshDuration(draft);
      } else if (editingId) {
        applyTimes(start, end);
      } else {
        refreshEndChoices(start, end);
      }
      refreshSubmit();
    });
    editorSpanEnd.addEventListener('change', function () {
      var start = Number(editorStart.value);
      var end = Number(editorEnd.value);
      if (editorMode === 'add' && draft) {
        refreshEndChoices(start, end);
        refreshDuration(draft);
      } else if (editingId) applyTimes(start, end);
      refreshSubmit();
    });
    editorRecurEvery.addEventListener('change', refreshSubmit);
    editorRecurUntil.addEventListener('change', refreshSubmit);

    editorCustomer.addEventListener('input', function () {
      if (filling) return;
      openCustomerList();
      syncCustomerFromInput();
    });

    editorCustomer.addEventListener('focus', function () {
      if (customerQuiet || filling) return;
      openCustomerList();
    });

    editorCustomer.addEventListener('click', function () {
      if (!isCustomerOpen()) openCustomerList();
    });

    editorCustomer.closest('.sch-customer').addEventListener('click', function (event) {
      if (event.target.closest('.sch-customer-option')) return;
      if (!isCustomerOpen()) openCustomerList();
    });

    editorCustomer.addEventListener('blur', function () {
      var canonical = canonicalCustomer(editorCustomer.value);
      if (canonical && editorCustomer.value !== canonical) editorCustomer.value = canonical;
      closeCustomerList();
    });

    editorCustomer.addEventListener('keydown', function (event) {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        if (!isCustomerOpen()) {
          openCustomerList();
          return;
        }
        moveCustomer(1);
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        if (!isCustomerOpen()) {
          openCustomerList();
          return;
        }
        moveCustomer(-1);
        return;
      }
      if (event.key === 'Enter') {
        if (!isCustomerOpen() || customerIndex < 0) return;
        event.preventDefault();
        chooseCustomer(customerMatches[customerIndex]);
        return;
      }
      if (event.key === 'Escape' && isCustomerOpen()) {
        event.preventDefault();
        event.stopPropagation();
        closeCustomerList();
      }
    });

    editorCustomerList.addEventListener('mousedown', function (event) {
      var option = event.target.closest('.sch-customer-option');
      if (!option) return;
      event.preventDefault();
      chooseCustomer(customerMatches[Number(option.dataset.index)]);
    });

    editorProduct.addEventListener('change', function () {
      editorProduct.classList.toggle('is-placeholder', editorProduct.value === 'PLACEHOLDER');
      if (filling) return;
      applyLiquid();
      refreshSubmit();
    });

    if (editorDate) editorDate.addEventListener('change', function () {
      if (filling || !productionDateActive()) return;
      applyProductionDate(editorDate.value);
    });

    editorFormat.addEventListener('change', function () {
      if (filling) return;
      refreshSubmit();
    });

    editorDetails.addEventListener('input', function () {
      if (filling) return;
      refreshSubmit();
    });
    editorFree.addEventListener('input', function () {
      if (filling || (view !== 'blending' && editorBlockType !== 'custom')) return;
      refreshSubmit();
    });
    if (editorAllDay) editorAllDay.addEventListener('change', function () {
      if (filling || editorBlockType !== 'custom' || !editingId) return;
      editorStart.disabled = editorAllDay.checked;
      editorEnd.disabled = editorAllDay.checked;
      if (editorAllDay.checked) {
        customRecall.start = Number(editorStart.value);
        customRecall.end = Number(editorEnd.value);
        applyTimes(0, data.NIGHT_AFTER);
      } else {
        applyTimes(customRecall.start, customRecall.end);
      }
    });
    editorVolume.addEventListener('input', function () {
      if (filling) return;
      refreshVolumeMessage();
      refreshSubmit();
    });

    editorStart.addEventListener('change', function () {
      if (filling) return;
      if (editorMode === 'add' && draft) {
        var start = Number(editorStart.value);
        var end = Number(editorEnd.value);
        if (end <= start && !chosenEndDate()) end = Math.min(start + 60, data.DAY_LENGTH);
        draft.startOffset = start;
        draft.endOffset = end;
        refreshEndChoices(start, end);
        refreshDuration(draft);
        return;
      }
      if (!editingId) return;
      var block = data.getBlock(editingId);
      var nextStart = Number(editorStart.value);
      var nextEnd = block.endOffset;
      if (nextEnd <= nextStart && !chosenEndDate()) nextEnd = Math.min(nextStart + 60, data.DAY_LENGTH);
      applyTimes(nextStart, nextEnd);
    });

    editorEnd.addEventListener('change', function () {
      if (filling) return;
      if (editorMode === 'add' && draft) {
        draft.startOffset = Number(editorStart.value);
        draft.endOffset = Number(editorEnd.value);
        refreshDuration(draft);
        return;
      }
      if (!editingId) return;
      applyTimes(Number(editorStart.value), Number(editorEnd.value));
    });

    editorDelete.addEventListener('click', function () {
      if (!editingId || editorMode !== 'edit') return;
      var id = editingId;
      var existing = data.getBlock(id);
      var weeks = existing ? data.blockWeeks(existing) : [];
      closeEditor();
      data.removeBlock(id);
      data.persist('block');
      removeBlockNodes(id);
      weeks.forEach(function (week) {
        releaseNight(week);
        paintSaturday(boardFor(week));
      });
    });

    editorDismiss.addEventListener('click', dismissEditor);
    editorConfirm.addEventListener('click', confirmEditor);
    recurConfirmBack.addEventListener('click', closeRecurReview);
    recurConfirmYes.addEventListener('click', confirmRecurSeries);
    recurConfirm.addEventListener('pointerdown', function (event) {
      if (event.target === recurConfirm) closeRecurReview();
    });
    modal.addEventListener('pointerdown', function (event) {
      if (event.target === modal) dismissEditor();
    });
  }

  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape') return;
    if (keyModal && !keyModal.hidden) {
      closeKey();
      return;
    }
    if (!scheduleMenu.hidden) {
      closeScheduleMenu();
      return;
    }
    if (customChoice && !customChoice.hidden) {
      closeCustomChoice();
      return;
    }
    if (cipType && !cipType.hidden) {
      closeCipType();
      return;
    }
    if (cipChoice && !cipChoice.hidden) {
      closeCipChoice();
      return;
    }
    if (recurConfirm && !recurConfirm.hidden) {
      closeRecurReview();
      return;
    }
    if (drag) {
      endPointer({ pointerId: drag.pointerId }, false);
      return;
    }
    if (isCustomerOpen()) {
      closeCustomerList();
      return;
    }
    if (!leaveMenu.hidden) {
      leaveMenu.hidden = true;
      return;
    }
    if (!modal.hidden) {
      dismissEditor();
      return;
    }
  });

  document.addEventListener('pointerdown', function (event) {
    if (isCustomerOpen() && !event.target.closest('.sch-customer')) closeCustomerList();
  });

  var sourceNotice = '';

  function renderSource(current) {
    var failed = current.state === 'error';
    sourceStatus.hidden = current.state === 'ready';
    sourceStatus.classList.toggle('is-error', failed);
    sourceMessage.textContent = current.state === 'ready' ? '' : current.message;
    sourceRetry.hidden = !failed;
    if (current.state === 'ready' && !drag) {
      renderBlocks();
      if (editingId) {
        var editing = blockElement(editingId);
        if (editing) editing.classList.add('is-editing');
      }
    }
    if (!modal.hidden) {
      if (current.state === 'ready') {
        fillForm(editorCustomer.value, editorProduct.value, editorFormat.value);
        if (sourceNotice && editorError.textContent === sourceNotice) showFormError('');
      } else if (editorMode === 'add' || editorMode === 'edit') {
        sourceNotice = current.message;
        showFormError(current.message);
      }
      refreshSubmit();
    }
    if (current.state !== 'ready') sourceNotice = current.message;
  }

  function renderLegend() {
    var plainKey = view === 'blending' || view === 'appointments';
    statusLegend.innerHTML = '';
    statusLegend.setAttribute('aria-label', view === 'appointments' ? 'Appointment colours' : (view === 'blending' ? 'Blending colours' : 'Production status'));
    data.STATUSES.forEach(function (status) {
      var item = document.createElement('div');
      item.className = 'sch-legend-item';
      item.style.background = status.colour;
      item.textContent = plainKey ? 'Placeholder' : status.label;
      statusLegend.appendChild(item);
    });
    fillKey();
  }

  function fillKey() {
    if (!keyBody) return;
    var plainKey = view === 'blending' || view === 'appointments';
    if (keyTitle) {
      keyTitle.textContent = view === 'appointments' ? 'Appointment colours' : (view === 'blending' ? 'Blending colours' : 'Production status');
    }
    keyBody.innerHTML = '';
    data.STATUSES.forEach(function (status) {
      var row = document.createElement('div');
      row.className = 'sch-key-row';
      var swatch = document.createElement('span');
      swatch.className = 'sch-key-swatch';
      swatch.style.background = status.colour;
      var label = document.createElement('span');
      label.className = 'sch-key-label';
      label.textContent = plainKey ? 'Placeholder' : status.label;
      row.appendChild(swatch);
      row.appendChild(label);
      keyBody.appendChild(row);
    });
  }

  function openKey() {
    fillKey();
    if (keyModal) keyModal.hidden = false;
  }

  function closeKey() {
    if (keyModal) keyModal.hidden = true;
  }

  sourceRetry.addEventListener('click', function () {
    products.load(true).catch(function () { /* status already reported */ });
  });
  products.subscribe(renderSource);

  var scheduleMenu = document.getElementById('scheduleMenu');
  var scheduleMenuCip = document.getElementById('scheduleMenuCip');
  var scheduleMenuLine = document.getElementById('scheduleMenuLine');
  var scheduleMenuAll = document.getElementById('scheduleMenuAll');
  var cipChoiceLane = document.getElementById('cipChoiceLane');
  var cipChoiceQuestion = document.getElementById('cipChoiceQuestion');
  var cipChoiceCancel = document.getElementById('cipChoiceCancel');
  var cipTypeLane = document.getElementById('cipTypeLane');
  var cipTypeCancel = document.getElementById('cipTypeCancel');
  var cipTypeAcid = document.getElementById('cipTypeAcid');
  var cipTypeCaustic = document.getElementById('cipTypeCaustic');
  var menuTarget = null;
  var menuPoint = { x: 0, y: 0 };

  function categoryLabel(id) {
    var categories = data.CATEGORIES;
    for (var i = 0; i < categories.length; i++) {
      if (categories[i].id === id) return categories[i].label;
    }
    return id;
  }

  function closeScheduleMenu() {
    scheduleMenu.hidden = true;
    var choiceOpen = (cipChoice && !cipChoice.hidden) || (cipType && !cipType.hidden) || (customChoice && !customChoice.hidden);
    if (!choiceOpen) menuTarget = null;
  }

  function closeCipChoice() {
    cipChoice.hidden = true;
    if (cipType) cipType.hidden = true;
    menuTarget = null;
  }

  function placeScheduleMenu() {
    scheduleMenu.hidden = false;
    scheduleMenu.style.left = '0px';
    scheduleMenu.style.top = '0px';
    var rect = scheduleMenu.getBoundingClientRect();
    var left = menuPoint.x;
    var top = menuPoint.y;
    if (left + rect.width > window.innerWidth - 8) left = window.innerWidth - rect.width - 8;
    if (top + rect.height > window.innerHeight - 8) top = window.innerHeight - rect.height - 8;
    if (left < 8) left = 8;
    if (top < 8) top = 8;
    scheduleMenu.style.left = left + 'px';
    scheduleMenu.style.top = top + 'px';
  }

  function openScheduleMenu(x, y, lane) {
    if (!cipChoice.hidden || (cipType && !cipType.hidden) || (customChoice && !customChoice.hidden)) return;
    menuPoint.x = x;
    menuPoint.y = y;
    menuTarget = {
      week: lane.dataset.week,
      day: lane.dataset.day,
      category: lane.dataset.category,
      hour: hourAt(lane, y)
    };
    placeScheduleMenu();
  }

  function showCipChoice() {
    if (!menuTarget || view !== 'production') return;
    var line = categoryLabel(menuTarget.category).toUpperCase();
    cipChoiceLane.textContent = weekHeading(menuTarget.week) + ' · ' + dayLabel(menuTarget.day) + ' · ' + line;
    cipChoiceQuestion.textContent = 'Would you like to add the CIP block to the ' + line + ' only, or extend the block across all production lines?';
    scheduleMenu.hidden = true;
    cipChoice.hidden = false;
    scheduleMenuLine.focus();
  }

  var cipSpanAll = false;

  function showCipType() {
    if (!menuTarget || !cipType) return;
    var line = categoryLabel(cipSpanAll ? data.CATEGORIES[0].id : menuTarget.category).toUpperCase();
    var where = cipSpanAll ? 'ALL PRODUCTION LINES' : line;
    cipTypeLane.textContent = weekHeading(menuTarget.week) + ' · ' + dayLabel(menuTarget.day) + ' · ' + where;
    cipChoice.hidden = true;
    cipType.hidden = false;
    cipTypeAcid.focus();
  }

  function closeCipType() {
    if (!cipType) return;
    cipType.hidden = true;
    if (menuTarget) {
      cipChoice.hidden = false;
      scheduleMenuLine.focus();
    }
  }

  function addCipBlock(spanAll) {
    if (!menuTarget || view !== 'production') return;
    cipSpanAll = !!spanAll;
    showCipType();
  }

  function finishCip(kind) {
    var target = menuTarget;
    var spanAll = cipSpanAll;
    if (cipType) cipType.hidden = true;
    cipChoice.hidden = true;
    menuTarget = null;
    if (!target || view !== 'production') return;
    var category = target.category;
    var laneSpan = 1;
    if (spanAll) {
      category = data.CATEGORIES[0].id;
      laneSpan = data.CATEGORIES.length;
    }
    var created = data.addBlock({
      day: target.day,
      category: category,
      laneSpan: laneSpan,
      startOffset: target.hour * 60,
      endOffset: target.hour * 60 + 60,
      backgroundColour: data.CIP_COLOUR,
      freeText: kind,
      schedule: 'production',
      blockType: 'cip',
      weekCommencing: target.week
    });
    if (!created) return;
    attachBlock(created);
    data.persist('block');
    releaseNight(created.weekCommencing);
    paintSaturday(boardFor(created.weekCommencing));
  }

  scroll.addEventListener('contextmenu', function (event) {
    if (view !== 'production' || !modal.hidden) return;
    var lane = event.target.closest && event.target.closest('.sch-lane');
    if (!lane || !scroll.contains(lane)) return;
    if (event.target.closest('.prod-block')) return;
    event.preventDefault();
    openScheduleMenu(event.clientX, event.clientY, lane);
  });

  var scheduleMenuCustom = document.getElementById('scheduleMenuCustom');
  var customChoiceLane = document.getElementById('customChoiceLane');
  var customChoiceText = document.getElementById('customChoiceText');
  var customChoiceStart = document.getElementById('customChoiceStart');
  var customChoiceEnd = document.getElementById('customChoiceEnd');
  var customChoiceAllDay = document.getElementById('customChoiceAllDay');
  var customChoiceError = document.getElementById('customChoiceError');
  var customChoiceCancel = document.getElementById('customChoiceCancel');
  var customChoiceLine = document.getElementById('customChoiceLine');
  var customChoiceAll = document.getElementById('customChoiceAll');

  function fillCustomStart(selected) {
    customChoiceStart.innerHTML = '';
    for (var offset = 0; offset <= data.DAY_LENGTH - 60; offset += 60) {
      var option = document.createElement('option');
      option.value = String(offset);
      option.textContent = data.minutesToLabel(offset);
      customChoiceStart.appendChild(option);
    }
    customChoiceStart.value = String(selected);
  }

  function fillCustomEnd(start, selected) {
    customChoiceEnd.innerHTML = '';
    for (var offset = start + 60; offset <= data.DAY_LENGTH; offset += 60) {
      var option = document.createElement('option');
      option.value = String(offset);
      option.textContent = endOptionLabel(offset);
      customChoiceEnd.appendChild(option);
    }
    if (Number(selected) <= start) selected = Math.min(start + 60, data.DAY_LENGTH);
    customChoiceEnd.value = String(selected);
  }

  function customTimes() {
    if (customChoiceAllDay.checked) return { start: 0, end: data.NIGHT_AFTER };
    return { start: Number(customChoiceStart.value), end: Number(customChoiceEnd.value) };
  }

  function showCustomError(message) {
    customChoiceError.textContent = message || '';
    customChoiceError.hidden = !message;
  }

  function closeCustomChoice() {
    if (!customChoice) return;
    customChoice.hidden = true;
    menuTarget = null;
    showCustomError('');
  }

  function showCustomChoice() {
    if (!menuTarget || view !== 'production' || !customChoice) return;
    var start = menuTarget.hour * 60;
    var line = categoryLabel(menuTarget.category).toUpperCase();
    customChoiceLane.textContent = weekHeading(menuTarget.week) + ' · ' + dayLabel(menuTarget.day) + ' · ' + line;
    customChoiceText.value = '';
    customChoiceAllDay.checked = false;
    customChoiceStart.disabled = false;
    customChoiceEnd.disabled = false;
    fillCustomStart(start);
    fillCustomEnd(start, start + 60);
    showCustomError('');
    scheduleMenu.hidden = true;
    customChoice.hidden = false;
    customChoiceText.focus();
  }

  function addCustomBlock(spanAll) {
    var target = menuTarget;
    var text = String(customChoiceText.value || '').trim();
    if (!text) {
      showCustomError('Please enter custom text.');
      customChoiceText.focus();
      return;
    }
    var times = customTimes();
    if (!(times.end > times.start)) {
      showCustomError('Choose a finish time after the start.');
      return;
    }
    closeCustomChoice();
    if (!target || view !== 'production') return;
    var category = target.category;
    var laneSpan = 1;
    if (spanAll) {
      category = data.CATEGORIES[0].id;
      laneSpan = data.CATEGORIES.length;
    }
    var created = data.addBlock({
      day: target.day,
      category: category,
      laneSpan: laneSpan,
      startOffset: times.start,
      endOffset: times.end,
      freeText: text,
      backgroundColour: data.CUSTOM_COLOUR,
      schedule: 'production',
      blockType: 'custom',
      weekCommencing: target.week
    });
    if (!created) return;
    attachBlock(created);
    data.persist('block');
    releaseNight(created.weekCommencing);
    paintSaturday(boardFor(created.weekCommencing));
  }

  scheduleMenuCip.addEventListener('click', showCipChoice);
  scheduleMenuCustom.addEventListener('click', showCustomChoice);
  scheduleMenuLine.addEventListener('click', function () { addCipBlock(false); });
  scheduleMenuAll.addEventListener('click', function () { addCipBlock(true); });
  cipChoiceCancel.addEventListener('click', closeCipChoice);
  cipTypeCancel.addEventListener('click', closeCipType);
  cipTypeAcid.addEventListener('click', function () { finishCip('Acid Wash'); });
  cipTypeCaustic.addEventListener('click', function () { finishCip('Caustic'); });
  cipType.addEventListener('pointerdown', function (event) {
    if (event.target === cipType) closeCipType();
  });
  customChoiceCancel.addEventListener('click', closeCustomChoice);
  customChoiceLine.addEventListener('click', function () { addCustomBlock(false); });
  customChoiceAll.addEventListener('click', function () { addCustomBlock(true); });
  customChoiceAllDay.addEventListener('change', function () {
    var on = customChoiceAllDay.checked;
    customChoiceStart.disabled = on;
    customChoiceEnd.disabled = on;
    if (on) {
      fillCustomStart(0);
      fillCustomEnd(0, data.NIGHT_AFTER);
      return;
    }
    var start = menuTarget ? menuTarget.hour * 60 : 0;
    fillCustomStart(start);
    fillCustomEnd(start, start + 60);
  });
  customChoiceStart.addEventListener('change', function () {
    if (customChoiceAllDay.checked) return;
    var start = Number(customChoiceStart.value);
    var end = Number(customChoiceEnd.value);
    fillCustomEnd(start, end);
  });
  customChoiceText.addEventListener('input', function () {
    if (String(customChoiceText.value || '').trim()) showCustomError('');
  });
  customChoice.addEventListener('pointerdown', function (event) {
    if (event.target === customChoice) closeCustomChoice();
  });
  cipChoice.addEventListener('pointerdown', function (event) {
    if (event.target === cipChoice) closeCipChoice();
  });
  document.addEventListener('pointerdown', function (event) {
    if (scheduleMenu.hidden || scheduleMenu.contains(event.target)) return;
    closeScheduleMenu();
  });
  scroll.addEventListener('scroll', closeScheduleMenu);
  window.addEventListener('resize', closeScheduleMenu);

  document.addEventListener('pointerdown', onPointerDown, true);
  document.addEventListener('click', function (event) {
    if (event.button !== 0) return;
    if (skipClick || gestureHandled) {
      skipClick = false;
      return;
    }
    if (drag) {
      if (!drag.moved) endPointer({ pointerId: drag.pointerId, pointerType: 'mouse', clientX: event.clientX, clientY: event.clientY }, true);
      return;
    }
    if (event.target.closest && event.target.closest('.sch-day-note, .sch-modal, .sch-context, .prod-handle')) return;
    navigating = false;
    var blockNode = event.target.closest && event.target.closest('.prod-block');
    var lane = event.target.closest && event.target.closest('.sch-lane');
    var spanHost = blockNode && blockNode.closest('.sch-cip-span');
    if (!lane && spanHost) {
      lane = laneMap[laneKey(spanHost.dataset.week, spanHost.dataset.day, spanHost.dataset.category)];
    }
    if (!lane || !scroll.contains(lane)) return;
    if (blockNode) openEditor(blockNode.dataset.id, 'edit');
    else openCreate(lane.dataset.day, lane.dataset.category, hourAt(lane, event.clientY), lane.dataset.week);
  });
  document.addEventListener('pointerup', onPointerUp, true);
  document.addEventListener('pointercancel', onPointerCancel, true);
  document.addEventListener('mouseup', onMouseUp, true);
  renderLegend();
  bindMeta();
  bindEditor();
  bindScheduleStatus();
  var opening = data.productionInfo(data.mondayISO(new Date()));
  showYear(opening.year, opening.weekCommencing, false);
  products.load().catch(function () { /* status already reported */ });
})();
