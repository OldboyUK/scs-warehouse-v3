const assert = require('assert');
const session = require('../netlify/functions/session');
const sync = require('../schedule/schedule-sync');
const core = require('../netlify/functions/scheduleCore');

process.env.SCS_SESSION_SECRET = 'test-secret-which-is-long-enough';

function block(patch) {
  return Object.assign({
    id: 'block-0001',
    weekCommencing: '2026-11-09',
    day: 'monday',
    category: 'bottles',
    startTime: '14:00',
    endTime: '16:00',
    customer: 'Thatchers',
    product: 'Gold',
    liquidCode: 'THA-GO1',
    packingFormat: 'Bottle',
    volume: 1000,
    legacyText: '',
    backgroundColour: '#ff0000',
    version: 1
  }, patch);
}

const empty = { blocks: [], dayNotes: {}, weeks: {} };

assert.strictEqual(session.verifySession(''), null);
assert.strictEqual(session.verifySession('nope'), null);

const token = session.signSession('Alex');
const user = session.verifySession(token);
assert.strictEqual(user.username, 'Alex');
assert.ok(user.expiresAt > Date.now());

const expired = session.signSession('Alex', Date.now() - 1000);
assert.strictEqual(session.verifySession(expired), null);

const tampered = token.slice(0, -3) + 'abc';
assert.strictEqual(session.verifySession(tampered), null);

const cookie = session.cookieHeader(token, true);
assert.ok(cookie.indexOf('HttpOnly') !== -1);
assert.ok(cookie.indexOf('Secure') !== -1);
const read = session.readCookie({ headers: { cookie: 'other=1; ' + cookie.split(';')[0] } }, 'scs_session');
assert.strictEqual(session.verifySession(read).username, 'Alex');
const commaJoined = session.readCookie({
  headers: { cookie: 'nf_ab=1, ' + cookie.split(';')[0] }
}, 'scs_session');
assert.strictEqual(session.verifySession(commaJoined).username, 'Alex');
const fromList = session.readCookie({ cookies: [cookie.split(';')[0]] }, 'scs_session');
assert.strictEqual(session.verifySession(fromList).username, 'Alex');
assert.strictEqual(session.requireUser({ headers: {} }), null);

const created = sync.planChanges(empty, { blocks: [block({ version: 0 })], dayNotes: {}, weeks: {} }, 'block');
assert.strictEqual(created.length, 1);
assert.strictEqual(created[0].action, 'upsert');
assert.strictEqual(created[0].expectedVersion, 0);

const moved = sync.planChanges(
  { blocks: [block()], dayNotes: {}, weeks: {} },
  { blocks: [block({ weekCommencing: '2026-11-16', day: 'tuesday' })], dayNotes: {}, weeks: {} },
  'block'
);
assert.strictEqual(moved.length, 1);
assert.strictEqual(moved[0].booking.weekCommencing, '2026-11-16');
assert.strictEqual(moved[0].expectedVersion, 1);
assert.strictEqual(moved[0].previousWeek, '2026-11-09');

const removed = sync.planChanges(
  { blocks: [block()], dayNotes: {}, weeks: {} },
  empty,
  'block'
);
assert.strictEqual(removed[0].action, 'delete');
assert.strictEqual(sync.planChanges({ blocks: [block()], dayNotes: {}, weeks: {} }, empty, 'notes').length, 0);

const noted = sync.planChanges(empty, {
  blocks: [],
  dayNotes: { '2026-11-09': { weekCommencing: '2026-11-09', important: 'Tasting', absence: '', version: 0 } },
  weeks: {}
}, 'notes');
assert.strictEqual(noted.length, 1);
assert.strictEqual(noted[0].note.important, 'Tasting');

const cleared = sync.planChanges({
  blocks: [],
  dayNotes: { '2026-11-09': { weekCommencing: '2026-11-09', important: 'Tasting', absence: '', version: 2 } },
  weeks: {}
}, empty, 'notes');
assert.strictEqual(cleared[0].action, 'delete');
assert.strictEqual(cleared[0].expectedVersion, 2);

const night = sync.planChanges(empty, {
  blocks: [],
  dayNotes: {},
  weeks: { '2026-11-09': { weekCommencing: '2026-11-09', nightShift: true, saturday: false, version: 0 } }
}, 'week');
assert.strictEqual(night.length, 1);
assert.strictEqual(night[0].expectedVersion, 0);
assert.strictEqual(sync.planChanges(empty, empty, 'week').length, 0);

