import test from 'node:test';
import assert from 'node:assert/strict';
import { addLinks, linkRows, rowsOf } from '../local/links.mjs';

test('sent links are joined, checked and removed', () => {
  const first = addLinks({}, JSON.stringify({ news: { EVs: ['https://ev.example.com/', 'http://127.0.0.1/', 'javascript:1'] }, channels: ['https://youtube.com/@a', 'https://example.com/'], pages: ['https://maker.example.com/spec'] }));
  assert.deepEqual(first.news.EVs, ['https://ev.example.com/']);
  assert.deepEqual(first.channels, ['https://www.youtube.com/@a']);
  assert.deepEqual(first.pages, { 'https://maker.example.com/spec': { at: 0 } });
  const next = addLinks(first, JSON.stringify({ news: { EVs: ['https://two.example.com/'] }, remove: ['https://ev.example.com/', 'https://maker.example.com/spec', 'https://www.youtube.com/@a'] }));
  assert.deepEqual(next, { news: { EVs: ['https://two.example.com/'] }, channels: [], pages: {} });
  assert.deepEqual(addLinks(next, ''), next);
  assert.throws(() => addLinks(next, 'not json'));
});

// A page as cells: the first column holds the labels.
const page = (rows) => rows.flatMap((row, r) => row.map((s, c) => ({ s, x: c * 300, w: 100, h: 14, y: 5000 - r * 40 })));
const table = page([['Specifications', 'Comfort', 'Design'], ['Battery capacity (kWh)', '49.9', '60.5'], ['WLTP range (km)', '345', '420'], ['Top speed (km/h)', '160', '160'], ['Wheelbase (mm)', '2720', '2720'], ['Kerb weight (kg)', '1680', '1750']]);
const known = { companies: [{ company: 'BYD', url: 'https://www.byd.com/' }], rows: [], today: '2026-12-30' };

test('a carmaker\'s table gives one row for each trim, once', () => {
  const rows = rowsOf({ url: 'https://www.byd.com/eg/atto-9', cells: table, heading: 'ATTO 9 | BYD' }, known);
  assert.deepEqual(rows.map((r) => [r.version, r.company, r.model, r.trim, r.cells.battery.v, r.cells.curb.v]), [['Egypt', 'BYD', 'ATTO 9', 'Comfort', 49.9, 1680], ['Egypt', 'BYD', 'ATTO 9', 'Design', 60.5, 1750]]);
  const links = { pages: { x: { rows: rows.map((r) => ({ ...r, url: 'https://www.byd.com/eg/atto-9' })) } } };
  const made = linkRows(links, [{ version: 'Egypt', company: 'BYD', model: 'Atto 9', trim: 'Design' }]);
  assert.deepEqual(made.rows.map((r) => r.trim), ['Comfort']);
  assert.equal(made.sources[made.rows[0].battery.s].url, 'https://www.byd.com/eg/atto-9');
});

test('a value outside the columns of the trims is not given to all of them', () => {
  const cells = [...table, ...page([['Frunk', '80 L']]).map((c) => ({ ...c, y: 9000 }))];
  assert.ok(rowsOf({ url: 'https://www.byd.com/eg/atto-9', cells, heading: 'ATTO 9 | BYD' }, known).every((r) => !r.cells.frunk));
});

test('a table that does not say which car it is gives an error, not a guess', () => {
  assert.throws(() => rowsOf({ url: 'https://unknown.example.com/', cells: table, heading: 'Compare' }, known), /which car/);
});
