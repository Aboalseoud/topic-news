import test from 'node:test';
import assert from 'node:assert/strict';
import * as official from '../lib/official.js';
import { digitCodes, englishCells, joinCells, pageCells, pdfSpecs, share } from '../lib/pdfspecs.js';

// A page as pdf.js gives it: rows of [x, text] from the top, 12 points apart.
const page = (rows, n = 1) => ({ n, glyphs: [], marks: [], items: rows.flatMap((row, i) => row.map(([x, s]) => ({ s, x: x - s.length * 2, y: 800 - i * 12, w: s.length * 4, h: 8 }))) });
const label = (s) => [20 + s.length * 2, s];
const read = (...pages) => pdfSpecs(pageCells(pages), official);
const values = (trim) => Object.fromEntries(Object.entries(trim.cells).map(([k, c]) => [k, c.v]));

const table = [
  [label('Battery'), [300, 'Comfort'], [400, 'Dynamic']],
  [label('Battery capacity (kWh)'), [300, '51.1'], [400, '64.8']],
  [label('Battery type'), [350, 'Blade Battery (LFP)']],
  [label('Electric range - combined WLTP (km)'), [300, '345'], [400, '430']],
  [label('Max. power (kW)'), [300, '130'], [400, '150']],
  [label('Drive type'), [300, 'FWD'], [400, 'AWD']],
  [label('Top speed (mph)'), [350, '99']],
  [label('Automatic Emergency Braking (AEB)'), [300, '●'], [400, '●']],
  [label('W-HUD'), [300, '—'], [400, '●']],
  [label('17" alloy wheels'), [300, '●'], [400, '—']],
];

test('a table with two trims: own values, values for both, and dots', () => {
  const { trims } = read(page(table));
  assert.deepEqual(trims.map((t) => t.name), ['Comfort', 'Dynamic']);
  assert.deepEqual(values(trims[0]), { battery: 51.1, chem: 'LFP', power: 130, topspeed: 159, aeb: 'Yes', hud: 'No', tires: '17 in wheels', other: 'WLTP range 345 km, front-wheel drive' });
  assert.deepEqual(values(trims[1]), { battery: 64.8, chem: 'LFP', power: 150, topspeed: 159, aeb: 'Yes', hud: 'Yes', other: 'WLTP range 430 km, all-wheel drive' });
  assert.equal(trims[0].cells.battery.q, 'Battery capacity (kWh): 51.1');
});

test('a table that goes on without its names on the next page', () => {
  const { trims } = read(page(table), page([[label('Kerb weight (kg)'), [300, '1,590'], [400, '1,720']], [label('Boot volume - seats up/down (L)'), [300, '400/1340'], [400, '450/1370']]], 2));
  assert.deepEqual(trims.map((t) => [t.cells.curb.v, t.cells.trunk.v, t.cells.trunkfold.v, t.cells.curb.page]), [[1590, 400, 1340, 2], [1720, 450, 1370, 2]]);
});

test('two tables side by side keep their own labels', () => {
  const { trims } = read(page([
    [label('Safety'), [200, 'Pro'], [260, 'Max'], [330, 'Weight'], [500, 'Pro'], [560, 'Max']],
    [label('Rear Collision Warning (RCW)'), [200, '●'], [260, '●'], [360, 'Curb weight (kg)'], [500, '1600'], [560, '1700']],
    [label('Forward Collision Warning'), [200, '—'], [260, '●'], [360, 'Wheelbase (mm)'], [500, '2700'], [560, '2700']],
    [label('Tyre pressure monitoring'), [200, '●'], [260, '●'], [360, 'Frunk (L)'], [500, '101'], [560, '101']],
  ]));
  assert.deepEqual(values(trims[0]), { rcw: 'Yes', fcw: 'No', tpms: 'Yes', curb: 1600, wheelbase: 2700, frunk: 101 });
  assert.equal(trims[1].cells.curb.v, 1700);
});

test('a sheet for one car, without columns for trims', () => {
  const { trims } = read(page([[label('Technical data')], [label('CLTC range (km)'), [250, '510']], [label('Length'), [250, '4455']], [label('Width'), [250, '1875']], [label('Height'), [250, '1615']], [label('0-100 km/h (s)'), [250, '5.5']]]));
  assert.equal(trims.length, 1);
  assert.deepEqual(values(trims[0]), { range: 510, accel: 5.5, size: '4,455 × 1,875 × 1,615' });
});

test('a Chinese table goes through the rules for the makers\' tables', () => {
  const { chinese, trims } = read(page([
    [label('车型'), [300, '舒适型'], [400, '豪华型']],
    [label('CLTC纯电续航里程(km)'), [300, '401'], [400, '501']],
    [label('整备质量(kg)'), [300, '1540'], [400, '1600']],
    [label('自动紧急制动（AEB）'), [300, '-'], [400, '●']],
  ]));
  assert.equal(chinese, true);
  assert.deepEqual(trims.map((t) => [t.cells.range.v, t.cells.curb.v, t.cells.aeb.v]), [[401, 1540, 'No'], [501, 1600, 'Yes']]);
});

test('one dot under the middle of three trims is not a dot for all', () => {
  const at = (x, s = '●') => ({ x: x - 2, w: 4, s });
  assert.equal(share([100, 200, 300], [at(200)]), null);
  assert.deepEqual(share([100, 200, 300], [at(200, '2620')]), [0, 0, 0]);
  assert.deepEqual(share([100, 200, 300, 400], [at(150, '51'), at(350, '64')]), [0, 0, 1, 1]);
  assert.deepEqual(share([100, 200, 300], [at(100), at(300)]), [0, null, 1]);
});

test('digits without names are read only when all ten are there, in order', () => {
  const glyphs = (codes) => codes.map((code) => ({ font: 'a', code, width: 139 }));
  assert.equal(digitCodes(glyphs([59, 50, 51, 52, 53, 54, 55, 56, 57, 58])), 50);
  assert.equal(digitCodes(glyphs([50, 51, 52, 53])), null);
  assert.equal(digitCodes(glyphs([50, 51, 52, 53, 54, 55, 56, 57, 58, 70])), null);
  assert.deepEqual(englishCells([{ group: '', label: 'Battery capacity (kWh)', value: '\ufffd\ufffd.\ufffd', page: 1 }]), {});
});

test('the pieces of one phrase become one cell, without the footnote number', () => {
  const cells = joinCells([{ s: 'Battery', x: 10, y: 100, w: 30, h: 8 }, { s: 'capacity', x: 42, y: 100, w: 32, h: 8 }, { s: '2', x: 75, y: 103, w: 3, h: 4.7 }, { s: '51.1', x: 300, y: 100, w: 15, h: 8 }]);
  assert.deepEqual(cells.map((c) => c.s), ['Battery capacity', '51.1']);
});

test('fuel use, a front motor and efficiency in miles are not taken for other values', () => {
  const rows = [['Combined fuel consumption (L/100 km)', '5.1'], ['Front motor max. power (kW)', '100'], ['Consumption - combined (miles/kWh)', '6.09'], ['Max. AC charging power (kW)', '11'], ['Wall charger power (kW)', '3.5']];
  assert.deepEqual(englishCells(rows.map(([l, value]) => ({ group: '', label: l, value, page: 1 }))), {});
});