const nightOff = sync.planChanges({
  blocks: [],
  dayNotes: {},
  weeks: { '2026-11-09': { weekCommencing: '2026-11-09', nightShift: true, saturday: false, version: 3 } }
}, {
  blocks: [],
  dayNotes: {},
  weeks: { '2026-11-09': { weekCommencing: '2026-11-09', nightShift: false, saturday: false, version: 3 } }
}, 'week');
assert.strictEqual(nightOff[0].expectedVersion, 3);
assert.strictEqual(nightOff[0].week.nightShift, false);
assert.strictEqual(nightOff[0].week.schedule, 'production');
assert.strictEqual(nightOff[0].week.weekCommencing, '2026-11-09');

const blendNight = sync.planChanges(empty, {
  blocks: [],
  dayNotes: {},
  weeks: {
    'blending|2026-11-09': {
      weekCommencing: '2026-11-09',
      schedule: 'blending',
      nightShift: true,
      saturday: false,
      version: 0
    }
  }
}, 'week');
assert.strictEqual(blendNight.length, 1);
assert.strictEqual(blendNight[0].week.schedule, 'blending');
assert.strictEqual(blendNight[0].week.weekCommencing, '2026-11-09');

const freeText = sync.planChanges(
  { blocks: [block({ schedule: 'blending', freeText: 'first' })], dayNotes: {}, weeks: {} },
  { blocks: [block({ schedule: 'blending', freeText: 'second' })], dayNotes: {}, weeks: {} },
  'block'
);
assert.strictEqual(freeText.length, 1);
assert.strictEqual(freeText[0].booking.freeText, 'second');
assert.strictEqual(freeText[0].booking.schedule, 'blending');
assert.strictEqual(freeText[0].booking.packingFormat, '');

const blendingBooking = core.checkedBooking({
  id: 'blend-0001',
  weekCommencing: '2026-11-09',
  day: 'monday',
  category: 'base_in',
  schedule: 'blending',
  startTime: '08:00',
  endTime: '10:00',
  customer: 'Atkinson Wines Ltd',
  product: 'Mango',
  liquidCode: 'ATK-MA1',
  freeText: 'Filter before blend',
  volume: 250.5,
  backgroundColour: '#ff0000'
});
assert.strictEqual(blendingBooking.booking.schedule, 'blending');
assert.strictEqual(blendingBooking.booking.category, 'base_in');
assert.strictEqual(blendingBooking.booking.freeText, 'Filter before blend');
assert.strictEqual(blendingBooking.booking.packingFormat, '');
assert.ok(core.checkedBooking(Object.assign({}, blendingBooking.booking, { category: 'bottles' })).error);
assert.ok(core.checkedBooking(Object.assign({}, blendingBooking.booking, { volume: 50 })).error);
assert.ok(core.checkedBooking(block({ category: 'base_in' })).error);
assert.strictEqual(core.checkedBooking(Object.assign({}, blendingBooking.booking, { category: 'filtering_2' })).booking.category, 'filtering_2');

const appointment = core.checkedBooking({
  id: 'appt-0001',
  weekCommencing: '2026-11-09',
  day: 'wednesday',
  category: 'warehouse_logistics',
  schedule: 'appointments',
  startTime: '18:00',
  endTime: '21:00',
  customer: 'Should not be stored',
  volume: 500,
  freeText: 'Collect samples\nGate 3',
  backgroundColour: '#ff0000'
});
assert.strictEqual(appointment.booking.schedule, 'appointments');
assert.strictEqual(appointment.booking.customer, '');
assert.strictEqual(appointment.booking.volume, null);
assert.strictEqual(appointment.booking.freeText, 'Collect samples\nGate 3');
assert.ok(core.checkedBooking(Object.assign({}, appointment.booking, { category: 'bottles' })).error);
assert.ok(core.checkedBooking(Object.assign({}, appointment.booking, { freeText: '   ' })).error);
assert.ok(core.checkedBooking(block({ category: 'scs' })).error);

const appointmentNight = sync.planChanges(empty, {
  blocks: [],
  dayNotes: {},
  weeks: {
    'appointments|2026-11-09': {
      weekCommencing: '2026-11-09',
      schedule: 'appointments',
      nightShift: true,
      saturday: false,
      version: 0
    }
  }
}, 'week');
assert.strictEqual(appointmentNight[0].week.schedule, 'appointments');
assert.strictEqual(appointmentNight[0].week.weekCommencing, '2026-11-09');

