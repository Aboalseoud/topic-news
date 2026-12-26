import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { officialCells, powertrain, trimInLatin, withOfficial } from '../lib/official.js';
import { readByd } from '../local/makers.mjs';
import { batteryNames, ratedCycles } from '../local/cycles.mjs';

const values = (lines) => Object.fromEntries(Object.entries(officialCells(lines.map(([label, value]) => ['', label, value]))).map(([k, c]) => [k, c.v]));

test('a maker\'s table becomes the columns of the dashboard', () => {
  assert.deepEqual(values([
    ['CLTC纯电续航里程（km）', '605'], ['电池容量（kWh）', '69.07'], ['前电机最大功率（kW）', '200'], ['后电机最大功率（kW）', '270'], ['长×宽×高（mm）', '4810×1920×1675'],
    ['26英寸W-HUD抬头显示', '●'], ['高感知激光雷达', '○'], ['哨兵模式', '●'], ['50W手机无线充电', '-'], ['主/副驾座椅通风加热', '●'], ['中控屏尺寸（英寸）', '15.6'], ['10%-97%直流快充充电时间（min）', '9'],
    ['天神之眼C-辅助驾驶（DiPilot100）', '●'], ['天神之眼B-辅助驾驶激光版（DiPilot300）', '○'],
  ]), {
    range: 605, battery: 69.07, power: 470, dcfast: '10–97% in 9 min', size: '4,810 × 1,920 × 1,675', centerscreen: 15.6, hud: 'Yes, 26 in W-HUD', wireless: 'No',
    seats: 'Heated and ventilated (front)', sentry: 'Yes', lidar: 'Optional', adas: "God's Eye C",
  });
});

test('the distance of a five-minute charge and phone charging are not mistaken for car numbers', () => {
  assert.deepEqual(values([['充电5分钟续航(km)', '400'], ['手机无线充电功率（W）', '50']]), { wireless: 50 });
});

test('fatigue monitoring: named, only driver monitoring, or missing', () => {
  assert.deepEqual(values([['驾驶员疲劳监测', '●'], ['驾驶员分心监测', '●']]), { fatigue: 'Yes (fatigue and distraction)' });
  assert.deepEqual(values([['DMS疲劳监测', '●']]), { fatigue: 'Yes' });
  assert.deepEqual(values([['DMS驾驶员状态监测系统', '●']]), { fatigue: 'Yes (driver monitoring)' });
  assert.deepEqual(values([['驾驶员疲劳监测', '-']]), { fatigue: 'No' });
});

test('active braking and collision warnings: not low-speed braking or crossing traffic', () => {
  assert.deepEqual(values([['自动紧急制动（AEB）', '●'], ['后向自动紧急制动（RAEB）', '●'], ['前向碰撞预警（FCW）', '●'], ['后向碰撞预警（RCW）', '○']]), { aeb: 'Yes (also in reverse)', fcw: 'Yes', rcw: 'Optional' });
  assert.deepEqual(values([['自动紧急制动（AEB）', '-'], ['前方横向碰撞提醒（FCTA）', '●'], ['后方横向碰撞提醒（RCTA）', '●'], ['变道碰撞预警（LCW）', '●']]), { aeb: 'No' });
  assert.deepEqual(values([['低速紧急制动（MEB）', '●'], ['EBA紧急制动辅助', '●'], ['制动能量回收系统', '●'], ['碰撞自动解锁', '●']]), { aeb: 'Yes (low speed)' });
});

test('English menus count, an English voice assistant does not', () => {
  assert.deepEqual(values([['车机系统语言（中文/英文）', '●']]), { languages: 'Chinese, English' });
  assert.deepEqual(values([['语音系统语言（中文/英文）', '●']]), {});
});

test('what drives the car: the stated type, a range extender, an engine, or neither', () => {
  const type = (lines) => powertrain(lines.map(([l, v]) => ['', l, v]))?.v;
  assert.equal(type([['能源类型', '增程式混动']]), 'REEV');
  assert.equal(type([['动力形式', '插电混动'], ['驾驶模式', '智能/纯电/增程']]), 'PHEV');
  assert.equal(type([['1.5L深蓝超级增程2.0', '●'], ['燃油标号', '92号']]), 'REEV');
  assert.equal(type([['1.5L深蓝超级增程2.0', '-'], ['CLTC纯电续航里程', '530']]), 'EV');
  assert.equal(type([['驾驶模式', '智能/纯电/增程'], ['油箱容积（L）', '60']]), 'PHEV');
});

test('tire sizes: standard, optional, front and rear, or only the wheels', () => {
  assert.deepEqual(values([['轮胎规格', '●225/55 R18\n○245/45 R19']]), { tires: '225/55 R18; optional 245/45 R19' });
  assert.deepEqual(values([['轮胎规格', '前255/50 R20\n后275/45 R20']]), { tires: '255/50 R20 front, 275/45 R20 rear' });
  assert.deepEqual(values([['轮胎规格', '前245/45R21  后265/45R21']]), { tires: '245/45 R21 front, 265/45 R21 rear' });
  assert.deepEqual(values([['轮胎规格', '前/后：265/45 R21']]), { tires: '265/45 R21' });
  assert.deepEqual(values([['前轮胎规格', '225/50 R18'], ['后轮胎规格', '225/50 R18']]), { tires: '225/50 R18' });
  assert.deepEqual(values([['17寸轮辋（225/60R17轮胎）', '-'], ['19寸轮辋（235/45R19轮胎）', '●']]), { tires: '235/45 R19' });
  assert.deepEqual(values([['19英寸轮毂', '●'], ['20英寸轮毂', '-']]), { tires: '19 in wheels' });
});

