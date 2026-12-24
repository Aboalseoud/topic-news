import test from 'node:test';
import assert from 'node:assert/strict';
import { readXpeng, readHima, readIm, readVoyah, sign } from '../local/readers.mjs';
import { officialCells, powertrain, trimInLatin } from '../lib/official.js';

test('the signs of the sites become standard, optional and missing', () => {
  assert.deepEqual(['S', '标配', '○', '选配', '━', '无', '×', '12.3'].map(sign), ['●', '●', '○', '○', '-', '-', '-', '12.3']);
});

test('Xpeng: circles that are drawn, one cell for all, packs by number', () => {
  const row = (label, ...cells) => `<div class="pc-row "><div class="pc-label">${label}</div><div class="x">${cells.map((c) => `<div class="data-col">${c}</div>`).join('')}</div></div>`;
  const on = '<span class="filled-circle"></span>', maybe = '<span class="empty-circle"></span>';
  const car = readXpeng(`<p></p><div class="section-title">A</div>${row('版本', 'Max', 'Ultra')}${row('零售指导价', '100,000元', '120,000元')}${row('RPA遥控泊车', on, maybe)}${row('按摩', '-', '①')}${row('座位数', '5')}`);
  assert.deepEqual(car.trims.map((t) => [t.name, t.msrp]), [['Max', 100000], ['Ultra', 120000]]);
  assert.deepEqual(car.rows, [['A', 'RPA遥控泊车', ['●', '○']], ['A', '按摩', ['-', '○']], ['A', '座位数', ['5', '5']]]);
});

test('Huawei brands: the table of another car lower on the page is left out', () => {
  const line = (label, ...cells) => `<div class="line"><div>${label}</div><div class="list">${cells.map((c) => `<div class="mc-col-1">${c}</div>`).join('')}</div></div>`;
  const group = (name) => `<div class="line">${name}</div>`;
  const car = readHima(['<p></p>', line('车型', 'M7 后驱', 'M7 四驱'), line('建议零售价', '¥100,000', '¥120,000'), group('外观'), line('颜色', '●', '●'), group('动力'), line('电池容量', '56', '100'), group('外观'), line('颜色', '●'), group('动力'), line('电池容量', '37')].join(''));
  assert.deepEqual(car.rows.filter(([, label]) => label === '电池容量').map(([, , v]) => v), [['56', '100']]);
});

test('IM Motors: options are marks, not text', () => {
  const cell = (...content) => ({ type: 'tableCell', content });
  const text = (t) => cell({ type: 'text', text: t });
  const mark = (option) => cell({ type: 'vehicleOption', attrs: { option } });
  const table = { type: 'table', content: [[text('车型'), text('Max'), text('Ultra')], [text('指导价'), text('200,000'), text('250,000')], [text('座椅按摩'), mark('notSelect'), mark('selected')], [text('抬头显示'), mark('unselect'), mark('selected')]].map((content) => ({ type: 'tableRow', content })) };
  assert.deepEqual(readIm({ data: { blocks: { value: JSON.stringify({ content: [table] }) } } }).rows.map(([, , v]) => v), [['-', '●'], ['○', '●']]);
});

test('Voyah: two values for one price are left out', () => {
  const data = { model: [{ modelCode: 'a', modelName: 'Pro', price: '20万' }], parameter: [{ typeName: 'P', dataList: [{ configName: '系统总功率（kW）', a: '230（两驱）405（四驱）' }, { configName: '哨兵', a: 'special_bp' }] }] };
  assert.deepEqual(readVoyah({ data }).rows.map(([, , v]) => v[0]), ['', '●']);
});

test('motor power, size and car type in the words of other makers', () => {
  const v = (label, value, column) => officialCells([['', label, value]])[column]?.v;
  assert.equal(v('电动机最大功率（kW）', '前：160/后：227', 'power'), 387);
  assert.equal(v('电动机最大功率（kW）', '前：-/后：227', 'power'), 227);
  assert.equal(v('电机最大总功率（kW）', '前123后230', 'power'), 353);
  assert.equal(v('电机峰值功率 (kW)', '310/370', 'power'), undefined);
  assert.equal(v('系统综合功率（kW）/综合扭矩（N·m）', '520/872', 'power'), 520);
  assert.equal(v('整备质量（kg）', '2725 - 2905', 'curb'), undefined);
  assert.equal(v('车身结构', '5门5座SUV', 'body'), 'SUV');
  assert.equal(officialCells([['', '长（mm）', '4886'], ['', '宽（mm）', '1900'], ['', '高（mm）', '1478']]).size.v, '4,886 × 1,900 × 1,478');
  assert.equal(powertrain([['', '增程发电系统', '1.5L发动机+高效发电机'], ['', '油箱容积(L)', '47']]).v, 'REEV');
  assert.equal(trimInLatin('535PLUS换电版（电池租用）').replace(/ \([^]*/, ''), '535PLUS battery swap price without battery');
});

test('ground clearance: without load, and a span when it moves', () => {
  const v = (value, label = '最小离地间隙（mm）') => officialCells([['', label, value]]).ground?.v;
  assert.equal(v('150（满载）/170(空载)'), 170);
  assert.equal(v('170(满载143）'), 170);
  assert.equal(v('空载221'), 221);
  assert.equal(v('210+30'), '210–240 (depends on the suspension)');
  assert.equal(v('136 (19英寸轮毂)/144 (21英寸轮毂)'), '136–144 (depends on the wheels)');
  assert.equal(v('313', '电池包最小离地间隙（mm）'), undefined);
});
