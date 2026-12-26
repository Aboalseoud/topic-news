import test from 'node:test';
import assert from 'node:assert/strict';
import { carInTitle, isLaunch, readSpecs, specTable } from '../lib/specs.js';

test('company and model come from the headline', () => {
  const cases = {
    "Huawei-backed Aito launches updated M9 SUV to target premium buyers": 'Aito M9',
    'BYD launches larger second-gen Seagull from $9,810, adds flash charging': 'BYD Seagull',
    "Chery's iCar V25 EREV officially launched in China, starting at 17,900 USD": 'iCar V25',
    'GWM launches Wey V8X hybrid SUV with starting price of about $33,410': 'GWM Wey V8X',
    'VW updates ID. UNYX 08 in China': 'Volkswagen ID. UNYX 08',
  };
  for (const [title, car] of Object.entries(cases)) {
    const found = carInTitle(title);
    assert.equal(`${found?.company} ${found?.model}`, car);
  }
  assert.equal(isLaunch('Zeekr to launch 9X in Europe'), false);
});

const article = {
  title: 'Leapmotor launches C99 electric SUV in China starting at $15,000',
  date: '2026-10-01T08:00:00Z',
  text: `The Leapmotor C99 has official list prices ranging from 105,000 yuan ($15,000) to 139,300 yuan.
The C99 comes with 50 kWh and 70.5 kWh battery packs, offering CLTC ranges of 450 km and 610 km, respectively, up 60 km.
The previous C99 had a 40 kWh battery and a range of 300 km.
It measures 4,700 mm in length, 1,900 mm in width and 1,650 mm in height, with a wheelbase of 2,800 mm.
Its rear-mounted single motor has a maximum power of 160 kW and it can charge from 30% to 80% in 18 minutes.
The top trim features LiDAR, while a refrigerator comes standard on all variants.
The rival Zeekr 7X has a 900 kWh battery and a 999 km range.`,
};

test('a price range gives an entry and a top trim, and unclear values stay unclear', () => {
  const { trims, unclear } = readSpecs(article);
  assert.deepEqual(trims.map((t) => [t.end, t.cells.msrp.v]), [['Entry', 15000], ['Top', 19900]]);
  for (const t of trims) assert.deepEqual([t.cells.range, t.cells.power.v, t.cells.wheelbase.v, t.cells.size.v, t.cells.dcfast.v, t.cells.fridge.v, t.cells.massage], [undefined, 160, 2800, '4,700 × 1,900 × 1,650', '30–80% in 18 min', 'Yes', undefined]);
  assert.deepEqual([unclear.range.differs, unclear.battery.differs], ['450 / 610', '50 / 70.5']);
  assert.ok(article.text.includes(unclear.range.q));
  assert.deepEqual(trims.map((t) => t.cells.lidar?.v), [undefined, 'Yes']);
});

const named = {
  title: 'Leapmotor launches C98 electric SUV in China starting at $15,000',
  date: '2026-10-01T08:00:00Z',
  text: `The C98 is offered in three variants -- 450 Pro, 610 Max and 610 Ultra -- with starting prices of RMB 105,000 ($15,000), RMB 118,300, and RMB 139,300 respectively.
The 450 Pro has a 50 kWh battery and a CLTC range of 450 km, while the 610 Max and 610 Ultra have a 70.5 kWh battery and a CLTC range of 610 km.
The Leapmotor C98 has a top speed of 180 km/h and an 8.8-inch instrument cluster next to a 14.6-inch central touchscreen.
The C98 measures 4,700 mm in length, 1,900 mm in width and 1,650 mm in height.
The entry-level 450 Pro and 610 Max variants have a 160 kW motor.
The 610 Ultra adds Sentry Mode, 11 cameras and a 50W wireless phone charger.`,
};

test('each named trim has its own specs', () => {
  const { trims } = readSpecs(named);
  const column = (key) => trims.map((t) => t.cells[key]?.v);
  assert.deepEqual(trims.map((t) => t.name), ['450 Pro', '610 Max', '610 Ultra']);
  assert.deepEqual(column('msrp'), [15000, 16900, 19900]);
  assert.deepEqual(column('range'), [450, 610, 610]);
  assert.deepEqual(column('battery'), [50, 70.5, 70.5]);
  assert.deepEqual([column('topspeed'), column('driverscreen'), column('centerscreen')], [[180, 180, 180], [8.8, 8.8, 8.8], [14.6, 14.6, 14.6]]);
  assert.deepEqual(column('power'), [160, 160, undefined]);
  assert.deepEqual([column('sentry'), column('cameras'), column('wireless')], [[undefined, undefined, 'Yes'], [undefined, undefined, 11], [undefined, undefined, 50]]);
});