const scheduleData = require('../schedule/schedule-data');
const blendBlock = scheduleData.addBlock({
  day: 'monday',
  category: 'filtering',
  schedule: 'blending',
  startOffset: 120,
  endOffset: 240,
  customer: 'Atkinson Wines Ltd',
  product: 'Mango',
  liquidCode: 'ATK-MA1',
  freeText: 'Hold for filter',
  volume: 1000,
  backgroundColour: '#ff9900',
  weekCommencing: '2026-11-09'
});
assert.ok(blendBlock);
assert.strictEqual(blendBlock.schedule, 'blending');
assert.strictEqual(blendBlock.freeText, 'Hold for filter');
assert.ok(blendBlock.text.indexOf('Hold for filter') === -1);
assert.ok(blendBlock.text.indexOf('Atkinson Wines Ltd') !== -1);
assert.strictEqual(scheduleData.addBlock({
  day: 'monday', category: 'base_in', startOffset: 0, endOffset: 60,
  weekCommencing: '2026-11-09', volume: 100
}), null);
scheduleData.setNightManual('2026-11-09', true, 'blending');
assert.strictEqual(scheduleData.isNightManual('2026-11-09', 'blending'), true);
assert.strictEqual(scheduleData.isNightManual('2026-11-09', 'production'), false);
scheduleData.setSaturdayRunning('2026-11-09', true);
assert.strictEqual(scheduleData.isSaturdayRunning('2026-11-09', 'production'), true);
assert.strictEqual(scheduleData.isSaturdayRunning('2026-11-09', 'blending'), false);

const appointmentBlock = scheduleData.addBlock({
  day: 'tuesday',
  category: 'engineering',
  schedule: 'appointments',
  startOffset: 60,
  endOffset: 180,
  customer: 'Not stored',
  freeText: 'Boiler service\nBring permit',
  volume: 250,
  backgroundColour: '#00ffff',
  weekCommencing: '2026-11-09'
});
assert.ok(appointmentBlock);
assert.strictEqual(appointmentBlock.schedule, 'appointments');
assert.strictEqual(appointmentBlock.customer, '');
assert.strictEqual(appointmentBlock.volume, null);
assert.strictEqual(appointmentBlock.text, 'Boiler service\nBring permit');
assert.strictEqual(scheduleData.updateBlock(appointmentBlock.id, { startOffset: 120, endOffset: 240 }).freeText, 'Boiler service\nBring permit');
assert.strictEqual(scheduleData.updateBlock(appointmentBlock.id, { freeText: 'Bring permit' }).text, 'Bring permit');
assert.strictEqual(scheduleData.addBlock({
  day: 'tuesday', category: 'engineering', startOffset: 0, endOffset: 60,
  weekCommencing: '2026-11-09'
}), null);
scheduleData.setNightManual('2026-11-09', true, 'appointments');
assert.strictEqual(scheduleData.isNightManual('2026-11-09', 'appointments'), true);
assert.strictEqual(scheduleData.isNightManual('2026-11-09', 'production'), false);
assert.strictEqual(scheduleData.isNightManual('2026-11-09', 'blending'), true);

const cip = core.checkedBooking(block({
  id: 'cip-000001',
  blockType: 'cip',
  customer: 'Should be cleared',
  product: 'PLACEHOLDER',
  liquidCode: 'X',
  packingFormat: 'Bottle',
  volume: 500
}));
assert.strictEqual(cip.booking.laneSpan, 1);
assert.strictEqual(core.checkedBooking(block({
  id: 'cip-000003', blockType: 'cip', category: 'keg', laneSpan: 3, volume: null
})).booking.laneSpan, 3);
assert.strictEqual(core.checkedBooking(block({
  id: 'cip-000004', blockType: 'cip', category: 'bulk', laneSpan: 4, volume: null
})).booking.laneSpan, 1);
assert.strictEqual(core.checkedBooking(block({ laneSpan: 4 })).booking.laneSpan, 1);
assert.strictEqual(cip.booking.backgroundColour, '#a4c2f4');
assert.strictEqual(cip.booking.customer, '');
assert.strictEqual(cip.booking.product, '');
assert.strictEqual(cip.booking.volume, null);
assert.ok(core.checkedBooking(block({ id: 'cip-000002', schedule: 'blending', category: 'base_in', blockType: 'cip', volume: 200 })).error);
assert.strictEqual(core.checkedBooking(block()).booking.blockType, 'booking');

