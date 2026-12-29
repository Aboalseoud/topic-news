import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { addFacts } from '../local/build.mjs';

const read = (f) => JSON.parse(fs.readFileSync(new URL(f, import.meta.url), 'utf8'));
const dashboard = read('../dashboard.json');
const squash = (s) => s.replace(/\s+/g, ' ');

test('every number in the dashboard is in the article it links to', () => {
  const { articles } = read('../articles.json');
  const texts = new Map(articles.map((a) => [a.url, squash(`${a.title} \n ${a.blocks.filter((b) => b.text).map((b) => b.text).join(' \n ')}`)]));
  let checked = 0;
  for (const row of dashboard.rows) {
    for (const [key, cell] of Object.entries(row).flatMap(([k, c]) => [[k, c], [k, c?.also ?? '']])) {
      if (typeof cell !== 'object') continue;
      const source = dashboard.sources[cell.s];
      assert.ok(source, `${row.trim} ${key} has no source`);
      if (source.official) continue;
      const text = texts.get(source.url);
      if (!text) continue; // No longer among the collected articles.
      assert.ok(text.includes(squash(cell.q)), `${row.model} ${row.trim}: ${key} is not in ${source.url}`);
      checked++;
    }
  }
  assert.ok(checked > 300);
});

const { costOf, tableRows, rowId, viewText, readView, passes, choicesOf, withLanguages, cleanSource, canOpen } = new Function(`${fs.readFileSync(new URL('../local/dashboard.js', import.meta.url), 'utf8')}; ${fs.readFileSync(new URL('../local/dashboard-edit.js', import.meta.url), 'utf8')}; return { costOf, tableRows, rowId, viewText, readView, passes, choicesOf, withLanguages, cleanSource, canOpen };`)();

test('total cost: tax on the promo price, or on the MSRP without a promo', () => {
  const costs = { shipping: 2700, vat: 14, clearance: 1000 };
  assert.equal(Math.round(costOf({ msrp: { v: 11000 }, promo: { v: 10000 } }, costs).total), 15100);
  assert.equal(Math.round(costOf({ msrp: { v: 10000 } }, costs).total), 15100);
  assert.equal(costOf({}, costs), null);
});

test('total cost: an amount typed for one car comes before the percentage', () => {
  const costs = { shipping: 2700, vat: 14, clearance: 1000 };
  const row = { msrp: { v: 10000 }, vat: { v: 5000 } };
  assert.deepEqual([costOf(row, costs).vat, costOf(row, costs).total], [5000, 18700]);
  assert.equal(costOf({ msrp: { v: 10000 }, vat: { v: 0 } }, costs).total, 13700);
  const inEgp = { msrp: { v: 10000 }, vat: { v: 250000, cur: 'EGP' } };
  assert.equal(costOf(inEgp, costs), null);
  assert.equal(costOf(inEgp, { ...costs, egp: 50 }).total, 18700);
  const base = dashboard.rows[0];
  const edited = tableRows(dashboard, { rows: { [rowId(base)]: { cells: { vat: { v: 5000, links: ['u1'] } } } } }).find((r) => r.id === rowId(base));
  assert.deepEqual([edited.vat.v, edited.vat.mine, edited.vat.links[0].id], [5000, true, 'u1']);
});

test('total cost in Egypt is the local price, in EGP only with a rate', () => {
  const costs = { shipping: 2700, vat: 14, clearance: 1000 };
  const row = { version: 'Egypt', msrp: { v: 1000000, cur: 'EGP' } };
  assert.equal(costOf(row, costs), null);
  assert.equal(costOf(row, { ...costs, egp: 50 }).total, 20000);
});

test('own changes: removed sources, edited values and own rows', () => {
  const plain = tableRows(dashboard, undefined);
  assert.equal(plain.length, dashboard.rows.length);
  assert.equal(new Set(plain.map((r) => r.id)).size, plain.length);
  const base = dashboard.rows[0];
  const id = rowId(base);
  const find = (edits) => tableRows(dashboard, edits).find((r) => r.id === id);
  assert.equal(find({ removed: [base.range.s] }).range, null);
  const changed = find({ rows: { [id]: { cells: { range: { v: 999, links: ['u1'] } } } } });
  assert.deepEqual([changed.range.v, changed.range.mine, changed.range.links[0].id], [999, true, 'u1']);
  assert.equal(changed.battery.v, base.battery.v);
  const linked = find({ rows: { [id]: { cells: { range: { v: base.range.v, links: [base.range.s, 'u1'] } } } } });
  assert.deepEqual([linked.range.mine, linked.range.links.length, linked.range.links[0].q], [undefined, 2, base.range.q]);
  assert.equal(tableRows(dashboard, { rows: { u5: { own: true, version: 'Egypt', company: 'BYD', model: 'X', trim: 'Y', cells: {} } } }).length, plain.length + 1);
});

test('changes to a row that the update job has replaced stay visible', () => {
  const edit = { version: 'Chinese', company: 'Zeekr', model: '7X', trim: 'All trims', cells: { range: { v: 700, links: [] } } };
  const row = tableRows(dashboard, { rows: { 'Zeekr|7X|All trims|2026': edit } }).at(-1);
  assert.deepEqual([row.model, row.range.v, row.own], ['7X', 700, true]);
});

