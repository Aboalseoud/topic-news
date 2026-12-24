// Reads the specification tables that were saved from the carmakers' own
// sites, and writes official.json: node local/makers.mjs <folder>
// The folder holds one file per car: geely-<page>.html, aion-<id>.json,
// avatr-<car>.html, deepal-<car>.json, nevo-<car>.json, nevo-models.json,
// byd-<goods id>.json, and the files of the cars in maker-cars.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { specTable } from '../lib/specs.js';
import { officialCells, powertrain, trimInLatin } from '../lib/official.js';
import { batteryNames, ratedCycles } from './cycles.mjs';
import { READERS, fill, plain, readWuling, sign, yuan } from './readers.mjs';
import MORE from './maker-cars.mjs';

const key = (name) => name.toLowerCase().replace(/＋/g, '+').replace(/&nbsp;|\s|km|版/g, '');

// "230km" above "230 两驱激光版" says the same distance twice.
const repeats = (head, next) => /km$/i.test(head) && next?.replace(/\s/g, '').startsWith(/(\d+)\s*km$/i.exec(head)[1]);

export function readGeely(html) {
  const at = html.indexOf('{', html.indexOf('window.configJson'));
  let [depth, end, quoted] = [0, at, false];
  for (; end < html.length; end++) {
    const c = html[end];
    if (quoted) { if (c === '\\') end++; else if (c === '"') quoted = false; } else if (c === '"') quoted = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) break;
  }
  const json = JSON.parse(html.slice(at, end + 1).replace(/"(?:[^"\\]|\\[^])*"/g, (s) => s.replace(/[\n\r\t]/g, ' ')).replace(/,(\s*[}\]])/g, '$1'));
  const heads = json.fixedHeader;
  const n = Math.max(...heads.map((h) => h.data.length), ...json.configuration.flatMap((g) => g.data.map((r) => r.data.length)));
  const names = heads.filter((h) => !/价/.test(h.name)).map((h) => fill(h.data, n).map((v) => (v === '-' ? '' : v)));
  // The cards above the table, which often have the only prices.
  const cards = [...html.matchAll(/class="model"[^>]*>([^]*?)<\/div>\s*<div class="guidance"[^>]*>([^]*?)<\/div>\s*<div class="prize"[^>]*>([^]*?)<\/div>/g)].map((m) => ({ name: key(plain(m[1])), promo: /限时|先享/.test(m[2]), yuan: yuan(plain(m[3])) }));
  const price = (find) => heads.find((h) => find.test(h.name))?.data.map(yuan) ?? [];
  const list = price(/^(?!.*限时).*价/);
  const promo = price(/限时/);
  const trims = names[0].map((_, i) => ({ name: [...new Set(names.map((l) => l[i].replace(/\s+/g, ' ').trim()))].filter((v, k, all) => v && !repeats(v, all[k + 1])).join(' '), msrp: list[i] ?? null, promo: promo[i] ?? null }));
  for (const t of trims) {
    const card = cards.find((c) => c.name === key(t.name)) ?? cards.find((c) => !/^\d/.test(c.name) && key(t.name).endsWith(c.name));
    if (card) t[card.promo ? 'promo' : 'msrp'] ??= card.yuan;
  }
  return {
    trims,
    rows: json.configuration.flatMap((g) => g.data.map((r) => [g.name, r.name, fill(r.data, n)])),
  };
}

export function readAion(json) {
  const { tHead, tBody, carName } = json.data;
  return {
    car: carName,
    trims: tHead.map((t) => ({ name: t.modelName.replace(/\s+/g, ' ').trim(), msrp: yuan(t.price), promo: null })),
    rows: tBody.filter((g) => g.type !== '备注').flatMap((g) => g.tdList.map(([label, ...cells]) => [g.type, plain(label.text), cells.flatMap((c) => Array(Number(c.colspan) || 1).fill(sign(plain(c.text))))])),
  };
}