const cipBlock = scheduleData.addBlock({
  day: 'wednesday', category: 'bulk', startOffset: 60, endOffset: 120,
  weekCommencing: '2026-11-09', blockType: 'cip', customer: 'Nope', schedule: 'production'
});
assert.ok(cipBlock);
assert.strictEqual(cipBlock.blockType, 'cip');
assert.strictEqual(cipBlock.backgroundColour, '#a4c2f4');
assert.strictEqual(scheduleData.updateBlock(cipBlock.id, { backgroundColour: '#ff0000' }).backgroundColour, '#a4c2f4');
assert.strictEqual(cipBlock.customer, '');
assert.strictEqual(cipBlock.schedule, 'production');
const movedCip = scheduleData.updateBlock(cipBlock.id, { day: 'friday', category: 'keg', startOffset: 180, endOffset: 240 });
assert.strictEqual(movedCip.day, 'friday');
assert.strictEqual(movedCip.category, 'keg');
assert.strictEqual(movedCip.blockType, 'cip');
assert.strictEqual(movedCip.text, 'CIP');
const wideCip = scheduleData.updateBlock(cipBlock.id, { laneSpan: 3 });
assert.strictEqual(wideCip.laneSpan, 3);
assert.strictEqual(wideCip.category, 'keg');
const clampedCip = scheduleData.updateBlock(cipBlock.id, { category: 'bibs', laneSpan: 3 });
assert.strictEqual(clampedCip.category, 'bibs');
assert.strictEqual(clampedCip.laneSpan, 2);
assert.strictEqual(cipBlock.text, 'CIP');
const acidCip = scheduleData.addBlock({
  day: 'wednesday', category: 'bottles', startOffset: 240, endOffset: 300,
  weekCommencing: '2026-11-09', blockType: 'cip', freeText: 'Acid Wash', schedule: 'production'
});
assert.strictEqual(acidCip.text, 'Acid Wash CIP');
assert.strictEqual(acidCip.freeText, 'Acid Wash');
assert.strictEqual(acidCip.backgroundColour, '#a4c2f4');
assert.strictEqual(scheduleData.updateBlock(acidCip.id, { startOffset: 300, endOffset: 360 }).text, 'Acid Wash CIP');
assert.strictEqual(scheduleData.addBlock({
  day: 'wednesday', category: 'keg', startOffset: 240, endOffset: 300,
  weekCommencing: '2026-11-09', blockType: 'cip', freeText: 'Caustic', schedule: 'production'
}).text, 'Caustic CIP');
assert.strictEqual(scheduleData.addBlock({
  day: 'wednesday', category: 'owk', startOffset: 240, endOffset: 300,
  weekCommencing: '2026-11-09', blockType: 'cip', freeText: 'Bleach', schedule: 'production'
}).text, 'CIP');
assert.strictEqual(core.checkedBooking(block({
  id: 'cip-acid01', blockType: 'cip', freeText: 'Acid Wash', volume: null
})).booking.freeText, 'Acid Wash');
assert.strictEqual(core.checkedBooking(block({
  id: 'cip-other1', blockType: 'cip', freeText: 'Bleach', volume: null
})).booking.freeText, '');

const custom = core.checkedBooking(block({
  id: 'custom-0001',
  blockType: 'custom',
  freeText: 'Tank clean',
  customer: 'Should be cleared',
  product: 'PLACEHOLDER',
  volume: 500,
  laneSpan: 5,
  backgroundColour: '#ff0000'
}));
assert.strictEqual(custom.booking.blockType, 'custom');
assert.strictEqual(custom.booking.freeText, 'Tank clean');
assert.strictEqual(custom.booking.customer, '');
assert.strictEqual(custom.booking.product, '');
assert.strictEqual(custom.booking.volume, null);
assert.strictEqual(custom.booking.laneSpan, 5);
assert.strictEqual(custom.booking.backgroundColour, '#f6b26b');
assert.strictEqual(custom.booking.endDate, '');
assert.ok(core.checkedBooking(block({
  id: 'custom-0002', schedule: 'blending', category: 'base_in', blockType: 'custom', volume: 200
})).error);
const customBlock = scheduleData.addBlock({
  day: 'thursday', category: 'owk', startOffset: 0, endOffset: 900,
  weekCommencing: '2026-11-09', blockType: 'custom', freeText: 'Line down', schedule: 'production', laneSpan: 1
});
assert.ok(customBlock);
assert.strictEqual(customBlock.text, 'Line down');
assert.strictEqual(customBlock.backgroundColour, '#f6b26b');
assert.strictEqual(customBlock.endOffset, 900);
assert.strictEqual(scheduleData.updateBlock(customBlock.id, { freeText: 'Back online' }).text, 'Back online');
assert.strictEqual(scheduleData.updateBlock(customBlock.id, { backgroundColour: '#ff0000' }).backgroundColour, '#f6b26b');
assert.strictEqual(scheduleData.addBlock({
  day: 'thursday', category: 'filtering', startOffset: 0, endOffset: 60,
  weekCommencing: '2026-11-09', blockType: 'custom', freeText: 'No', schedule: 'blending'
}), null);