test('a shared link gives the same filters, order and costs', () => {
  const usual = { shipping: 2700, vat: 14, clearance: 1000 };
  const picked = { checks: { company: ['BYD', 'Lynk & Co'], trim: ['Max, 2026 & Pro'], lidar: ['Yes'] }, limits: { range: { min: 500, max: null }, total: { max: 30000 } }, sort: { key: 'total', down: false } };
  const view = readView(viewText(picked, { ...usual, vat: 0, price: 'msrp' }, usual));
  assert.deepEqual(view, { checks: picked.checks, limits: { range: { min: 500, max: null }, total: { min: null, max: 30000 } }, sort: picked.sort, costs: { vat: 0, price: 'msrp' } });
  assert.deepEqual(readView('view=1&__proto__=x&min.range=abc&highest=trim&cost.vat=-5'), { checks: {}, limits: {}, sort: null, costs: {} });
});

test('a car with two system languages is found by each of them', () => {
  const row = { languages: { v: 'Chinese, english' } };
  assert.deepEqual(choicesOf(row, 'languages'), ['Chinese', 'English']);
  assert.deepEqual(choicesOf({}, 'languages'), ['Not stated']);
  const found = (chosen) => passes(row, { checks: { languages: chosen }, limits: {} }, {});
  assert.deepEqual([found(['English']), found(['Arabic', 'Chinese']), found(['Arabic'])], [true, true, false]);
});

test('Yes and No of the old English column become languages, also in links', () => {
  const cell = (v) => ({ english: { v, links: ['u1'] } });
  const rows = withLanguages({ a: { cells: cell('Yes') }, b: { cells: cell('No') }, c: { cells: { range: { v: 1, links: [] } } } });
  assert.deepEqual(rows.a.cells, { languages: { v: 'Chinese, English', links: ['u1'] } });
  assert.equal(rows.b.cells.languages.v, 'Chinese');
  assert.deepEqual(readView('view=1&english=Yes').checks, { languages: ['English'] });
});

test('what was looked up fills gaps and quotes its article', () => {
  const facts = read('../facts.json');
  const { articles } = read('../articles.json');
  const texts = new Map(articles.map((a) => [a.url, squash(`${a.title} \n ${a.blocks.filter((b) => b.text).map((b) => b.text).join(' \n ')}`)]));
  for (const { company, models, year, fix, when, ...cells } of facts.cells) {
    for (const cell of Object.values(cells)) {
      const text = texts.get(facts.sources[cell.s].url);
      if (text) assert.ok(text.includes(squash(cell.q)), `${company} ${models[0]}`);
    }
  }
  const rows = [{ company: 'A', model: 'X', body: { v: 'SUV' } }, { company: 'A', model: 'X' }];
  addFacts(rows, { cells: [{ company: 'A', models: ['X'], body: { v: 'Sedan' } }] });
  assert.deepEqual(rows.map((r) => r.body.v), ['SUV', 'Sedan']);
  // Only for one powertrain and one size of battery.
  const cars = [['EV', 95], ['EV', 103], ['PHEV', 95]].map(([fuel, kwh]) => ({ company: 'A', model: 'X', powertype: { v: fuel }, battery: { v: kwh } }));
  addFacts(cars, { cells: [{ company: 'A', models: ['X'], when: { fuel: 'EV', battery: [95, 95] }, chem: { v: 'LFP' } }] });
  assert.deepEqual(cars.map((r) => r.chem?.v), ['LFP', undefined, undefined]);
});

test('driver assistance is filtered by the name of the system and by its level', () => {
  const names = (v) => choicesOf({ adas: { v } }, 'adas')[0];
  assert.equal(names('Qiankun ADS 5.0'), names('Huawei Qiankun ADS 5'));
  assert.equal(names('Falcon 700PLUS'), names('Falcon 700+'));
  assert.notEqual(names('Huawei Qiankun ADS 5 Pro'), names('Huawei Qiankun ADS 5'));
  assert.equal(names("None (no God's Eye C)"), 'None');
  assert.deepEqual(choicesOf({ level: { v: 'L3-ready' } }, 'level'), ['L3-ready']);
  assert.deepEqual(choicesOf({}, 'level'), ['Not stated']);
});

test('a "Not stated" value can be typed, with details of its source', () => {
  const base = dashboard.rows.find((r) => !r.sentry);
  const cell = { v: 'Yes', links: ['u1'], details: 'Page 12' };
  const plain = tableRows(dashboard, undefined).find((r) => r.id === rowId(base));
  assert.equal(canOpen(plain.sentry, 'sentry'), true);
  assert.equal(canOpen({ v: 510 }, 'range'), false);
  assert.equal(canOpen(null, 'total'), false);
  const row = tableRows(dashboard, { rows: { [rowId(base)]: { cells: { sentry: cell } } } }).find((r) => r.id === rowId(base));
  assert.deepEqual([row.sentry.v, row.sentry.mine, row.sentry.details, row.sentry.links[0].id], ['Yes', true, 'Page 12', 'u1']);
  assert.equal(canOpen(row.sentry, 'sentry'), true);
  assert.ok(choicesOf(row, 'sentry').includes('Yes'));
});

test('a backup keeps the name and date of a source, but no unsafe link', () => {
  assert.deepEqual(cleanSource({ name: 'Showroom', date: '2026-12-01', added: 'x' }), { name: 'Showroom', added: 'x', date: '2026-12-01' });
  assert.equal('date' in cleanSource({ name: 'A', date: '<b>' }), false);
  assert.throws(() => cleanSource({ name: 'A', url: 'javascript:alert(1)' }));
});