export function readAvatr(html) {
  const icons = { 1: '●', 2: '○', 3: '-' };
  const cell = (part) => sign(part.split('ConfigurationPC_enum-item__').slice(part.includes('ConfigurationPC_enum-item__') ? 1 : 0)
    .map((item) => `${icons[/value-icon_(\d)/.exec(item)?.[1]] ?? ''}${plain(item.replace(/^[^>]*>/, ''))}`).filter(Boolean).join('\n') || '-');
  const rows = [];
  let group = '';
  for (const part of html.split(/(?=<p class="ConfigurationPC_group-name|<section class="ConfigurationPC_params-row)/).slice(1)) {
    if (part.startsWith('<p')) { group = plain(part.slice(0, part.indexOf('</p>'))); continue; }
    const [name, ...values] = part.slice(0, part.indexOf('</section>')).split('<div class="ConfigurationPC_params-value__');
    rows.push([group, plain(name), values.map(cell)]);
  }
  const names = rows.shift()[2];
  const prices = rows.shift()[2];
  return { trims: names.map((name, i) => ({ name, msrp: yuan(prices[i]), promo: null })), rows };
}

export function readDeepal(list) {
  const names = list.find((r) => r[0] === '版本名称').slice(1);
  const lines = fill(list.find((r) => r[0] === '组名称')?.slice(1) ?? [], names.length);
  const prices = list.find((r) => /指导价/.test(r[0]))?.slice(1) ?? [];
  const rows = [];
  let group = '';
  for (const [label, ...cells] of list) {
    if (cells.every((c) => !c)) group = label;
    else if (!/^(?:官网页面|组名称|版本名称|市场指导价)$/.test(label)) rows.push([group, label.split('$#$').join(' '), names.map((_, i) => sign(cells[i]))]);
  }
  return { title: list[0][1], trims: names.map((name, i) => ({ name: name.trim(), line: lines[i], msrp: yuan(prices[i]), promo: null })), rows };
}

export function readNevo(json, model) {
  const rows = [];
  const walk = (group, items) => {
    for (const { config_name: label, config_value: value } of items) {
      if (Array.isArray(value) && typeof value[0] === 'object' && value[0]) walk(`${group} ${label}`, value);
      else if (Array.isArray(value)) rows.push([group, label.trim(), value.map(sign)]);
    }
  };
  for (const g of json.data) walk(g.config_name, g.config_value);
  return { trims: model.children.map((t) => ({ name: t.car_type_name.trim(), msrp: yuan(t.car_type_price), promo: null })), rows };
}

export function readByd(json) {
  const [head, ...groups] = json.data.configs;
  const lines = head.value.map((r) => ({ label: r.name.replace(/\s/g, ''), cells: r.value.map((c) => String(c ?? '').trim()) }));
  const names = lines[0].cells.map((name, i) => ({ name, i })).filter((t) => t.name);
  const offer = lines.slice(1).find((l) => /限时|置换|权益|优享/.test(l.label));
  const list = lines.slice(1).find((l) => l !== offer && /价/.test(l.label));
  const clean = (text) => String(text ?? '').replace(/^■/, '').trim();
  return {
    title: head.name,
    trims: names.map(({ name, i }) => ({ name: name.replace(/\s+/g, ' '), msrp: yuan(list?.cells[i]), promo: yuan(offer?.cells[i]), offer: offer?.label.replace(/（元）|\(元\)/, '') })),
    rows: groups.flatMap((g) => g.value.map((r) => [clean(g.name), clean(r.name), names.map(({ i }) => sign(String(r.value[i] ?? '')))])),
  };
}

// Every table in the folder, in one form.
export function readFolder(folder) {
  const read = (f) => fs.readFileSync(path.join(folder, f), 'utf8');
  const models = JSON.parse(read('nevo-models.json')).data.flatMap((g) => g.carModels);
  return fs.readdirSync(folder).sort().flatMap((file) => {
    const [, maker, id] = /^([a-z]+)-(.+)\.\w+$/.exec(file) ?? [];
    if (id === 'models') return [];
    if (maker === 'sgmw') return [...readWuling(read(file), (name) => MORE[`sgmw-${name}`]?.url.endsWith(id))].map(([name, car]) => ({ maker, id: name, ...car }));
    if (READERS[maker]) return MORE[`${maker}-${id}`] ? [{ maker, id, ...READERS[maker](file.endsWith('.json') ? JSON.parse(read(file)) : read(file)) }] : [];
    const car = maker === 'geely' ? readGeely(read(file)) : maker === 'aion' ? readAion(JSON.parse(read(file))) : maker === 'avatr' ? readAvatr(read(file))
      : maker === 'deepal' ? readDeepal(JSON.parse(read(file))) : maker === 'nevo' ? readNevo(JSON.parse(read(file)), models.find((m) => m.car_model_name === `长安启源${id}`)) : maker === 'byd' ? readByd(JSON.parse(read(file))) : null;
    return car && CARS[`${maker}-${id}`] ? [{ maker, id, ...car }] : [];
  });
}