test('a table in the article gives one row for each of its lines', () => {
  const { trims } = readSpecs({ ...named, text: `The C98 has a CLTC range of up to 610 km.\nThe C98 measures 4,700 mm in length, 1,900 mm in width and 1,650 mm in height, with a wheelbase of 2,800 mm.\nTrim | Price (RMB) | Battery (kWh) | CLTC range (km) | ADAS\nPro | 105,000 | 50 | 450 | no LiDAR\nMax | 139,300 | 70.5 | 610 | 1 LiDAR, 11 cameras\nThe C98 starts at 105,000 yuan ($15,000).` });
  assert.deepEqual(trims.map((t) => [t.name, t.cells.msrp.v, t.cells.battery.v, t.cells.range.v, t.cells.lidar.v]), [['Pro', 15000, 50, 450, 'No'], ['Max', 19900, 70.5, 610, 'Yes']]);
});

test('two articles about one launch become one set of rows', () => {
  const row = readSpecs(named);
  const less = structuredClone(row);
  for (const t of less.trims) { t.name = null; delete t.cells.range; }
  const table = specTable([{ url: 'https://a.com/1', date: named.date, row: less }, { url: 'https://b.com/2', date: '2026-10-03T08:00:00Z', row }]);
  assert.deepEqual(table.map((r) => r.trim), ['450 Pro', '610 Max', '610 Ultra']);
  assert.equal(table[0].range.s, 'https://b.com/2');
});

test('car type and powertrain come with the sentence that says them', () => {
  const said = (title, text = '') => { const t = readSpecs({ ...named, title, text: `${named.text}\n${text}` }).trims[0].cells; return [t.body?.v, t.powertype?.v]; };
  assert.deepEqual(said('Leapmotor launches C98 electric SUV from $15,000'), ['SUV', 'EV']);
  assert.deepEqual(said('Leapmotor launches C98 from $15,000', 'The C98 is a compact all-electric hatchback for the city.'), ['Hatchback', 'EV']);
  assert.deepEqual(said('Leapmotor launches C98 from $15,000', 'It joins the sedans of the brand.'), [undefined, 'EV']);
  assert.equal(said('Leapmotor launches C98 EREV shooting brake from $15,000')[1], 'REEV');
});

test('battery type and maker come from sentences about this car\'s battery', () => {
  const said = (text) => { const t = readSpecs({ ...named, text: `${named.text}\n${text}` }).trims.map((x) => [x.cells.chem?.v, x.cells.cellmaker?.v]); return new Set(t.map(String)).size === 1 ? t[0] : t; };
  assert.deepEqual(said('It comes standard with a lithium iron phosphate (LFP) battery from CATL (HKEX: 3750).'), ['LFP', 'CATL']);
  assert.deepEqual(said('The model uses ternary lithium battery packs from a joint venture between CATL and Geely.'), ['NMC (ternary)', 'CATL–Geely joint venture']);
  assert.deepEqual(said('The brand, backed by CATL, sells battery cars.'), [undefined, undefined]);
  // What the two cheaper trims have, the third does not.
  assert.deepEqual(said('The two lower-priced variants use battery cells from Zenergy.').map((x) => x[1]), ['Zenergy', 'Zenergy', undefined]);
});

test('cycle life is a rated number of cycles, not a capacity after some cycles', () => {
  const said = (text) => readSpecs({ ...named, text: `${named.text}\n${text}` }).trims[0].cells.cycles?.v;
  assert.equal(said('Its LFP battery pack is rated for over 5,000 charge cycles.'), 5000);
  assert.equal(said('The battery has a cycle life of up to 3,500.'), 3500);
  assert.equal(said('The battery retains 90% of its capacity after 1,000 cycles.'), undefined);
});

test('a car designed for Level 3 is not said to drive at Level 3', () => {
  const said = (text) => readSpecs({ ...named, text: `${named.text}\n${text}` }).trims[0].cells.level?.v;
  assert.equal(said('The C98 has an architecture designed for Level 3 autonomous driving.'), 'L3-ready');
  assert.equal(said('The C98 comes with L2+ driver assistance.'), 'L2+');
  assert.equal(said('Space becomes important as L3 and L4 autonomous driving advances.'), undefined);
});

test('active braking and collision warnings in an article, not a brake test', () => {
  const read = (line) => readSpecs({ ...named, text: `${named.text}\n${line}` }).trims.map((t) => ['aeb', 'fcw', 'rcw'].map((k) => t.cells[k]?.v));
  assert.deepEqual(read('The C98 comes standard with automatic emergency braking, forward collision warning and rear collision warning.')[0], ['Yes', 'Yes', 'Yes']);
  assert.deepEqual(read('The Leapmotor C98 stopped in 36 meters during emergency braking from 100 km/h.')[0], [undefined, undefined, undefined]);
});