assert.deepStrictEqual(scheduleData.recurrenceDates('2026-12-07', 2, '2027-03-31'), [
  '2026-12-07',
  '2026-12-21',
  '2027-01-04',
  '2027-01-18',
  '2027-02-01',
  '2027-02-15',
  '2027-03-01',
  '2027-03-15',
  '2027-03-29'
]);
assert.deepStrictEqual(scheduleData.recurrenceDates('2026-12-07', 1, '2026-12-28'), [
  '2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28'
]);
assert.deepStrictEqual(scheduleData.recurrenceDates('2026-12-07', 20, '2027-04-26'), [
  '2026-12-07', '2027-04-26'
]);
assert.deepStrictEqual(scheduleData.recurrenceDates('2026-12-07', 20, '2027-04-25'), ['2026-12-07']);
assert.deepStrictEqual(scheduleData.recurrenceDates('2026-12-07', 2, '2026-12-20'), ['2026-12-07']);
assert.deepStrictEqual(scheduleData.recurrenceDates('2026-12-07', 2, '2026-12-21'), ['2026-12-07', '2026-12-21']);
assert.deepStrictEqual(scheduleData.recurrenceDates('2026-12-07', 2, '2026-12-06'), []);
assert.strictEqual(scheduleData.recurrenceDates('2026-12-07', 0, '2027-03-31'), null);
assert.strictEqual(scheduleData.recurrenceDates('2026-12-07', 21, '2027-03-31'), null);
assert.strictEqual(scheduleData.recurrenceDates('2026-01-05', 1, '2031-06-01'), null);
assert.strictEqual(scheduleData.blockDate('2026-12-07', 'wednesday'), '2026-12-09');
assert.strictEqual(scheduleData.dayIdFor('2026-12-07'), 'monday');
assert.strictEqual(scheduleData.mondayISO(scheduleData.parseISODate('2026-12-07')), '2026-12-07');
assert.strictEqual(scheduleData.dayIdFor('2026-12-06'), '');
assert.strictEqual(scheduleData.productionInfo(scheduleData.mondayISO(scheduleData.parseISODate('2027-01-06'))).year, 2027);
assert.strictEqual(scheduleData.productionInfo(scheduleData.mondayISO(scheduleData.parseISODate('2026-12-28'))).week, 53);
assert.deepStrictEqual(scheduleData.recurrenceDates('2026-12-09', 2, '2027-01-06'), [
  '2026-12-09', '2026-12-23', '2027-01-06'
]);
var yearEnd = scheduleData.productionInfo('2026-12-28');
var nextYear = scheduleData.productionInfo('2027-01-04');
assert.strictEqual(yearEnd.year, 2026);
assert.strictEqual(yearEnd.week, 53);
assert.strictEqual(yearEnd.weekCommencing, '2026-12-28');
assert.strictEqual(nextYear.year, 2027);
assert.strictEqual(nextYear.week, 1);
assert.strictEqual(nextYear.weekCommencing, '2027-01-04');
assert.strictEqual(yearEnd.suffix, '653');
assert.strictEqual(nextYear.suffix, '701');
assert.strictEqual(scheduleData.runSuffixFor('2026-12-28'), '653');
assert.strictEqual(scheduleData.runSuffixFor('2027-01-04'), '701');
assert.strictEqual(scheduleData.runSuffixFor('2025-12-29'), '601');
assert.strictEqual(scheduleData.runSuffixFor('2026-01-05'), '602');
assert.strictEqual(scheduleData.mondayISO(scheduleData.parseISODate('2027-01-06')), '2027-01-04');

var singleSegments = scheduleData.blockSegments({
  weekCommencing: '2026-12-07', day: 'monday', startOffset: 60, endOffset: 780,
  schedule: 'production', blockType: 'booking'
});
assert.strictEqual(singleSegments.length, 1);
assert.strictEqual(singleSegments[0].role, 'only');
assert.strictEqual(singleSegments[0].startOffset, 60);
assert.strictEqual(singleSegments[0].endOffset, 780);

