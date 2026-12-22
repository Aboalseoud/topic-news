import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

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

const { costOf, tableRows, rowId } = new Function(`${fs.readFileSync(new URL('../local/dashboard.js', import.meta.url), 'utf8')}; return { costOf, tableRows, rowId };`)();

test('total cost: tax on the promo price, or on the MSRP without a promo', () => {
  const costs = { shipping: 2700, vat: 14, clearance: 1000 };
  assert.equal(Math.round(costOf({ msrp: { v: 11000 }, promo: { v: 10000 } }, costs).total), 15100);
  assert.equal(Math.round(costOf({ msrp: { v: 10000 } }, costs).total), 15100);
  assert.equal(costOf({}, costs), null);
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