// What the tables leave out: the English name, and the launch of this version
// with the article that reports it. "year" is only given where the site, or a
// launch article with the same trims or prices, says it.
const NEWS = 'https://cnevpost.com/';
const CARS = {
  'avatr-06': { year: '2026' }, 'avatr-06T': { year: '2026' }, 'avatr-07L': { year: '2026' }, 'avatr-11': { year: '2025' },
  'avatr-07': { said: '2026款' },
  'avatr-12': { launch: ['2026-04-08', `${NEWS}2026/04/09/avatr-launches-updated-12-begins-pre-sales-06t/`, 'The new Avatr 12 was rolled out on Wednesday'] },
  'aion-38': { model: 'Aion S Plus' }, 'aion-47': { model: 'Aion Y Plus' }, 'aion-57': { model: 'Aion V' }, 'aion-58': { model: 'Aion RT' }, 'aion-62': { model: 'Aion UT' },
  'aion-68': { model: 'Aion i60' }, 'aion-72': { model: 'Aion i60', said: '2027款' }, 'aion-70': { model: 'N60', year: '2026' }, 'aion-71': { model: 'Ray 7', year: '2026' },
  'deepal-S05': { year: '2026' }, 'deepal-L06': { said: '2027款' }, 'deepal-S09': { year: '2025' }, 'deepal-SL03': {}, 'deepal-S07': {}, 'deepal-L07': {}, 'deepal-G318': {},
  'nevo-A06': { was: { 2026: '2025' }, launches: { 2026: ['2025-11-09', `${NEWS}2025/11/10/changan-nevo-launches-a06-sedan/`, 'officially launched its new A06 model yesterday'] } }, 'nevo-Q05': { page: 'Q05New', launches: { 2026: ['2025-11-21', `${NEWS}2025/11/21/changan-nevo-launches-q05-suv/`, 'officially launched the updated Q05 small electric SUV'] } }, 'nevo-A07': {}, 'nevo-E07': {}, 'nevo-Q07': {},
  'nevo-Q06': { launch: ['2026-09-23', `${NEWS}2026/09/24/changan-nevo-launches-q06-suv/`, 'launched the Q06 mid-size SUV (sport utility vehicle) under its Nevo brand on Wednesday'] },
  'geely-A7': { model: 'A7', year: '2026', prefix: 'EM' }, 'geely-A7EV': { model: 'A7', year: '2026', prefix: 'EV' }, 'geely-E8': { model: 'E8' },
  'geely-L380': { model: 'LEVC L380', launch: ['2025-03-10', `${NEWS}2025/03/11/geely-galaxy-launches-updated-levc-l380/`, 'officially launched the updated LEVC L380 at an event yesterday'] },
  'geely-M7': { model: 'M7', year: '2026' },
  'geely-M8': { model: 'M8', year: '2026' },
  'geely-M9': { model: 'M9', launch: ['2025-09-17', `${NEWS}2025/09/17/geely-galaxy-launches-m9-suv/`, 'officially launched the M9'] },
  'geely-P171': { model: 'Starshine 8', launch: ['2025-05-09', `${NEWS}2025/05/16/geely-galaxy-starshine-8-10000-orders-6-days/`, 'just six days after its launch on May 9'] },
  'geely-YHTT': { model: 'TT', year: '2026' }, 'geely-YHV900': { model: 'V900', year: '2026' }, 'geely-ZJ700': { model: 'Cruiser 700', year: '2026' },
  'geely-e145': { model: 'Starship 7 EV', launch: ['2026-06-10', `${NEWS}2026/06/11/geely-starship-7-ev-hits-market/`, 'officially launched the Starship 7 EV on Wednesday'] },
  'geely-p145': { model: 'Starship 7 EM-i', launch: ['2025-11-19', `${NEWS}2025/11/19/geely-galaxy-launches-2026-starship-7-em-i/`, 'today launched the 2026 Starship 7 EM-i'], year: '2026' },
  'geely-l6': { model: 'L6 EM-i' }, 'geely-quanxinE5': { model: 'E5', year: '2026' }, 'geely-xingyao6': { model: 'Starshine 6', year: '2025' }, 'geely-xingyao6ef': { model: 'Starshine 6 EF (methanol)', fuel: 'methanol' },
  'geely-xingyao7': { model: 'Starshine 7', year: '2026' },
  'geely-xingyuan': { model: 'Xingyuan', launch: ['2026-05-28', `${NEWS}2026/05/29/geely-launches-updated-xingyuan-ev/`, 'The updated Xingyuan officially went on sale on Thursday'] },
  // BYD. The Yuan Up and the third Qin Plus EV are in dashboard.json, checked by hand.
  'byd-10011': { model: 'Dolphin', said: '2025款' }, 'byd-10030': { model: 'Dolphin (Zhijia edition)' }, 'byd-10060': { model: 'Seagull', year: '2026' },
  'byd-10036': { model: 'Sealion 06 EV' }, 'byd-10041': { model: 'Sealion 06', said: '2026款', prefix: 'EV', launch: ['2026-03-05', `${NEWS}2026/03/06/byd-launches-seal-07-ev-updated-sealion-06-ev/`, 'The company rolled out the two models on Thursday'] }, 'byd-10051': { model: 'Sealion 06', said: '2026款', prefix: 'DM-i', launch: ['2026-05-26', `${NEWS}2026/05/26/byd-launches-2026-sealion-06-dm-i/`, 'officially launched the 2026 Sealion 06 DM-i on Tuesday'] },
  'byd-10048': { model: 'Sealion 05', year: '2026', prefix: 'EV' }, 'byd-10049': { model: 'Sealion 05', year: '2026', prefix: 'DM-i' },
  'byd-10058': { model: 'Sealion 08', year: '2026', prefix: 'EV' }, 'byd-10059': { model: 'Sealion 08', year: '2026', prefix: 'DM-i' },
  'byd-10042': { model: 'Seal 07 EV (1st gen)', launch: ['2026-03-05', `${NEWS}2026/03/06/byd-launches-seal-07-ev-updated-sealion-06-ev/`, 'The company rolled out the two models on Thursday'] }, 'byd-10038': { model: 'Seal 07 DM-i (1st gen)', said: '2026款' }, 'byd-10061': { model: 'Seal 07', year: '2026', prefix: 'EV' }, 'byd-10062': { model: 'Seal 07', year: '2026', prefix: 'DM-i' },
  'byd-10043': { model: 'Seal 06 DM-i Wagon', said: '2026款' }, 'byd-10044': { model: 'Seal 06 GT', said: '2026款' }, 'byd-10056': { model: 'Seal 06', said: '2027款', prefix: 'EV' }, 'byd-10057': { model: 'Seal 06', said: '2027款', prefix: 'DM-i' },
  'byd-10053': { model: 'Seal 08', prefix: 'EV', launch: ['2026-07-02', `${NEWS}2026/07/02/byd-launches-seal-08-sedan/`, 'The model officially went on sale on Thursday, offering six variants'] }, 'byd-10055': { model: 'Seal 08', prefix: 'DM-i', launch: ['2026-07-02', `${NEWS}2026/07/02/byd-launches-seal-08-sedan/`, 'The model officially went on sale on Thursday, offering six variants'] },
  'byd-130': { model: 'Han DM-i' }, 'byd-131': { model: 'Han EV' }, 'byd-157': { model: 'Han EV (flash charging)', launch: ['2026-04-28', `${NEWS}2026/04/28/byd-han-ev-gets-upgrade-second-gen-blade-battery-flash-charging/`, 'The Han EV flash charging edition hit the market on Tuesday'] }, 'byd-142': { model: 'Han L', year: '2025', prefix: 'DM' }, 'byd-143': { model: 'Han L', year: '2025', prefix: 'EV' }, 'byd-163': { model: 'Da Han', year: '2026' },
  'byd-132': { model: 'Tang DM-i' }, 'byd-166': { model: 'Tang', prefix: 'EV', launch: ['2026-11-24', `${NEWS}2026/11/24/byd-launches-3rd-gen-tang-electric-suv/`, 'officially launched the third-generation Tang electric SUV on Tuesday'] }, 'byd-156': { model: 'Da Tang', year: '2026' }, 'byd-151': { model: 'Xia', said: '2026款' },
  'byd-134': { model: 'Qin Plus EV (2nd gen)' }, 'byd-152': { model: 'Qin Plus DM-i (2nd gen)', said: '2026款' }, 'byd-165': { model: 'Qin Plus DM-i', year: '2026' },
  'byd-161': { model: 'Qin Max', prefix: 'EV', launch: ['2026-08-13', `${NEWS}2026/08/13/byd-qin-max-goes-on-sale-china/`, 'officially launched its new B-segment sedan, the Qin Max, on Thursday'] }, 'byd-162': { model: 'Qin Max', prefix: 'DM-i', launch: ['2026-08-13', `${NEWS}2026/08/13/byd-qin-max-goes-on-sale-china/`, 'officially launched its new B-segment sedan, the Qin Max, on Thursday'] },
  'byd-153': { model: 'Song Ultra', prefix: 'EV', launch: ['2026-03-26', `${NEWS}2026/03/26/byd-launches-song-ultra-ev/`, 'officially launched the Song Ultra EV on Thursday'] }, 'byd-160': { model: 'Song Ultra', prefix: 'DM-i', launch: ['2026-05-28', `${NEWS}2026/05/28/byd-launches-song-ultra-dm-i/`, 'BYD launched the Song Ultra DM-i hybrid SUV in China on May 28, 2026'] }, 'byd-154': { model: 'Song Pro DM-i' }, 'byd-159': { model: 'Yuan Plus', year: '2026' },
};
const M7_2027 = ['2026-11-30', 'https://carnewschina.com/2026/11/30/2027-geely-galaxy-m7-suv-launches-in-china-with-251-km-of-ev-range-and-a-power-boost/', 'The 2027 model year Geely Galaxy M7 entered the Chinese market on November 30'];
const COMPANY = { avatr: 'Avatr', aion: 'GAC Aion', deepal: 'Deepal', nevo: 'Changan Nevo', geely: 'Geely Galaxy', byd: 'BYD' };
const PAGE = {
  avatr: (id) => `https://www.avatr.com/configuration?car=${id}`,
  aion: (id) => `https://www.aion.com.cn/vehicle/config/table?cid=${encodeURIComponent(Buffer.from(id).toString('base64'))}`,
  deepal: (id) => `https://deepal.com.cn/car/configuration?sort=1&car=${id}&source=1`,
  nevo: (id) => `https://www.changan.com.cn/qiyuan/#/${id}`,
  geely: (id) => `https://www.galaxy-geely.com/${id}`,
  byd: (id) => `https://www.byd.com/cn/parameter-comparison?goodsId=${id}`,
};