var midweek = scheduleData.blockSegments({
  weekCommencing: '2026-12-07', day: 'monday', startOffset: 60, endOffset: 780,
  endDate: '2026-12-09', schedule: 'production', blockType: 'booking'
});
assert.deepStrictEqual(midweek.map(function (segment) { return segment.day + ':' + segment.role; }), [
  'monday:first', 'tuesday:middle', 'wednesday:last'
]);
assert.strictEqual(midweek[0].startOffset, 60);
assert.strictEqual(midweek[0].endOffset, scheduleData.DAY_LENGTH);
assert.strictEqual(midweek[1].startOffset, 0);
assert.strictEqual(midweek[1].endOffset, scheduleData.DAY_LENGTH);
assert.strictEqual(midweek[2].endOffset, 780);
assert.strictEqual(scheduleData.bookingNeedsNight({
  weekCommencing: '2026-12-07', day: 'monday', startOffset: 60, endOffset: 780,
  endDate: '2026-12-09', schedule: 'production', blockType: 'booking'
}), false);
assert.strictEqual(scheduleData.bookingNeedsNight({
  weekCommencing: '2026-12-07', day: 'monday', startOffset: 60, endOffset: 960,
  schedule: 'production', blockType: 'booking'
}), true);
assert.strictEqual(scheduleData.bookingNeedsNight({
  weekCommencing: '2026-12-07', day: 'monday', startOffset: 60, endOffset: 780,
  schedule: 'production', blockType: 'booking'
}), false);

var acrossWeek = scheduleData.blockSegments({
  weekCommencing: '2026-12-21', day: 'saturday', startOffset: 60, endOffset: 780,
  endDate: '2026-12-28', schedule: 'production', blockType: 'booking'
});
assert.deepStrictEqual(acrossWeek.map(function (segment) {
  return segment.weekCommencing + ':' + segment.day;
}), ['2026-12-21:saturday', '2026-12-28:monday']);
assert.strictEqual(scheduleData.productionInfo('2026-12-21').year, 2026);
assert.strictEqual(scheduleData.productionInfo('2026-12-21').week, 52);
assert.strictEqual(scheduleData.productionInfo('2026-12-28').year, 2026);
assert.strictEqual(scheduleData.productionInfo('2026-12-28').week, 53);

var isoExamples = [
  ['2025-12-29', 2026, 1],
  ['2026-01-01', 2026, 1],
  ['2026-01-04', 2026, 1],
  ['2026-01-05', 2026, 2],
  ['2026-12-28', 2026, 53],
  ['2026-12-31', 2026, 53],
  ['2027-01-01', 2026, 53],
  ['2027-01-04', 2027, 1]
];
isoExamples.forEach(function (example) {
  var info = scheduleData.productionInfo(example[0]);
  assert.strictEqual(info.year, example[1], example[0] + ' uses ISO week-year ' + example[1]);
  assert.strictEqual(info.week, example[2], example[0] + ' uses ISO week ' + example[2]);
  assert.strictEqual(scheduleData.weekNumber(scheduleData.parseISODate(example[0])), example[2], example[0] + ' week number');
});
var weeks2025 = scheduleData.productionWeeks(2025);
var weeks2026 = scheduleData.productionWeeks(2026);
var weeks2027 = scheduleData.productionWeeks(2027);
assert.strictEqual(weeks2025.length, 52);
assert.strictEqual(weeks2026.length, 53);
assert.strictEqual(weeks2027.length, 52);
assert.strictEqual(weeks2026[0].weekCommencing, '2025-12-29');
assert.strictEqual(weeks2026[0].week, 1);
assert.strictEqual(weeks2026[52].weekCommencing, '2026-12-28');
assert.strictEqual(weeks2026[52].week, 53);
assert.strictEqual(weeks2027[0].weekCommencing, '2027-01-04');
assert.strictEqual(weeks2027[0].week, 1);
assert.strictEqual(weeks2026[52].suffix, scheduleData.runSuffixFor('2026-12-28'));
assert.deepStrictEqual(scheduleData.blockWeeks({
  weekCommencing: '2026-12-21', day: 'saturday', startOffset: 60, endOffset: 780,
  endDate: '2026-12-28', schedule: 'production', blockType: 'booking'
}), ['2026-12-21', '2026-12-28']);

var series = scheduleData.recurrenceDates('2026-12-07', 2, '2026-12-21');
assert.deepStrictEqual(series, ['2026-12-07', '2026-12-21']);
assert.strictEqual(scheduleData.addDaysISO(series[series.length - 1], 2), '2026-12-23');

const spanned = core.checkedBooking(block({
  startTime: '06:00', endTime: '18:00', endDate: '2026-11-11'
}));
assert.strictEqual(spanned.booking.endDate, '2026-11-11');
assert.strictEqual(core.checkedBooking(block({ endDate: '2026-11-09' })).booking.endDate, '');
assert.ok(core.checkedBooking(block({ endDate: '2026-11-08' })).error);
assert.ok(core.checkedBooking(block({ endDate: '2026-11-15' })).error);
assert.ok(core.checkedBooking(block({ startTime: '18:00', endTime: '10:00' })).error);
assert.strictEqual(core.checkedBooking(block({
  startTime: '18:00', endTime: '10:00', endDate: '2026-11-10'
})).booking.endDate, '2026-11-10');
assert.strictEqual(core.checkedBooking(block()).booking.endDate, '');