test('trim names are readable and keep the original', () => {
  assert.equal(trimInLatin('605KM领先型'), '605 km Leading (605KM领先型)');
  assert.equal(trimInLatin('Max'), 'Max');
});

test('a BYD table: prices, the trade-in offer and empty columns', () => {
  const { trims, rows } = readByd({ data: { configs: [
    { name: '车型信息', value: [{ name: '车型', value: ['活力版', '自由版', ''] }, { name: '建议零售价（元）', value: ['65,900', '72900', ''] }, { name: '超级置换价（元）', value: ['62,900', '69,900', ''] }] },
    { name: '■配置', value: [{ name: '哨兵模式', value: ['●', '—', ''] }] },
  ] } });
  assert.deepEqual(trims.map((t) => [t.msrp, t.promo, t.offer]), [[65900, 62900, '超级置换价'], [72900, 69900, '超级置换价']]);
  assert.deepEqual(rows, [['配置', '哨兵模式', ['●', '-']]]);
});

test("the maker's rows replace article rows of the same trims and take what only the article says", () => {
  const cell = (v, s) => ({ v, s, q: String(v) });
  const official = { checked: '2026-12-22', rate: { yuan: 7, date: '2026-12-22' }, rows: [{ site: true, company: 'A', model: 'B', trim: 'Max', year: cell('2026', 'o'), msrp: { ...cell(20000, 'o'), yuan: 140000 }, range: cell(600, 'o') }] };
  const article = { auto: true, company: 'A', model: 'B', trim: 'Trim at 140,000 yuan', yuan: 140000, year: cell('2026', 'n'), launch: cell('2026-06-01', 'n'), msrp: cell(20000, 'n'), range: cell(600, 'n'), frunk: cell(90, 'n') };
  const rows = withOfficial(official, [article]);
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].trim, rows[0].frunk.s, rows[0].range.s], ['Max', 'n', 'o']);
});

test('official.json: every value has a source and plausible numbers', () => {
  const read = (file) => JSON.parse(fs.readFileSync(new URL(file, import.meta.url), 'utf8'));
  const { rows, sources: tables } = read('../official.json');
  // The cycle life of a named battery has its source in facts.json.
  const sources = { ...read('../facts.json').sources, ...tables };
  const limits = { range: [35, 1100], battery: [5, 180], accel: [1.5, 20], power: [18, 1500], topspeed: [90, 400], cameras: [1, 20], centerscreen: [8, 50] };
  assert.ok(rows.length > 380);
  for (const row of rows) {
    for (const [key, c] of Object.entries(row)) {
      if (c?.v == null) continue;
      assert.ok(sources[c.s] && c.q, `${row.model} ${row.trim} ${key}`);
      if (limits[key]) assert.ok(c.v >= limits[key][0] && c.v <= limits[key][1], `${row.model} ${row.trim} ${key} ${c.v}`);
    }
  }
});

test('battery type and maker: said, optional, or known from the name of the battery', () => {
  assert.deepEqual(values([['电池类型', '磷酸铁锂电池，选装 75.4 kWh 时，三元锂电池'], ['电芯品牌', '●中创新航 ○宁德时代']]), { chem: 'LFP; optional NMC (ternary)', cellmaker: 'CALB; optional CATL' });
  assert.deepEqual(values([['电池类型', '第二代刀片电池']]), { chem: 'LFP', cellmaker: 'FinDreams (BYD)' });
  assert.deepEqual(values([['动力电池形式', '国轩高科-磷酸铁锂']]), { chem: 'LFP', cellmaker: 'Gotion' });
  assert.deepEqual(values([['电池品牌', '时代吉利']]), { cellmaker: 'CATL–Geely joint venture' });
  // A carmaker's own name for its battery is not the company that makes it.
  assert.deepEqual(values([['电池技术', '金钟罩电池'], ['宁德时代电芯', '○']]), {});
});

test('cycle life comes from the name of the battery, and only when it is standard', () => {
  const cycles = (lines, fuel) => ratedCycles(batteryNames(lines.map(([label, value]) => ['', label, value])), fuel)?.v;
  assert.equal(cycles([['电池类型', '第二代刀片电池']], 'EV'), 5000);
  assert.equal(cycles([['高安全刀片电池', '-']], 'EV'), undefined);
  assert.equal(cycles([['动力电池品牌', '神盾金砖电池']], 'PHEV'), 4500);
  assert.equal(cycles([['动力电池品牌', '神盾金砖电池']], 'EV'), undefined);
  assert.equal(ratedCycles("Svolt Energy's second-generation short-blade batteries", 'EV'), undefined);
});