// The launch article of a car whose site gives no year: the newest one with a
// price that the table has too.
const launchOf = (reported, company, model, trims) => {
  const prices = new Set(trims.flatMap((t) => [t.msrp, t.promo]).filter(Boolean));
  return reported.filter((r) => r.company === company && r.model === model && prices.has(r.yuan)).sort((a, b) => b.launch[0].localeCompare(a.launch[0])).map((r) => Object.assign([...r.launch], { year: r.year }))[0];
};

// One row for each trim. rate = { yuan, date }, yuan for a dollar.
export function officialRows(cars, rate, checked, launches = new Map(), reported = []) {
  const out = { checked, rate, sources: {}, rows: [] };
  const usd = (yuan, name, what) => ({ v: Math.round(yuan / rate.yuan), yuan, q: `${name}: ${what} ${yuan.toLocaleString('en-US')} 元`, calc: `${yuan.toLocaleString('en-US')} yuan at ${rate.yuan} yuan per dollar, the rate in CnEVPost on ${rate.date}` });
  for (const { maker, id, trims, rows } of cars) {
    const about = CARS[`${maker}-${id}`] ?? MORE[`${maker}-${id}`];
    const model = about.model ?? id;
    const company = about.company ?? COMPANY[maker];
    const s = `o-${maker}-${id}`;
    out.sources[s] = { url: about.url ?? PAGE[maker](about.page ?? id), name: `${company} official site`, date: about.checked ?? checked, title: `${company} ${model} specification table`, official: company };
    const news = (l) => {
      const n = `n-${maker}-${id}-${l[0]}`;
      out.sources[n] = { url: l[1], name: l[1].includes('cnevpost') ? 'CnEVPost' : 'CarNewsChina', date: /\d{4}\/\d\d\/\d\d/.exec(l[1])[0].replace(/\//g, '-'), ...(l[3] && { title: l[3] }) };
      return { v: l[0], s: n, q: l[2], ...(l[3] && { calc: 'article date' }) };
    };
    trims.forEach((t, i) => {
      const lines = rows.map(([group, label, values]) => [group, label, String(values[i] ?? '')]);
      const cells = officialCells(lines);
      // Some makers list their petrol cars in the same table.
      if (about.url && !cells.range && !cells.battery) return;
      const power = powertrain(lines);
      if (power) cells.powertype = { ...power, ...(about.fuel && { v: `${power.v}, ${about.fuel}` }) };
      const cycles = ratedCycles(batteryNames(lines), power?.v);
      if (cycles) cells.cycles = cycles;
      // BYD names its trims by their CLTC range and leaves it out of most tables.
      const km = maker === 'byd' && /(?:^|[LT] )(\d{3,4})(?=\D)/.exec(t.name);
      if (km) cells.range = { v: Number(km[1]), q: t.name, calc: 'from the name of the trim' };
      const named = /20\d\d款/.exec(t.name)?.[0] ?? /20\d\d款/.exec(t.line ?? '')?.[0] ?? about.said?.replace(/^(?=\d\d款)/, '20');
      const newer = model === 'M7' && /^251/.test(t.name);
      const given = named?.slice(0, 4);
      const launched = newer ? M7_2027 : about.launches?.[given] ?? about.launch ?? launches.get(`${company}|${model}|${about.year}`) ?? (about.url && launchOf(reported.filter((r) => !given || r.year === given), company, about.split?.[0].test(t.name) ? about.split[1] : model, trims));
      const launch = launched && news(launched);
      const year = named ? { v: named.slice(0, 4), q: named } : newer ? { v: '2027', s: launch.s, q: launch.q } : about.year ? { v: about.year, s: launch.s, q: launch.q, calc: 'launch year' } : launch ? { v: launched.year ?? launch.v.slice(0, 4), s: launch.s, q: launch.q, ...((launched.year ?? launch.v.slice(0, 4)) === launch.v.slice(0, 4) && { calc: 'launch year' }) } : null;
      const row = {
        version: 'Chinese', site: true, ...(about.was?.[given] && { was: about.was[given] }), company, model: about.split?.[0].test(t.name) ? about.split[1] : model, trim: [about.prefix, trimInLatin(t.name.replace(about.drop ?? '', '') || t.name)].filter(Boolean).join(' '),
        ...(year && { year }), ...(launch && { launch }),
        ...(t.msrp && { msrp: usd(t.msrp, t.name, '指导价') }), ...(t.promo && { promo: { ...usd(t.promo, t.name, t.offer ?? '限时价'), ...(/置换/.test(t.offer) && { note: 'trade-in' }) } }), ...cells,
      };
      for (const c of Object.values(row)) if (c?.v != null) c.s ??= s;
      out.rows.push(row);
    });
    // "Dream Max" is sold as a hybrid and as an EV: the kind of drive tells them apart.
    const same = new Map();
    for (const r of out.rows.filter((x) => x.company === company)) same.set(`${r.model}|${r.trim}|${r.year?.v}`, [...(same.get(`${r.model}|${r.trim}|${r.year?.v}`) ?? []), r]);
    for (const rows of same.values()) if (rows.length > 1) for (const r of rows) if (r.powertype) r.trim = `${r.powertype.v} ${r.trim}`;
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , folder, checked, yuan, rateDate] = process.argv;
  if (!rateDate) throw new Error('Use: node local/makers.mjs <folder> <date read> <yuan per dollar> <date of the rate>');
  // When a car was launched, from the articles that the job has read.
  const { articles } = JSON.parse(fs.readFileSync(new URL('../cars.json', import.meta.url), 'utf8'));
  const reported = specTable(Object.entries(articles).map(([url, a]) => ({ url, ...a }))).map((r) => ({ company: r.company, model: r.model, year: r.year.v, yuan: (r.msrp ?? r.promo)?.yuan ?? r.yuan, launch: [r.launch.v, r.launch.s, r.launch.q, articles[r.launch.s].title] }));
  const launches = new Map(reported.map((r) => [`${r.company}|${r.model}|${r.year}`, r.launch]));
  const found = officialRows(readFolder(folder), { yuan: Number(yuan), date: rateDate }, checked, launches, reported);
  fs.writeFileSync(new URL('../official.json', import.meta.url), `${JSON.stringify(found)}\n`);
  console.log(`official.json: ${found.rows.length} trims from ${new Set(found.rows.map((r) => `${r.company}|${r.model}`)).size} cars`);
}