var gapped = scheduleData.blockSegments({
  weekCommencing: '2026-12-07', day: 'monday', startOffset: 60, endOffset: 180,
  schedule: 'production', blockType: 'booking',
  periods: [
    { id: 'period-mon-1', date: '2026-12-07', startTime: '06:00', endTime: '08:00' },
    { id: 'period-wed-1', date: '2026-12-09', startTime: '09:00', endTime: '12:00' }
  ]
});
assert.deepStrictEqual(gapped.map(function (segment) { return segment.periodDate + ':' + segment.day; }), [
  '2026-12-07:monday', '2026-12-09:wednesday'
]);
assert.strictEqual(gapped[0].role, 'period');
assert.strictEqual(gapped[1].startOffset, 240);
assert.strictEqual(scheduleData.storedPeriods({
  periods: [
    { id: 'period-mon-1', date: '2026-12-07', startTime: '08:00', endTime: '06:00' },
    { id: 'period-tue-1', date: '2026-12-08', startTime: '06:00', endTime: '08:00' }
  ]
}, 'production', 'booking'), null);
assert.strictEqual(scheduleData.storedPeriods({
  periods: [
    { id: 'period-mon-1', date: '2026-12-07', startTime: '06:00', endTime: '08:00' },
    { id: 'period-mon-2', date: '2026-12-07', startTime: '10:00', endTime: '12:00' }
  ]
}, 'production', 'booking'), null);
assert.strictEqual(scheduleData.storedPeriods({
  periods: [
    { id: 'period-mon-1', date: '2026-12-06', startTime: '06:00', endTime: '08:00' },
    { id: 'period-mon-2', date: '2026-12-07', startTime: '06:00', endTime: '08:00' }
  ]
}, 'production', 'booking'), null);
var shifted = scheduleData.shiftPeriods([
  { id: 'period-mon-1', date: '2026-12-07', startTime: '06:00', endTime: '08:00' },
  { id: 'period-wed-1', date: '2026-12-09', startTime: '09:00', endTime: '12:00' }
], 14);
assert.deepStrictEqual(shifted.map(function (period) { return period.date + ' ' + period.startTime; }), [
  '2026-12-21 06:00', '2026-12-23 09:00'
]);
assert.notStrictEqual(shifted[0].id, 'period-mon-1');
var periodBooking = core.checkedBooking(block({
  periods: [
    { id: 'period-mon-1', date: '2026-12-07', startTime: '06:00', endTime: '08:00' },
    { id: 'period-fri-1', date: '2026-12-11', startTime: '13:00', endTime: '16:00' }
  ]
}));
assert.strictEqual(periodBooking.booking.endDate, '');
assert.strictEqual(periodBooking.booking.day, 'monday');
assert.strictEqual(periodBooking.booking.weekCommencing, '2026-12-07');
assert.strictEqual(periodBooking.booking.periods.length, 2);
assert.strictEqual(periodBooking.booking.periods[1].date, '2026-12-11');
assert.ok(core.checkedBooking(block({
  periods: [
    { id: 'period-mon-1', date: '2026-12-07', startTime: '06:00', endTime: '08:00' },
    { id: 'period-mon-2', date: '2026-12-07', startTime: '10:00', endTime: '12:00' }
  ]
})).error);
var periodChange = sync.planChanges(
  { blocks: [block()], dayNotes: {}, weeks: {} },
  { blocks: [block({ periods: periodBooking.booking.periods })], dayNotes: {}, weeks: {} },
  'block'
);
assert.strictEqual(periodChange.length, 1);
assert.strictEqual(periodChange[0].booking.periods.length, 2);

