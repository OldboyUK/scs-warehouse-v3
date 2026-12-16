/*
 * Schedule data.
 * The database is the source of truth. This file keeps the working copy for
 * the screen, sends each change to the schedule functions, and keeps a local
 * recovery copy only when a change has not reached the server yet.
 *
 * Stored block shape:
 *   id, weekCommencing, day, category, startTime, endTime, schedule,
 *   customer, product, liquidCode, packingFormat, freeText, volume, backgroundColour, version
 * weekCommencing is the Monday of the production week, "YYYY-MM-DD".
 */
(function (root) {
  var STORAGE_KEY = 'scs_schedule_v1';
  var DAY_LENGTH = 24 * 60;
  var DAY_START = 5 * 60;
  var DEFAULT_COLOUR = '#ff0000';
  var CIP_COLOUR = '#a4c2f4';
  var CUSTOM_COLOUR = '#f6b26b';

  var DAYS = [
    { id: 'monday', label: 'Monday' },
    { id: 'tuesday', label: 'Tuesday' },
    { id: 'wednesday', label: 'Wednesday' },
    { id: 'thursday', label: 'Thursday' },
    { id: 'friday', label: 'Friday' },
    { id: 'saturday', label: 'Saturday' }
  ];

  var CATEGORIES = [
    { id: 'bottles', label: 'Bottles' },
    { id: 'keg', label: 'Keg' },
    { id: 'owk', label: 'OWK' },
    { id: 'bibs', label: 'Bibs & Pouches' },
    { id: 'bulk', label: 'Bulk' }
  ];

  var BLENDING_CATEGORIES = [
    { id: 'base_in', label: 'BASE IN' },
    { id: 'filtering', label: 'FILTERING 1' },
    { id: 'filtering_2', label: 'FILTERING 2' },
    { id: 'blending', label: 'BLENDING' },
    { id: 'bulk_out', label: 'BULK OUT' }
  ];

  var APPOINTMENT_CATEGORIES = [
    { id: 'scs', label: 'SCS' },
    { id: 'management', label: 'Management' },
    { id: 'qc_blending', label: 'QC / Blending' },
    { id: 'warehouse_logistics', label: 'Warehouse / Logistics' },
    { id: 'engineering', label: 'Engineering' }
  ];

  var STATUSES = [
    { colour: '#ff0000', label: 'PRODUCTION SPACE SCHEDULED BUT NOT CONFIRMED' },
    { colour: '#ff9900', label: 'PRODUCTION APPROVAL DOCUMENT SENT TO CUSTOMER' },
    { colour: '#fff2cc', label: 'ALL PRODUCTION PAPERWORK PRODUCED & PRINTED & STOCK DEDUCTED' },
    { colour: '#9fc5e8', label: 'BLENDING / RUN REPORT COMPLETE' },
    { colour: '#c27ba0', label: 'STOCK COUNT COMPLETE & PASSED TO OFFICE FOR INVOICING' },
    { colour: '#b7b7b7', label: 'INVOICED' },
    { colour: '#93c47d', label: 'INVOICE PAID / RELEASE' },
    { colour: '#ffff00', label: 'STOCK COLLECTED' },
    { colour: '#00ffff', label: 'ONBOARDING' },
    { colour: '#ff00ff', label: 'REPACKAGING REQUIRED' }
  ];

  var COLOURS = STATUSES.map(function (status) { return status.colour; });

  var dayIds = {};
  var categoryIds = {};
  var blendingIds = {};
  var appointmentIds = {};
  DAYS.forEach(function (day) { dayIds[day.id] = day; });
  CATEGORIES.forEach(function (category) { categoryIds[category.id] = category; });
  BLENDING_CATEGORIES.forEach(function (category) { blendingIds[category.id] = category; });
  APPOINTMENT_CATEGORIES.forEach(function (category) { appointmentIds[category.id] = category; });

  function storage() {
    try {
      if (typeof localStorage === 'undefined' || !localStorage) return null;
      return localStorage;
    } catch (err) {
      return null;
    }
  }

  function pad(value) {
    return (value < 10 ? '0' : '') + value;
  }

  function newId() {
    if (root.crypto && typeof root.crypto.randomUUID === 'function') {
      return root.crypto.randomUUID();
    }
    return 'b_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }

  function dateISO(from) {
    var date = new Date(from.getFullYear(), from.getMonth(), from.getDate());
    return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
  }

  function addDaysISO(iso, days) {
    var date = parseISODate(iso);
    if (!date || !Number.isInteger(days)) return '';
    date.setDate(date.getDate() + days);
    return dateISO(date);
  }

  function dayIndex(id) {
    for (var i = 0; i < DAYS.length; i++) {
      if (DAYS[i].id === id) return i;
    }
    return -1;
  }

  function blockDate(weekCommencing, day) {
    var monday = canonicalWeek(weekCommencing);
    var index = dayIndex(day);
    if (!monday || index < 0) return '';
    return addDaysISO(monday, index);
  }

  // Dates of one production run, including the first day, stepping by whole
  // weeks. The cut-off date is inclusive. Returns null when the series would
  // be too long to save in one go.
  function recurrenceDates(firstDate, intervalWeeks, untilDate) {
    var first = parseISODate(firstDate);
    var until = parseISODate(untilDate);
    var interval = Number(intervalWeeks);
    if (!first || !until || !Number.isInteger(interval) || interval < 1 || interval > 20) return null;
    var cursor = dateISO(first);
    var untilISO = dateISO(until);
    var dates = [];
    while (cursor && cursor <= untilISO) {
      dates.push(cursor);
      if (dates.length > 260) return null;
      cursor = addDaysISO(cursor, interval * 7);
    }
    return dates;
  }

  function daysBetween(startISO, endISO) {
    var start = parseISODate(startISO);
    var end = parseISODate(endISO);
    if (!start || !end) return null;
    var ms = Date.UTC(end.getFullYear(), end.getMonth(), end.getDate()) -
      Date.UTC(start.getFullYear(), start.getMonth(), start.getDate());
    return Math.round(ms / 86400000);
  }

  function dayIdFor(iso) {
    var date = parseISODate(iso);
    if (!date || date.getDay() === 0) return '';
    return DAYS[date.getDay() - 1].id;
  }

  // A blank end date means the booking finishes on its start day.
  function storedEndDate(input, weekCommencing, day, schedule, blockType) {
    if (schedule && schedule !== 'production') return '';
    if (blockType === 'cip' || blockType === 'custom') return '';
    var start = blockDate(weekCommencing, day);
    var raw = input && typeof input.endDate === 'string' ? input.endDate.trim() : '';
    var parsed = parseISODate(raw);
    if (!start || !parsed) return '';
    var end = dateISO(parsed);
    if (end <= start || parsed.getDay() === 0) return '';
    var span = daysBetween(start, end);
    if (span == null || span > 28) return '';
    return end;
  }

  // Two or more daily periods replace a continuous end date.
  // An empty result means the booking still uses its single start and end.
  // Null means the periods are not valid.
  function storedPeriods(input, schedule, blockType) {
    if (schedule && schedule !== 'production') return [];
    if (blockType === 'cip' || blockType === 'custom') return [];
    var raw = input && Array.isArray(input.periods) ? input.periods : [];
    if (raw.length < 2) return [];
    if (raw.length > 14) return null;
    var seenDate = {};
    var seenId = {};
    var periods = [];
    var i;
    for (i = 0; i < raw.length; i++) {
      var item = raw[i] || {};
      var parsed = parseISODate(item.date || item.periodDate);
      if (!parsed || !dayIdFor(dateISO(parsed))) return null;
      var date = dateISO(parsed);
      if (seenDate[date]) return null;
      seenDate[date] = true;
      var start = item.startOffset != null ? Number(item.startOffset) : clockToOffset(item.startTime, false);
      var end = item.endOffset != null ? Number(item.endOffset) : clockToOffset(item.endTime, true);
      if (!validOffsets(start, end)) return null;
      var id = String(item.id || '');
      if (!/^[A-Za-z0-9_-]{8,80}$/.test(id) || seenId[id]) id = newId();
      seenId[id] = true;
      periods.push({
        id: id,
        date: date,
        startTime: offsetToClock(start),
        endTime: offsetToClock(end)
      });
    }
    periods.sort(function (a, b) { return a.date < b.date ? -1 : (a.date > b.date ? 1 : 0); });
    var span = daysBetween(periods[0].date, periods[periods.length - 1].date);
    if (span == null || span > 42) return null;
    return periods;
  }

  function shiftPeriods(periods, days) {
    var stored = storedPeriods({ periods: periods, schedule: 'production', blockType: 'booking' }, 'production', 'booking');
    if (!stored || !stored.length || !Number.isInteger(days)) return [];
    return stored.map(function (period) {
      return {
        id: newId(),
        date: addDaysISO(period.date, days),
        startTime: period.startTime,
        endTime: period.endTime
      };
    });
  }

  function anchorFromPeriods(periods) {
    var first = periods[0];
    var date = parseISODate(first.date);
    return {
      weekCommencing: mondayISO(date),
      day: dayIdFor(first.date),
      startTime: first.startTime,
      endTime: first.endTime,
      startOffset: clockToOffset(first.startTime, false),
      endOffset: clockToOffset(first.endTime, true)
    };
  }

  function periodSignature(periods) {
    return copyPeriods(periods).map(function (period) {
      return [period.id, period.date, period.startTime, period.endTime].join('|');
    }).join(';');
  }

  function copyPeriods(periods) {
    return (periods || []).map(function (period) {
      return {
        id: period.id,
        date: period.date,
        startTime: period.startTime,
        endTime: period.endTime
      };
    });
  }

  function blockSegments(block) {
    if (!block) return [];
    var startOffset = block.startOffset != null ? block.startOffset : clockToOffset(block.startTime, false);
    var endOffset = block.endOffset != null ? block.endOffset : clockToOffset(block.endTime, true);
    var periodList = Array.isArray(block.periods) ? block.periods : [];
    if (periodList.length >= 2) {
      var stored = storedPeriods(block, block.schedule, block.blockType);
      if (stored && stored.length >= 2) {
        return stored.map(function (period, index) {
          var date = parseISODate(period.date);
          return {
            weekCommencing: mondayISO(date),
            day: dayIdFor(period.date),
            startOffset: clockToOffset(period.startTime, false),
            endOffset: clockToOffset(period.endTime, true),
            role: 'period',
            periodId: period.id,
            periodDate: period.date,
            periodIndex: index,
            periodCount: stored.length
          };
        });
      }
    }
    var startDate = blockDate(block.weekCommencing, block.day);
    var endDate = storedEndDate(block, block.weekCommencing, block.day, block.schedule, block.blockType);
    if (!startDate || startOffset == null || endOffset == null) return [];
    if (!endDate) {
      return [{
        weekCommencing: block.weekCommencing,
        day: block.day,
        startOffset: startOffset,
        endOffset: endOffset,
        role: 'only'
      }];
    }
    var segments = [];
    var cursor = startDate;
    var guard = 0;
    while (cursor && cursor <= endDate && guard < 40) {
      guard += 1;
      var date = parseISODate(cursor);
      if (date && date.getDay() !== 0) {
        var start = cursor === startDate ? startOffset : 0;
        var finish = cursor === endDate ? endOffset : DAY_LENGTH;
        var role = cursor === startDate ? 'first' : (cursor === endDate ? 'last' : 'middle');
        if (finish > start) {
          segments.push({
            weekCommencing: mondayISO(date),
            day: dayIdFor(cursor),
            startOffset: start,
            endOffset: finish,
            role: role
          });
        }
      }
      cursor = addDaysISO(cursor, 1);
    }
    return segments;
  }

  function blockWeeks(block) {
    var seen = {};
    var weeks = [];
    blockSegments(block).forEach(function (segment) {
      if (!segment.weekCommencing || seen[segment.weekCommencing]) return;
      seen[segment.weekCommencing] = true;
      weeks.push(segment.weekCommencing);
    });
    return weeks;
  }

  function bookingNeedsNight(block, week) {
    var segments = blockSegments(block);
    if (block && block.periods && block.periods.length >= 2) {
      for (var i = 0; i < segments.length; i++) {
        if (week && segments[i].weekCommencing !== week) continue;
        if (needsNight(segments[i].endOffset)) return true;
      }
      return false;
    }
    if (segments.length !== 1 || segments[0].role !== 'only') return false;
    if (week && segments[0].weekCommencing !== week) return false;
    return needsNight(segments[0].endOffset);
  }

  function mondayISO(from) {
    var date = new Date(from.getFullYear(), from.getMonth(), from.getDate());
    var weekday = date.getDay();
    var shift = weekday === 0 ? -6 : 1 - weekday;
    date.setDate(date.getDate() + shift);
    return dateISO(date);
  }

  function parseISODate(value) {
    var match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
    if (!match) return null;
    var year = Number(match[1]);
    var month = Number(match[2]);
    var day = Number(match[3]);
    var date = new Date(year, month - 1, day);
    if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
    return date;
  }

  function canonicalWeek(value) {
    var date = parseISODate(value);
    return date ? mondayISO(date) : '';
  }

  function weekdayMonday(date) {
    var day = date.getDay();
    return day === 0 ? 7 : day;
  }

  // ISO 8601: Monday–Sunday, and week 1 is the week containing 4 January.
  // The Thursday of a week decides its ISO week-year, so late December can
  // belong to week 1 of the next year and early January can belong to week
  // 52 or 53 of the previous year.
  function isoWeekOneMonday(year) {
    var jan4 = new Date(year, 0, 4);
    return new Date(year, 0, 4 - (weekdayMonday(jan4) - 1));
  }

  function isoWeekParts(date) {
    var local = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    var thursday = new Date(local.getFullYear(), local.getMonth(), local.getDate() + (4 - weekdayMonday(local)));
    var isoYear = thursday.getFullYear();
    var start = isoWeekOneMonday(isoYear);
    var diff = Math.round((thursday.getTime() - start.getTime()) / 86400000);
    return { year: isoYear, week: Math.floor(diff / 7) + 1 };
  }

  function weekNumber(date) {
    return isoWeekParts(date).week;
  }

  function productionInfo(iso) {
    var monday = parseISODate(canonicalWeek(iso) || iso);
    if (!monday) return null;
    var parts = isoWeekParts(monday);
    var weekCommencing = mondayISO(monday);
    return {
      year: parts.year,
      week: parts.week,
      weekCommencing: weekCommencing,
      suffix: runSuffixFor(weekCommencing)
    };
  }

  function productionWeeks(year) {
    var start = isoWeekOneMonday(year);
    var next = isoWeekOneMonday(year + 1);
    var count = Math.round((next.getTime() - start.getTime()) / 86400000 / 7);
    var weeks = [];
    for (var index = 0; index < count; index++) {
      var monday = new Date(start.getFullYear(), start.getMonth(), start.getDate() + (index * 7));
      var info = productionInfo(mondayISO(monday));
      if (info && info.year === year) weeks.push(info);
    }
    return weeks;
  }

  // Last digit of the ISO week-year, then the ISO week number.
  // Week 01 of 2027 is 701. Week 53 of 2026 is 653.
  function runSuffixFor(iso) {
    var monday = parseISODate(canonicalWeek(iso) || iso);
    if (!monday) return '';
    var parts = isoWeekParts(monday);
    return String(parts.year).slice(-1) + (parts.week < 10 ? '0' : '') + parts.week;
  }

  function blankState() {
    var week = mondayISO(new Date());
    return {
      version: 1,
      runSuffix: runSuffixFor(week),
      weekCommencing: week,
      notes: '',
      dayNotes: {},
      nightShift: {},
      saturday: {},
      weekVersions: {},
      blendingNight: {},
      blendingSaturday: {},
      blendingWeekVersions: {},
      appointmentNight: {},
      appointmentSaturday: {},
      appointmentWeekVersions: {},
      loadedYear: null,
      blocks: []
    };
  }

  // 20:00 on the working day. The day opens at 05:00, and overtime still
  // begins after 20:00. It now closes at 05:00 the next morning.
  var NIGHT_AFTER = 15 * 60;
  var DAY_HOURS = NIGHT_AFTER / 60;

  function needsNight(endOffset) {
    return endOffset > NIGHT_AFTER;
  }

  function cleanNightShift(raw) {
    var saved = {};
    if (!raw || typeof raw !== 'object') return saved;
    Object.keys(raw).forEach(function (key) {
      var monday = canonicalWeek(key);
      if (monday && raw[key] === true) saved[monday] = true;
    });
    return saved;
  }

  var DAY_NOTE_MAX = 2000;

  function cleanDayNotes(raw) {
    var notes = {};
    if (!raw || typeof raw !== 'object') return notes;
    Object.keys(raw).forEach(function (key) {
      if (!parseISODate(key)) return;
      var item = raw[key];
      if (!item || typeof item !== 'object') return;
      var important = typeof item.important === 'string' ? item.important.slice(0, DAY_NOTE_MAX) : '';
      var absence = typeof item.absence === 'string' ? item.absence.slice(0, DAY_NOTE_MAX) : '';
      if (!important && !absence) return;
      notes[key] = { important: important, absence: absence };
    });
    return notes;
  }

  function copyDayNotes() {
    var copy = {};
    Object.keys(state.dayNotes).forEach(function (key) {
      copy[key] = {
        important: state.dayNotes[key].important,
        absence: state.dayNotes[key].absence,
        version: state.dayNotes[key].version || 0
      };
    });
    return copy;
  }

  function clockToOffset(time, isEnd) {
    var match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(time || ''));
    if (!match) return null;
    var minutes = Number(match[1]) * 60 + Number(match[2]);
    if (minutes % 60 !== 0) return null;
    var offset = (minutes - DAY_START + DAY_LENGTH) % DAY_LENGTH;
    if (isEnd && offset === 0) offset = DAY_LENGTH;
    return offset;
  }

  function offsetToClock(offset) {
    var clock = (DAY_START + offset) % DAY_LENGTH;
    return pad(Math.floor(clock / 60)) + ':' + pad(clock % 60);
  }

  function minutesToLabel(offset) {
    return offsetToClock(offset);
  }

  function validOffsets(start, end) {
    return Number.isInteger(start) && Number.isInteger(end) &&
      start >= 0 && start <= DAY_LENGTH - 60 &&
      end >= 60 && end <= DAY_LENGTH &&
      start % 60 === 0 && end % 60 === 0 &&
      end - start >= 60;
  }

  function validClock(offset, isEnd) {
    if (!Number.isInteger(offset) || offset % 60 !== 0) return false;
    if (isEnd) return offset >= 60 && offset <= DAY_LENGTH;
    return offset >= 0 && offset <= DAY_LENGTH - 60;
  }

  function offsetsFit(start, end, endDate) {
    if (endDate) return validClock(start, false) && validClock(end, true);
    return validOffsets(start, end);
  }

  function channel(pair) {
    var value = parseInt(pair, 16) / 255;
    if (value <= 0.04045) return value / 12.92;
    return Math.pow((value + 0.055) / 1.055, 2.4);
  }

  function textColour(hex) {
    var colour = String(hex || '').replace('#', '');
    if (!/^[0-9a-fA-F]{6}$/.test(colour)) return '#111111';
    var luminance = 0.2126 * channel(colour.slice(0, 2)) +
      0.7152 * channel(colour.slice(2, 4)) +
      0.0722 * channel(colour.slice(4, 6));
    var onBlack = (luminance + 0.05) / 0.05;
    var onWhite = 1.05 / (luminance + 0.05);
    return onBlack >= onWhite ? '#111111' : '#ffffff';
  }

  function normaliseColour(value) {
    var colour = String(value || '').toLowerCase();
    return COLOURS.indexOf(colour) !== -1 ? colour : DEFAULT_COLOUR;
  }

  function statusLabel(colour) {
    var key = String(colour || '').toLowerCase();
    for (var i = 0; i < STATUSES.length; i++) {
      if (STATUSES[i].colour === key) return STATUSES[i].label;
    }
    return '';
  }

  function cleanLine(value, max) {
    return typeof value === 'string' ? value.trim().slice(0, max || 500) : '';
  }

  function storedVolume(value) {
    if (value == null || value === '') return null;
    var number = typeof value === 'number' ? value : Number(String(value).trim());
    if (!isFinite(number)) return null;
    return number;
  }

  function formatVolume(volume) {
    var value = Number(volume);
    if (!isFinite(value)) return '';
    return value.toLocaleString('en-GB', { maximumFractionDigits: 4, useGrouping: true }) + ' L';
  }

  function blockKind(value) {
    if (value === 'cip' || value === 'custom') return value;
    return 'booking';
  }

  function laneBlockType(value, schedule) {
    var kind = blockKind(value);
    if (kind !== 'booking' && schedule !== 'production') return '';
    return kind;
  }

  function cleanLaneSpan(category, span, blockType) {
    if (blockType !== 'cip' && blockType !== 'custom') return 1;
    var index = -1;
    for (var i = 0; i < CATEGORIES.length; i++) {
      if (CATEGORIES[i].id === category) index = i;
    }
    if (index < 0) return 1;
    var count = Math.round(Number(span));
    if (!isFinite(count) || count < 1) count = 1;
    if (index + count > CATEGORIES.length) count = CATEGORIES.length - index;
    return count;
  }

  function cipKind(value) {
    var text = cleanLine(value, 40);
    return text === 'Acid Wash' || text === 'Caustic' ? text : '';
  }

  function displayText(block) {
    if (block.blockType === 'cip') return block.freeText ? block.freeText + ' CIP' : 'CIP';
    if (block.blockType === 'custom') return block.freeText || 'Custom';
    if (block.schedule === 'appointments') return block.freeText || '';
    var detail = block.schedule === 'blending' ? '' : block.packingFormat;
    var structured = block.customer || block.product || block.liquidCode ||
      detail || block.volume != null;
    if (!structured) return block.legacyText || '';
    var lines = [block.customer, block.product, block.liquidCode, detail];
    if (block.volume != null) lines.push(formatVolume(block.volume));
    return lines.filter(function (line) { return String(line || '').trim(); }).join('\n');
  }

  function present(block) {
    return {
      id: block.id,
      weekCommencing: block.weekCommencing,
      day: block.day,
      category: block.category,
      startTime: block.startTime,
      endTime: block.endTime,
      startOffset: clockToOffset(block.startTime, false),
      endOffset: clockToOffset(block.endTime, true),
      customer: block.customer,
      product: block.product,
      liquidCode: block.liquidCode,
      packingFormat: block.packingFormat,
      freeText: block.freeText || '',
      volume: block.volume,
      legacyText: block.legacyText,
      schedule: scheduleKind(block.schedule),
      blockType: blockKind(block.blockType),
      laneSpan: cleanLaneSpan(block.category, block.laneSpan, block.blockType),
      endDate: block.endDate || '',
      periods: copyPeriods(block.periods),
      text: displayText(block),
      backgroundColour: block.blockType === 'cip' ? CIP_COLOUR : (block.blockType === 'custom' ? CUSTOM_COLOUR : block.backgroundColour),
      version: block.version || 0
    };
  }

  function normaliseBlock(item, seen, fallbackWeek) {
    if (!item || typeof item !== 'object') return null;
    var schedule = scheduleKind(item.schedule);
    var allowed = categoriesFor(schedule);
    var blockType = laneBlockType(item.blockType, schedule);
    if (!blockType) return null;
    var periods = storedPeriods(item, schedule, blockType);
    if (periods === null) return null;
    var day = item.day;
    var start = clockToOffset(item.startTime, false);
    var end = clockToOffset(item.endTime, true);
    var week = canonicalWeek(item.weekCommencing) || fallbackWeek || mondayISO(new Date());
    if (periods.length >= 2) {
      var anchor = anchorFromPeriods(periods);
      day = anchor.day;
      week = anchor.weekCommencing;
      start = anchor.startOffset;
      end = anchor.endOffset;
    }
    if (!dayIds[day] || !allowed[item.category]) return null;
    var endDate = periods.length >= 2 ? '' : storedEndDate(item, week, day, schedule, blockType);
    if (!offsetsFit(start, end, endDate)) return null;
    var id = String(item.id || '');
    if (!/^[A-Za-z0-9_-]{8,80}$/.test(id) || seen[id]) id = newId();
    seen[id] = true;
    var special = blockType === 'cip' || blockType === 'custom';
    var customer = schedule === 'appointments' || special ? '' : (cleanLine(item.customer, 500) || cleanLine(item.companyName, 500));
    var product = schedule === 'appointments' || special ? '' : (cleanLine(item.product, 500) || cleanLine(item.productName, 500));
    var liquidCode = schedule === 'appointments' || special ? '' : cleanLine(item.liquidCode, 80);
    var packingFormat = schedule === 'production' && !special ? cleanLine(item.packingFormat, 200) : '';
    var freeText = blockType === 'custom' ? cleanLine(item.freeText, 2000) : (blockType === 'cip' ? cipKind(item.freeText) : (schedule === 'production' || special ? '' : cleanLine(item.freeText, 2000)));
    var volume = schedule === 'appointments' || special ? null : storedVolume(item.volume);
    var structured = customer || product || liquidCode || packingFormat || freeText || volume != null;
    var legacyText = '';
    if (schedule !== 'appointments' && !structured) {
      if (typeof item.legacyText === 'string') legacyText = item.legacyText.slice(0, 2000);
      else if (typeof item.text === 'string') legacyText = item.text.slice(0, 2000);
    }
    return {
      id: id,
      weekCommencing: week,
      day: day,
      category: item.category,
      startTime: offsetToClock(start),
      endTime: offsetToClock(end),
      customer: customer,
      product: product,
      liquidCode: liquidCode,
      packingFormat: packingFormat,
      freeText: freeText,
      volume: volume,
      legacyText: special ? '' : legacyText,
      schedule: schedule,
      blockType: blockType,
      laneSpan: cleanLaneSpan(item.category, item.laneSpan, blockType),
      endDate: endDate,
      periods: periods,
      backgroundColour: blockType === 'cip' ? CIP_COLOUR : (blockType === 'custom' ? CUSTOM_COLOUR : normaliseColour(item.backgroundColour)),
      version: Number(item.version) || 0
    };
  }

  function load() {
    return blankState();
  }

  var state = load();

  function persist(scope) {
    return queueSync(scope || 'block') || Promise.resolve();
  }

  function noteUnsaved(detail) {
    if (!isDirty()) return;
    setStatus(pendingStatus(), detail);
    writeCache(state.loadedYear);
  }

  function getState() {
    return {
      version: state.version,
      runSuffix: runSuffixFor(state.weekCommencing),
      weekCommencing: state.weekCommencing,
      notes: state.notes,
      dayNotes: copyDayNotes(),
      nightShift: Object.assign({}, state.nightShift),
      saturday: Object.assign({}, state.saturday),
      blocks: state.blocks.map(present)
    };
  }

  function getBlock(id) {
    for (var i = 0; i < state.blocks.length; i++) {
      if (state.blocks[i].id === id) return present(state.blocks[i]);
    }
    return null;
  }

  function setMeta(patch) {
    if (!patch) return getState();
    if (patch.notes !== undefined) state.notes = String(patch.notes).slice(0, 4000);
    if (patch.weekCommencing !== undefined) {
      var monday = canonicalWeek(patch.weekCommencing);
      if (monday) {
        state.weekCommencing = monday;
        state.runSuffix = runSuffixFor(monday);
      }
    }
    return getState();
  }

  function scheduleKind(value) {
    if (value === 'blending' || value === 'appointments') return value;
    return 'production';
  }

  function categoriesFor(schedule) {
    if (schedule === 'blending') return blendingIds;
    if (schedule === 'appointments') return appointmentIds;
    return categoryIds;
  }

  function weekBag(schedule) {
    var kind = scheduleKind(schedule);
    if (kind === 'blending') {
      return {
        night: state.blendingNight,
        saturday: state.blendingSaturday,
        versions: state.blendingWeekVersions
      };
    }
    if (kind === 'appointments') {
      return {
        night: state.appointmentNight,
        saturday: state.appointmentSaturday,
        versions: state.appointmentWeekVersions
      };
    }
    return {
      night: state.nightShift,
      saturday: state.saturday,
      versions: state.weekVersions
    };
  }

  function weekSnapKey(schedule, week) {
    var kind = scheduleKind(schedule);
    if (kind === 'production') return week;
    return kind + '|' + week;
  }

  function isNightManual(week, schedule) {
    var monday = canonicalWeek(week);
    return !!(monday && weekBag(schedule).night[monday]);
  }

  function setNightManual(week, on, schedule) {
    var monday = canonicalWeek(week);
    if (!monday) return false;
    var bag = weekBag(schedule);
    if (on) bag.night[monday] = true;
    else delete bag.night[monday];
    return true;
  }

  function isSaturdayRunning(week, schedule) {
    var monday = canonicalWeek(week);
    return !!(monday && weekBag(schedule).saturday[monday]);
  }

  function setSaturdayRunning(week, on, schedule) {
    var monday = canonicalWeek(week);
    if (!monday) return false;
    var bag = weekBag(schedule);
    if (on) bag.saturday[monday] = true;
    else delete bag.saturday[monday];
    return true;
  }

  function setDayNote(date, field, value) {
    if (!parseISODate(date) || (field !== 'important' && field !== 'absence')) return null;
    var text = String(value == null ? '' : value).slice(0, DAY_NOTE_MAX);
    var current = state.dayNotes[date] || { important: '', absence: '', version: 0 };
    var next = {
      important: field === 'important' ? text : current.important,
      absence: field === 'absence' ? text : current.absence,
      version: current.version || 0
    };
    if (!next.important && !next.absence) delete state.dayNotes[date];
    else state.dayNotes[date] = next;
    return { date: date, important: next.important, absence: next.absence };
  }

  function addBlock(input) {
    input = input || {};
    var schedule = scheduleKind(input.schedule);
    var allowed = categoriesFor(schedule);
    var blockType = laneBlockType(input.blockType, schedule);
    if (!blockType) return null;
    var periods = storedPeriods(input, schedule, blockType);
    if (periods === null) return null;
    var day = input.day;
    var week = canonicalWeek(input.weekCommencing) || state.weekCommencing;
    var startOffset = input.startOffset;
    var endOffset = input.endOffset;
    if (periods.length >= 2) {
      var anchor = anchorFromPeriods(periods);
      day = anchor.day;
      week = anchor.weekCommencing;
      startOffset = anchor.startOffset;
      endOffset = anchor.endOffset;
    }
    if (!dayIds[day] || !allowed[input.category]) return null;
    var special = blockType === 'cip' || blockType === 'custom';
    var endDate = periods.length >= 2 ? '' : storedEndDate(input, week, day, schedule, blockType);
    if (!offsetsFit(startOffset, endOffset, endDate)) return null;
    var block = {
      id: newId(),
      weekCommencing: week,
      day: day,
      category: input.category,
      startTime: offsetToClock(startOffset),
      endTime: offsetToClock(endOffset),
      customer: schedule === 'appointments' || special ? '' : cleanLine(input.customer, 500),
      product: schedule === 'appointments' || special ? '' : cleanLine(input.product, 500),
      liquidCode: schedule === 'appointments' || special ? '' : cleanLine(input.liquidCode, 80),
      packingFormat: schedule === 'production' && !special ? cleanLine(input.packingFormat, 200) : '',
      freeText: blockType === 'custom' ? cleanLine(input.freeText, 2000) : (blockType === 'cip' ? cipKind(input.freeText) : (schedule === 'production' || special ? '' : cleanLine(input.freeText, 2000))),
      volume: schedule === 'appointments' || special ? null : storedVolume(input.volume),
      legacyText: '',
      backgroundColour: blockType === 'cip' ? CIP_COLOUR : (blockType === 'custom' ? CUSTOM_COLOUR : normaliseColour(input.backgroundColour)),
      schedule: schedule,
      blockType: blockType,
      laneSpan: cleanLaneSpan(input.category, special ? input.laneSpan : 1, blockType),
      endDate: endDate,
      periods: periods,
      version: 0
    };
    state.blocks.push(block);
    return present(block);
  }

  function updateBlock(id, patch) {
    var block = null;
    for (var i = 0; i < state.blocks.length; i++) {
      if (state.blocks[i].id === id) block = state.blocks[i];
    }
    if (!block || !patch) return null;
    if (patch.customer !== undefined) block.customer = cleanLine(patch.customer, 500);
    if (patch.product !== undefined) block.product = cleanLine(patch.product, 500);
    if (patch.liquidCode !== undefined) block.liquidCode = cleanLine(patch.liquidCode, 80);
    if (patch.packingFormat !== undefined && block.schedule === 'production') block.packingFormat = cleanLine(patch.packingFormat, 200);
    if (patch.freeText !== undefined && block.schedule !== 'production') block.freeText = cleanLine(patch.freeText, 2000);
    if (patch.volume !== undefined && block.schedule !== 'appointments') block.volume = storedVolume(patch.volume);
    if (block.schedule === 'appointments' || block.blockType === 'cip' || block.blockType === 'custom') {
      block.customer = '';
      block.product = '';
      block.liquidCode = '';
      block.packingFormat = '';
      if (block.blockType !== 'custom' && block.blockType !== 'cip' && block.schedule !== 'appointments') block.freeText = '';
      block.volume = null;
      block.legacyText = '';
    }
    if (patch.freeText !== undefined && block.blockType === 'custom') block.freeText = cleanLine(patch.freeText, 2000);
    if (patch.freeText !== undefined && block.blockType === 'cip') block.freeText = cipKind(patch.freeText);
    if (patch.legacyText !== undefined && block.schedule !== 'appointments') block.legacyText = String(patch.legacyText).slice(0, 2000);
    if (patch.backgroundColour !== undefined) block.backgroundColour = normaliseColour(patch.backgroundColour);
    if (block.blockType === 'cip') block.backgroundColour = CIP_COLOUR;
    if (block.blockType === 'custom') block.backgroundColour = CUSTOM_COLOUR;
    if (patch.day !== undefined && dayIds[patch.day]) block.day = patch.day;
    var allowedCategory = categoriesFor(block.schedule);
    if (patch.category !== undefined && allowedCategory[patch.category]) block.category = patch.category;
    if (patch.laneSpan !== undefined || patch.category !== undefined) {
      block.laneSpan = cleanLaneSpan(
        block.category,
        patch.laneSpan !== undefined ? patch.laneSpan : block.laneSpan,
        block.blockType
      );
    }
    if (patch.weekCommencing !== undefined && !(block.periods && block.periods.length >= 2 && patch.periods === undefined)) {
      var monday = canonicalWeek(patch.weekCommencing);
      if (monday) block.weekCommencing = monday;
    }
    if (patch.periods !== undefined) {
      var nextPeriods = storedPeriods({
        periods: patch.periods,
        schedule: block.schedule,
        blockType: block.blockType
      }, block.schedule, block.blockType);
      if (nextPeriods === null) return present(block);
      block.periods = nextPeriods;
      if (nextPeriods.length >= 2) {
        var periodAnchor = anchorFromPeriods(nextPeriods);
        block.weekCommencing = periodAnchor.weekCommencing;
        block.day = periodAnchor.day;
        block.startTime = periodAnchor.startTime;
        block.endTime = periodAnchor.endTime;
        block.endDate = '';
        return present(block);
      }
    }
    if (block.periods && block.periods.length >= 2) {
      var keptAnchor = anchorFromPeriods(block.periods);
      block.weekCommencing = keptAnchor.weekCommencing;
      block.day = keptAnchor.day;
      block.startTime = keptAnchor.startTime;
      block.endTime = keptAnchor.endTime;
      block.endDate = '';
      return present(block);
    }
    if (patch.startOffset !== undefined || patch.endOffset !== undefined || patch.endDate !== undefined ||
        patch.day !== undefined || patch.weekCommencing !== undefined) {
      var current = present(block);
      var start = patch.startOffset !== undefined ? patch.startOffset : current.startOffset;
      var end = patch.endOffset !== undefined ? patch.endOffset : current.endOffset;
      var endDate = patch.endDate !== undefined ? patch.endDate : (block.endDate || '');
      endDate = storedEndDate({ endDate: endDate }, block.weekCommencing, block.day, block.schedule, block.blockType);
      if (!offsetsFit(start, end, endDate)) return present(block);
      block.startTime = offsetToClock(start);
      block.endTime = offsetToClock(end);
      block.endDate = endDate;
    }
    return present(block);
  }

  function removeBlock(id) {
    var next = state.blocks.filter(function (block) { return block.id !== id; });
    var removed = next.length !== state.blocks.length;
    state.blocks = next;
    return removed;
  }

  var CACHE_KEY = 'scs_schedule_cache_v1';
  var acked = null;
  var lastPayload = null;
  var backupStatus = { configured: false, pending: 0, failed: 0, lastFullAt: null };
  var statusCode = 'loading';
  var statusDetail = '';
  var statusHandler = null;
  var conflictHandler = null;
  var appliedHandler = null;
  var conflicts = [];
  var conflictOpen = false;
  var noteTimer = null;
  var flights = { block: null, notes: null, week: null };

  function queueSync(scope) {
    if (scope === 'notes') {
      if (noteTimer) clearTimeout(noteTimer);
      noteTimer = setTimeout(function () {
        noteTimer = null;
        flush('notes');
      }, 700);
      return;
    }
    return flush(scope === 'week' ? 'week' : 'block');
  }

  function healSnapshotText(saved, current) {
    if (!saved || !current) return;
    var previous = {};
    (saved.blocks || []).forEach(function (block) {
      if (block && block.id) previous[block.id] = block.freeText || '';
    });
    var blocks = current === state ? state.blocks : (current.blocks || []);
    blocks.forEach(function (block) {
      if (!block || block.schedule !== 'appointments') return;
      if (String(block.freeText || '').trim()) return;
      if (previous[block.id]) block.freeText = previous[block.id];
    });
  }

  function healAppointmentText() {
    healSnapshotText(acked, state);
  }

  function snapshot() {
    healAppointmentText();
    var blocks = state.blocks.map(function (block) {
      return {
        id: block.id,
        weekCommencing: block.weekCommencing,
        day: block.day,
        category: block.category,
        startTime: block.startTime,
        endTime: block.endTime,
        customer: block.customer,
        product: block.product,
        liquidCode: block.liquidCode,
        packingFormat: block.packingFormat,
        freeText: block.freeText || '',
        volume: block.volume,
        legacyText: block.legacyText,
        backgroundColour: block.blockType === 'cip' ? CIP_COLOUR : (block.blockType === 'custom' ? CUSTOM_COLOUR : block.backgroundColour),
        schedule: scheduleKind(block.schedule),
        blockType: blockKind(block.blockType),
        laneSpan: cleanLaneSpan(block.category, block.laneSpan, block.blockType),
        endDate: block.endDate || '',
        periods: copyPeriods(block.periods),
        version: block.version || 0
      };
    });
    var dayNotes = {};
    Object.keys(state.dayNotes).forEach(function (date) {
      var note = state.dayNotes[date];
      var parsed = parseISODate(date);
      dayNotes[date] = {
        weekCommencing: parsed ? mondayISO(parsed) : '',
        important: note.important || '',
        absence: note.absence || '',
        version: note.version || 0
      };
    });
    var weeks = {};
    function collectWeeks(schedule) {
      var bag = weekBag(schedule);
      var seen = {};
      Object.keys(bag.night).forEach(function (week) { seen[week] = true; });
      Object.keys(bag.saturday).forEach(function (week) { seen[week] = true; });
      Object.keys(bag.versions).forEach(function (week) { seen[week] = true; });
      Object.keys(seen).forEach(function (week) {
        weeks[weekSnapKey(schedule, week)] = {
          weekCommencing: week,
          schedule: scheduleKind(schedule),
          nightShift: !!bag.night[week],
          saturday: !!bag.saturday[week],
          version: bag.versions[week] || 0
        };
      });
    }
    collectWeeks('production');
    collectWeeks('blending');
    collectWeeks('appointments');
    return { blocks: blocks, dayNotes: dayNotes, weeks: weeks };
  }

  function isDirty() {
    if (!root.ScheduleSync || !acked) return false;
    return root.ScheduleSync.planChanges(acked, snapshot(), 'all').length > 0;
  }

  function statusMessage() {
    if (statusCode === 'loading') return 'Loading schedule…';
    if (statusCode === 'saving') return 'Saving…';
    if (statusCode === 'unsaved') return 'Not saved on this computer. These changes will be sent when the connection returns.';
    if (statusCode === 'save-failed') return statusDetail || 'Couldn\u2019t save these changes. They are still on this computer.';
    if (statusCode === 'offline-changes') return 'Couldn\u2019t reach the schedule store. Changes on this computer have not been saved yet.';
    if (statusCode === 'offline') return 'Couldn\u2019t reach the schedule store. Showing the last copy saved on this computer.';
    if (statusCode === 'error') return 'Couldn\u2019t load the schedule.';
    if (statusCode === 'conflict') return 'A change needs a decision before it can be saved.';
    if (!backupStatus.configured) return 'Saved. Google Sheets backup is not set up yet.';
    if (backupStatus.failed) return 'Saved. Google Sheets backup failed and will retry.';
    if (backupStatus.pending) return 'Saved. Google Sheets backup is waiting.';
    return 'Saved';
  }

  function statusTone() {
    if (statusCode === 'error' || statusCode === 'unsaved' || statusCode === 'save-failed' || statusCode === 'offline' || statusCode === 'offline-changes') return 'error';
    if (statusCode === 'conflict' || statusCode === 'saved-fail' || (statusCode === 'saved' && backupStatus.failed)) return 'problem';
    if (statusCode === 'saved' && !backupStatus.configured) return 'problem';
    return '';
  }

  function browserOffline() {
    return root.navigator && root.navigator.onLine === false;
  }

  function pendingStatus() {
    return browserOffline() ? 'unsaved' : 'save-failed';
  }

  function setStatus(code, detail) {
    if ((code === 'unsaved' || code === 'save-failed') && !isDirty()) code = 'saved';
    if (code === 'offline-changes' && !isDirty()) code = 'offline';
    statusCode = code;
    statusDetail = code === 'save-failed' ? (detail || '') : '';
    if (statusHandler) statusHandler({ code: code, message: statusMessage(), tone: statusTone(), backup: backupStatus });
  }

  function emitStatus() {
    if (statusHandler) statusHandler({ code: statusCode, message: statusMessage(), tone: statusTone(), backup: backupStatus });
  }

  function readCache() {
    var store = storage();
    if (!store) return {};
    try { return JSON.parse(store.getItem(CACHE_KEY)) || {}; } catch (err) { return {}; }
  }

  function writeCache(year) {
    if (!year) return;
    var store = storage();
    if (!store) return;
    var all = readCache();
    all[String(year)] = {
      server: lastPayload,
      acked: acked,
      local: isDirty() ? snapshot() : null
    };
    try { store.setItem(CACHE_KEY, JSON.stringify(all)); } catch (err) { /* the screen copy remains */ }
  }

  function applyPayload(payload, asAck) {
    state.blocks = [];
    state.dayNotes = {};
    state.nightShift = {};
    state.saturday = {};
    state.weekVersions = {};
    state.blendingNight = {};
    state.blendingSaturday = {};
    state.blendingWeekVersions = {};
    state.appointmentNight = {};
    state.appointmentSaturday = {};
    state.appointmentWeekVersions = {};
    state.loadedYear = payload.year;
    var seen = {};
    (payload.bookings || []).forEach(function (booking) {
      var block = normaliseBlock(booking, seen, booking.weekCommencing);
      if (!block) return;
      block.version = Number(booking.version) || 0;
      state.blocks.push(block);
    });
    (payload.dayNotes || []).forEach(function (note) {
      if (!note || !parseISODate(note.date)) return;
      if (!note.important && !note.absence) return;
      state.dayNotes[note.date] = {
        important: note.important || '',
        absence: note.absence || '',
        version: Number(note.version) || 0
      };
    });
    (payload.weeks || []).forEach(function (week) {
      if (!week || !week.weekCommencing) return;
      var bag = weekBag(week.schedule);
      if (week.nightShift) bag.night[week.weekCommencing] = true;
      if (week.saturday) bag.saturday[week.weekCommencing] = true;
      bag.versions[week.weekCommencing] = Number(week.version) || 0;
    });
    if (payload.backup) backupStatus = payload.backup;
    lastPayload = payload;
    if (asAck) acked = snapshot();
  }

  function applyPendingOps(ops) {
    ops.forEach(function (op) {
      if (op.type === 'booking' && op.action === 'delete') {
        state.blocks = state.blocks.filter(function (block) { return block.id !== op.id; });
        return;
      }
      if (op.type === 'booking' && op.booking) {
        state.blocks = state.blocks.filter(function (block) { return block.id !== op.booking.id; });
        var block = normaliseBlock(op.booking, {}, op.booking.weekCommencing);
        if (block) state.blocks.push(block);
        return;
      }
      if (op.type === 'note' && op.action === 'delete') {
        delete state.dayNotes[op.date];
        return;
      }
      if (op.type === 'note' && op.note) {
        state.dayNotes[op.note.date] = {
          important: op.note.important || '',
          absence: op.note.absence || '',
          version: 0
        };
        return;
      }
      if (op.type === 'week' && op.week) {
        var week = op.week.weekCommencing;
        var bag = weekBag(op.week.schedule);
        if (op.week.nightShift) bag.night[week] = true;
        else delete bag.night[week];
        if (op.week.saturday) bag.saturday[week] = true;
        else delete bag.saturday[week];
      }
    });
  }

  function restoreLocal(snap) {
    state.blocks = (snap.blocks || []).map(function (block) { return Object.assign({}, block); });
    state.dayNotes = {};
    Object.keys(snap.dayNotes || {}).forEach(function (date) {
      state.dayNotes[date] = {
        important: snap.dayNotes[date].important || '',
        absence: snap.dayNotes[date].absence || '',
        version: snap.dayNotes[date].version || 0
      };
    });
    state.nightShift = {};
    state.saturday = {};
    state.weekVersions = {};
    state.blendingNight = {};
    state.blendingSaturday = {};
    state.blendingWeekVersions = {};
    state.appointmentNight = {};
    state.appointmentSaturday = {};
    state.appointmentWeekVersions = {};
    Object.keys(snap.weeks || {}).forEach(function (key) {
      var item = snap.weeks[key] || {};
      var schedule = scheduleKind(item.schedule);
      if (item.schedule == null && String(key).indexOf('|') !== -1) schedule = scheduleKind(String(key).split('|')[0]);
      var week = item.weekCommencing || (String(key).indexOf('|') === -1 ? key : String(key).split('|')[1]);
      var bag = weekBag(schedule);
      if (item.nightShift) bag.night[week] = true;
      if (item.saturday) bag.saturday[week] = true;
      if (item.version) bag.versions[week] = item.version;
    });
  }

  function peekYear(year) {
    var cached = readCache()[String(year)];
    if (!cached || !cached.server) return false;
    applyPayload(cached.server, true);
    if (cached.local) {
      restoreLocal(cached.local);
      acked = cached.acked || acked;
      setStatus(isDirty() ? pendingStatus() : 'saved');
    }
    return true;
  }

  function authError() {
    var error = new Error('auth');
    error.auth = true;
    return error;
  }

  function sessionExpired() {
    setStatus('auth');
    if (root.SCSAuth && root.SCSAuth.clearSession) root.SCSAuth.clearSession();
    if (root.location) root.location.href = '/';
  }

  function postOps(ops) {
    var chunks = [];
    var index;
    for (index = 0; index < ops.length; index += 20) chunks.push(ops.slice(index, index + 20));
    var all = [];
    var chain = Promise.resolve();
    chunks.forEach(function (chunk) {
      chain = chain.then(function () {
        return fetch('/.netlify/functions/schedule-mutate', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ops: chunk })
        }).then(function (response) {
          if (response.status === 401) {
            sessionExpired();
            throw authError();
          }
          if (!response.ok) throw new Error('save');
          return response.json();
        }).then(function (body) {
          if (body && body.backup) backupStatus = body.backup;
          all = all.concat((body && body.results) || []);
        });
      });
    });
    return chain.then(function () { return all; }, function (err) {
      if (err && all.length) err.partialResults = all.slice();
      throw err;
    });
  }

  function flush(scope) {
    if (!root.ScheduleSync || !acked) return Promise.resolve();
    if (flights[scope]) {
      flights[scope].again = true;
      return flights[scope].promise;
    }
    var ops = root.ScheduleSync.planChanges(acked, snapshot(), scope);
    if (!ops.length) {
      if (!conflicts.length && !isDirty()) setStatus(backupStatus.failed ? 'saved' : 'saved');
      return Promise.resolve();
    }
    setStatus('saving');
    var job = { again: false, promise: null };
    job.promise = postOps(ops).then(function (results) {
      handleResults(results, ops);
    }).catch(function (err) {
      if (err && err.auth) return;
      if (err && err.partialResults) handleResults(err.partialResults);
      if (isDirty()) setStatus(pendingStatus());
      writeCache(state.loadedYear);
    }).then(function () {
      flights[scope] = null;
      if (job.again) return flush(scope);
      return null;
    });
    flights[scope] = job;
    return job.promise;
  }

  function flushAll() {
    if (noteTimer) {
      clearTimeout(noteTimer);
      noteTimer = null;
    }
    return flush('block').then(function () {
      return flush('notes');
    }).then(function () {
      return flush('week');
    });
  }

  function handleResults(results) {
    var found = [];
    var problem = '';
    (results || []).forEach(function (result) {
      if (result && result.ok) acknowledge(result);
      else if (result && result.conflict) found.push(result);
      else if (result && result.error) problem = result.error;
    });
    if (problem === 'The appointment details are missing.') healAppointmentText();
    if (found.length) {
      found.forEach(function (item) { conflicts.push(item); });
      setStatus('conflict');
      openConflict();
      writeCache(state.loadedYear);
      return;
    }
    if (isDirty()) setStatus(pendingStatus(), problem);
    else {
      setStatus('saved');
      writeCache(state.loadedYear);
    }
  }

  function sameBooking(left, right) {
    if (!left || !right) return false;
    return left.weekCommencing === right.weekCommencing && left.day === right.day &&
      left.category === right.category && left.startTime === right.startTime &&
      left.endTime === right.endTime && left.customer === right.customer &&
      left.product === right.product && left.liquidCode === right.liquidCode &&
      left.packingFormat === right.packingFormat && left.freeText === right.freeText &&
      left.schedule === right.schedule && left.volume === right.volume &&
      left.legacyText === right.legacyText && left.backgroundColour === right.backgroundColour &&
      blockKind(left.blockType) === blockKind(right.blockType) &&
      (left.endDate || '') === (right.endDate || '') &&
      periodSignature(left.periods) === periodSignature(right.periods) &&
      cleanLaneSpan(left.category, left.laneSpan, left.blockType) === cleanLaneSpan(right.category, right.laneSpan, right.blockType);
  }

  function acknowledge(result) {
    if (result.type === 'booking' && result.action === 'delete') {
      acked.blocks = acked.blocks.filter(function (block) { return block.id !== result.id; });
      return;
    }
    if (result.type === 'booking' && result.record) {
      var saved = result.record;
      var previous = null;
      acked.blocks.forEach(function (block) { if (block.id === saved.id) previous = block; });
      acked.blocks = acked.blocks.filter(function (block) { return block.id !== saved.id; });
      acked.blocks.push(Object.assign({}, saved, { version: result.version }));
      var existing = null;
      state.blocks.forEach(function (block) { if (block.id === saved.id) existing = block; });
      if (!existing || sameBooking(existing, previous)) {
        state.blocks = state.blocks.filter(function (block) { return block.id !== saved.id; });
        var block = normaliseBlock(saved, {}, saved.weekCommencing);
        if (block) {
          block.version = result.version;
          state.blocks.push(block);
        }
      } else if (sameBooking(existing, saved)) {
        existing.version = result.version;
      }
      return;
    }
    if (result.type === 'note' && result.action === 'delete') {
      delete acked.dayNotes[result.date];
      return;
    }
    if (result.type === 'note' && result.record) {
      var note = result.record;
      var previousNote = acked.dayNotes[note.date];
      acked.dayNotes[note.date] = {
        weekCommencing: note.weekCommencing,
        important: note.important,
        absence: note.absence,
        version: result.version
      };
      var live = state.dayNotes[note.date];
      var previousSame = previousNote && live && live.important === previousNote.important && live.absence === previousNote.absence;
      if (!live || previousSame) {
        state.dayNotes[note.date] = {
          important: note.important,
          absence: note.absence,
          version: result.version
        };
      } else if (live.important === note.important && live.absence === note.absence) {
        live.version = result.version;
      }
      return;
    }
    if (result.type === 'week' && result.record) {
      var week = result.record;
      var weekKey = weekSnapKey(week.schedule, week.weekCommencing);
      var bag = weekBag(week.schedule);
      var previousWeek = acked.weeks[weekKey];
      acked.weeks[weekKey] = {
        weekCommencing: week.weekCommencing,
        schedule: scheduleKind(week.schedule),
        nightShift: !!week.nightShift,
        saturday: !!week.saturday,
        version: result.version
      };
      var liveNight = !!bag.night[week.weekCommencing];
      var liveSaturday = !!bag.saturday[week.weekCommencing];
      var previousNight = previousWeek ? !!previousWeek.nightShift : false;
      var previousSaturday = previousWeek ? !!previousWeek.saturday : false;
      if (liveNight === previousNight && liveSaturday === previousSaturday) {
        if (week.nightShift) bag.night[week.weekCommencing] = true;
        else delete bag.night[week.weekCommencing];
        if (week.saturday) bag.saturday[week.weekCommencing] = true;
        else delete bag.saturday[week.weekCommencing];
        bag.versions[week.weekCommencing] = result.version;
      } else if (liveNight === !!week.nightShift && liveSaturday === !!week.saturday) {
        bag.versions[week.weekCommencing] = result.version;
      }
    }
  }

  function openConflict() {
    if (conflictOpen || !conflicts.length || !conflictHandler) return;
    conflictOpen = true;
    var item = conflicts[0];
    conflictHandler(describeConflict(item), function (choice) {
      conflicts.shift();
      conflictOpen = false;
      if (choice === 'theirs') applyTheirs(item);
      else keepMine(item);
      if (appliedHandler) appliedHandler();
      if (conflicts.length) openConflict();
      else if (choice === 'mine' || isDirty()) flush(item.type === 'note' ? 'notes' : (item.type === 'week' ? 'week' : 'block'));
      else setStatus('saved');
    });
  }

  function describeConflict(item) {
    if (item.type === 'note') return 'Someone else changed this day\u2019s Important note or absence line. Your text is still on screen, but it has not replaced theirs.';
    if (item.type === 'week') return 'Someone else changed the night shift or Saturday setting for this week. Your switch has not replaced theirs.';
    if (!item.server) return 'Someone else removed this booking. It is still on your screen, but it is no longer on the shared schedule.';
    return 'Someone else changed this booking. Your version is still on screen, but it has not replaced theirs.';
  }

  function applyTheirs(item) {
    if (item.type === 'booking') {
      state.blocks = state.blocks.filter(function (block) { return block.id !== (item.server ? item.server.id : item.id); });
      acked.blocks = acked.blocks.filter(function (block) { return block.id !== (item.server ? item.server.id : item.id); });
      if (item.server) {
        var seen = {};
        var block = normaliseBlock(item.server, seen, item.server.weekCommencing);
        if (block) {
          block.version = item.server.version || 0;
          state.blocks.push(block);
          acked.blocks.push(Object.assign({}, block));
        }
      }
      return;
    }
    if (item.type === 'note') {
      var date = item.date || (item.server && item.server.date);
      delete state.dayNotes[date];
      delete acked.dayNotes[date];
      if (item.server && (item.server.important || item.server.absence)) {
        state.dayNotes[date] = {
          important: item.server.important || '',
          absence: item.server.absence || '',
          version: item.server.version || 0
        };
        acked.dayNotes[date] = {
          weekCommencing: item.server.weekCommencing,
          important: item.server.important || '',
          absence: item.server.absence || '',
          version: item.server.version || 0
        };
      }
      return;
    }
    if (item.type === 'week' && item.server) {
      var week = item.server.weekCommencing;
      var bag = weekBag(item.server.schedule);
      var weekKey = weekSnapKey(item.server.schedule, week);
      if (item.server.nightShift) bag.night[week] = true;
      else delete bag.night[week];
      if (item.server.saturday) bag.saturday[week] = true;
      else delete bag.saturday[week];
      bag.versions[week] = item.server.version || 0;
      acked.weeks[weekKey] = {
        weekCommencing: week,
        schedule: scheduleKind(item.server.schedule),
        nightShift: !!item.server.nightShift,
        saturday: !!item.server.saturday,
        version: item.server.version || 0
      };
    }
  }

  function keepMine(item) {
    if (item.type === 'booking') {
      var id = item.server ? item.server.id : item.id;
      var found = false;
      acked.blocks.forEach(function (block) {
        if (block.id !== id) return;
        found = true;
        block.version = item.server ? item.server.version : 0;
      });
      if (!found && item.server) acked.blocks.push(Object.assign({}, item.server));
      if (!item.server) acked.blocks = acked.blocks.filter(function (block) { return block.id !== id; });
      return;
    }
    if (item.type === 'note') {
      var date = item.date || (item.server && item.server.date);
      if (!acked.dayNotes[date] && item.server) {
        acked.dayNotes[date] = {
          weekCommencing: item.server.weekCommencing,
          important: '',
          absence: '',
          version: item.server.version || 0
        };
      }
      if (acked.dayNotes[date]) acked.dayNotes[date].version = item.server ? item.server.version : 0;
      if (!item.server) delete acked.dayNotes[date];
      return;
    }
    if (item.type === 'week') {
      var record = item.server || { weekCommencing: item.weekCommencing, schedule: item.schedule };
      var weekKey = weekSnapKey(record.schedule, record.weekCommencing);
      if (!acked.weeks[weekKey]) {
        acked.weeks[weekKey] = {
          weekCommencing: record.weekCommencing,
          schedule: scheduleKind(record.schedule),
          nightShift: false,
          saturday: false,
          version: 0
        };
      }
      acked.weeks[weekKey].version = item.server ? item.server.version : 0;
    }
  }

  function loadYear(year) {
    setStatus('loading');
    var previous = state.loadedYear;
    var prepare = Promise.resolve();
    if (previous && Number(previous) !== Number(year)) {
      prepare = flushAll().then(function () {
        writeCache(previous);
      }).catch(function () {
        writeCache(previous);
      });
    }
    return prepare.then(function () {
      return fetch('/.netlify/functions/schedule-year?year=' + encodeURIComponent(year), {
        credentials: 'same-origin',
        cache: 'no-store'
      });
    }).then(function (response) {
      if (response.status === 401) {
        sessionExpired();
        throw authError();
      }
      if (!response.ok) throw new Error('load');
      return response.json();
    }).then(function (payload) {
      var cached = readCache()[String(year)];
      applyPayload(payload, true);
      if (cached && cached.local && cached.acked) healSnapshotText(cached.acked, cached.local);
      var replay = cached && cached.local && cached.acked && root.ScheduleSync
        ? root.ScheduleSync.planChanges(cached.acked, cached.local, 'all')
        : [];
      if (!replay.length) {
        setStatus('saved');
        writeCache(year);
        return payload;
      }
      applyPendingOps(replay);
      setStatus('saving');
      return postOps(replay).then(function (results) {
        handleResults(results);
        return payload;
      }).catch(function (err) {
        if (err && err.auth) throw err;
        setStatus(pendingStatus());
        writeCache(year);
        return payload;
      });
    }).catch(function (err) {
      if (err && err.auth) throw err;
      var cached = readCache()[String(year)];
      if (cached && cached.server) {
        applyPayload(cached.server, true);
        if (cached.local) {
          if (cached.acked) healSnapshotText(cached.acked, cached.local);
          restoreLocal(cached.local);
          acked = cached.acked || acked;
          healAppointmentText();
        }
        setStatus(cached.local && isDirty() ? 'offline-changes' : 'offline');
        emitStatus();
        return cached.server;
      }
      state.loadedYear = Number(year);
      lastPayload = {
        year: Number(year),
        bookings: [],
        dayNotes: [],
        weeks: [],
        backup: backupStatus
      };
      setStatus('error');
      throw err;
    });
  }

  if (root.addEventListener) {
    root.addEventListener('online', function () { flushAll(); });
    root.addEventListener('beforeunload', function () {
      if (state.loadedYear && isDirty()) writeCache(state.loadedYear);
    });
  }

  acked = snapshot();

  var api = {
    STORAGE_KEY: STORAGE_KEY,
    DAY_LENGTH: DAY_LENGTH,
    DAY_HOURS: DAY_HOURS,
    NIGHT_AFTER: NIGHT_AFTER,
    needsNight: needsNight,
    cleanLaneSpan: cleanLaneSpan,
    DEFAULT_COLOUR: DEFAULT_COLOUR,
    CIP_COLOUR: CIP_COLOUR,
    cipKind: cipKind,
    CUSTOM_COLOUR: CUSTOM_COLOUR,
    DAYS: DAYS,
    CATEGORIES: CATEGORIES,
    BLENDING_CATEGORIES: BLENDING_CATEGORIES,
    APPOINTMENT_CATEGORIES: APPOINTMENT_CATEGORIES,
    STATUSES: STATUSES.map(function (status) {
      return { colour: status.colour, label: status.label };
    }),
    COLOURS: COLOURS.slice(),
    dateISO: dateISO,
    mondayISO: mondayISO,
    parseISODate: parseISODate,
    blockDate: blockDate,
    addDaysISO: addDaysISO,
    daysBetween: daysBetween,
    dayIdFor: dayIdFor,
    blockSegments: blockSegments,
    storedPeriods: storedPeriods,
    shiftPeriods: shiftPeriods,
    newId: newId,
    blockWeeks: blockWeeks,
    bookingNeedsNight: bookingNeedsNight,
    recurrenceDates: recurrenceDates,
    weekNumber: weekNumber,
    productionInfo: productionInfo,
    productionWeeks: productionWeeks,
    runSuffixFor: runSuffixFor,
    statusLabel: statusLabel,
    minutesToLabel: minutesToLabel,
    formatVolume: formatVolume,
    textColour: textColour,
    clockToOffset: clockToOffset,
    offsetToClock: offsetToClock,
    getState: getState,
    getBlock: getBlock,
    setMeta: setMeta,
    setDayNote: setDayNote,
    isNightManual: isNightManual,
    setNightManual: setNightManual,
    isSaturdayRunning: isSaturdayRunning,
    setSaturdayRunning: setSaturdayRunning,
    addBlock: addBlock,
    updateBlock: updateBlock,
    removeBlock: removeBlock,
    persist: persist,
    noteUnsaved: noteUnsaved,
    loadYear: loadYear,
    peekYear: peekYear,
    loadedYear: function () { return state.loadedYear; },
    onStatus: function (handler) { statusHandler = handler; emitStatus(); },
    onConflict: function (handler) { conflictHandler = handler; },
    onApplied: function (handler) { appliedHandler = handler; }
  };

  root.ScheduleData = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
