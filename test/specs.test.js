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
  text: `The Leapmotor C99 has official list prices ranging from 105,000 yuan ($15,000) to 140,000 yuan.
The C99 comes with 50 kWh and 70.5 kWh battery packs, offering CLTC ranges of 450 km and 610 km, respectively, up 60 km.
The previous C99 had a 40 kWh battery and a range of 300 km.
It measures 4,700 mm in length, 1,900 mm in width and 1,650 mm in height, with a wheelbase of 2,800 mm.
Its rear-mounted single motor has a maximum power of 160 kW and it can charge from 30% to 80% in 18 minutes.
The top trim features LiDAR, while a refrigerator comes standard on all variants.
The rival Zeekr 7X has a 900 kWh battery and a 999 km range.`,
};

test('specs come from sentences about this car only', () => {
  const row = readSpecs(article);
  assert.deepEqual([row.range.v, row.range.to, row.battery.v, row.battery.to], [450, 610, 50, 70.5]);
  assert.deepEqual([row.msrp.v, row.power.v, row.wheelbase.v, row.size.v], [15000, 160, 2800, '4,700 × 1,900 × 1,650']);
  assert.deepEqual([row.lidar.v, row.fridge?.v ?? null, row.dcfast.v], ['Some trims', 'Some trims', '30–80% in 18 min']);
  assert.ok(article.text.includes(row.range.q));
  assert.equal(row.massage, undefined);
});

test('two articles about one launch become one row', () => {
  const row = readSpecs(article);
  const { range, ...less } = structuredClone(row);
  const table = specTable([{ url: 'https://a.com/1', date: article.date, row: less }, { url: 'https://b.com/2', date: '2026-10-03T08:00:00Z', row }]);
  assert.equal(table.length, 1);
  assert.equal(table[0].range.s, 'https://b.com/2');
});