assert.strictEqual(core.SCHEDULE_SHEET_ID, '1r21tqgkXTFmSM4WlYPq9KFz31rfFHZYI5X9m-pXqk0s');
assert.strictEqual(core.backupFailureMessage('', { message: 'Unauthorized' }), 'Unauthorized');
assert.ok(core.backupFailureMessage('<html><title>Sign in - Google Accounts</title></html>').indexOf('sign-in') !== -1);
assert.ok(core.backupFailureMessage('<html>Script function not found: doPost</html>').indexOf('no schedule backup') !== -1);
assert.ok(core.backupFailureMessage('<html><title>Error</title>Sorry, the file you have requested does not exist.</html>').indexOf('Who has access to Anyone') !== -1);
assert.strictEqual(core.publicScriptUrl('https://script.google.com/a/macros/example.co.uk/s/Abcd/exec'), 'https://script.google.com/macros/s/Abcd/exec');
assert.strictEqual(core.publicScriptUrl('https://script.google.com/macros/u/0/s/Abcd/exec'), 'https://script.google.com/macros/s/Abcd/exec');
assert.strictEqual(core.publicScriptUrl('https://script.google.com/macros/s/Abcd/exec'), 'https://script.google.com/macros/s/Abcd/exec');
assert.strictEqual(core.parseScriptJson('{"ignored":true}{"result":"error","message":"Unauthorized"}').message, 'Unauthorized');
assert.strictEqual(core.scheduledBackupAllowed(new Date('2026-12-06T12:00:00Z')), false);
assert.strictEqual(core.scheduledBackupAllowed(new Date('2026-12-07T03:00:00Z')), true);
assert.strictEqual(core.scheduledBackupAllowed(new Date('2026-06-28T23:30:00Z')), true);
assert.strictEqual(core.sheetShouldWrite(2, 4), true);
assert.strictEqual(core.sheetShouldWrite(4, 4), true);
assert.strictEqual(core.sheetShouldWrite(5, 4), false);

const handlers = require('../netlify/lib/scheduleHandlers');
const yearFn = { handler: handlers.year };
const mutateFn = { handler: handlers.mutate };
const statusFn = { handler: handlers.backupStatus };
const backupNowFn = { handler: handlers.backupNow };

const memory = {};
global.localStorage = {
  getItem: function (key) { return Object.prototype.hasOwnProperty.call(memory, key) ? memory[key] : null; },
  setItem: function (key, value) { memory[key] = String(value); },
  removeItem: function (key) { delete memory[key]; }
};
const keptAppointment = {
  id: 'appt-text1',
  weekCommencing: '2026-11-09',
  day: 'tuesday',
  category: 'engineering',
  startTime: '07:00',
  endTime: '09:00',
  customer: '',
  product: '',
  liquidCode: '',
  packingFormat: '',
  freeText: 'Boiler service',
  volume: null,
  legacyText: '',
  backgroundColour: '#ff0000',
  schedule: 'appointments',
  blockType: 'booking',
  laneSpan: 1,
  endDate: '',
  version: 3
};
memory.scs_schedule_cache_v1 = JSON.stringify({
  '2026': {
    acked: { blocks: [keptAppointment], dayNotes: {}, weeks: {} },
    local: { blocks: [Object.assign({}, keptAppointment, { freeText: '' })], dayNotes: {}, weeks: {} }
  }
});
let replayedAppointment = false;
const originalFetch = global.fetch;
global.fetch = function (url) {
  if (String(url).indexOf('schedule-year') !== -1) {
    return Promise.resolve({
      status: 200,
      ok: true,
      json: function () {
        return Promise.resolve({
          year: 2026,
          bookings: [keptAppointment],
          dayNotes: [],
          weeks: [],
          backup: { configured: true, pending: 0, failed: 0, lastFullAt: null }
        });
      }
    });
  }
  replayedAppointment = true;
  return Promise.resolve({ status: 200, ok: true, json: function () { return Promise.resolve({ results: [] }); } });
};

const replayCheck = scheduleData.loadYear(2026).then(function () {
  assert.strictEqual(replayedAppointment, false);
  assert.strictEqual(scheduleData.getBlock('appt-text1').freeText, 'Boiler service');
  global.fetch = originalFetch;
});

Promise.all([
  replayCheck,
  yearFn.handler({ httpMethod: 'GET', headers: {}, queryStringParameters: { year: '2026' } }),
  mutateFn.handler({ httpMethod: 'POST', headers: {}, body: '{"ops":[]}' }),
  statusFn.handler({ httpMethod: 'GET', headers: {} }),
  backupNowFn.handler({ httpMethod: 'POST', headers: {}, body: '{}' }),
  yearFn.handler({
    httpMethod: 'GET',
    headers: { cookie: session.cookieHeader(expired, false) },
    queryStringParameters: { year: '2026' }
  })
]).then(function (responses) {
  responses.slice(1).forEach(function (response) {
    assert.strictEqual(response.statusCode, 401);
    assert.strictEqual(JSON.parse(response.body).error, 'unauthorised');
  });
  console.log('schedule server checks passed');
}).catch(function (err) {
  console.error(err);
  process.exit(1);
});
