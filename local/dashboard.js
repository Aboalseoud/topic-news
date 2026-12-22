/* The Dashboard tab. The numbers live in dashboard.json; each one names the
   article it came from and the words there that say it. */

const COLUMNS = [
  ['version', 'Version'], ['year', 'Model year'], ['company', 'Company'], ['model', 'Model'], ['trim', 'Official trim'], ['range', 'CLTC range (km)'], ['battery', 'Battery (kWh)'],
  ['launch', 'China launch'], ['msrp', 'MSRP (USD)'], ['promo', 'Promo price (USD)'], ['power', 'Power (kW)'], ['accel', '0–100 km/h (s)'], ['dcfast', 'DC fast charge'],
  ['dcpeak', 'DC peak (kW)'], ['energy', 'Energy use (kWh/100 km)'], ['curb', 'Curb weight (kg)'], ['size', 'Size L × W × H (mm)'], ['wheelbase', 'Wheelbase (mm)'],
  ['frunk', 'Frunk (L)'], ['trunk', 'Trunk, seats up (L)'], ['trunkfold', 'Trunk, seats folded (L)'], ['massage', 'Massage seats'], ['seats', 'Heated / ventilated seats'],
  ['tpms', 'Tire-pressure monitoring'], ['parking', 'Self-parking'], ['valet', 'Valet parking'], ['lidar', 'LiDAR'], ['fridge', 'Fridge'], ['adas', 'ADAS name'], ['level', 'ADAS level'],
  ['other', 'Other key features'], ['shipping', 'Shipping (USD)'], ['vat', 'Customs/VAT (USD)'], ['clearance', 'Clearance (USD)'], ['total', 'Total cost (USD)'],
];
const NAMES = ['version', 'company', 'model', 'trim'];
const SUMS = ['shipping', 'vat', 'clearance', 'total'];
const FIELDS = COLUMNS.map(([key]) => key).filter((key) => !NAMES.includes(key) && !SUMS.includes(key));
const MONEY = new Set(['msrp', 'promo', ...SUMS]);
const amount = (n) => Math.round(n).toLocaleString('en-US');

const VERSIONS = ['Chinese', 'Global', 'Egypt'];

const rowId = (r) => [r.company, r.model, r.trim, r.year?.v].join('|');

// The table as the person sees it: the rows of dashboard.json with their own
// rows, values and sources on top. A value whose source was removed is hidden.
function tableRows(data, edits) {
  const removed = new Set(edits?.removed);
  const mine = edits?.rows ?? {};
  const known = new Set(data.rows.map(rowId));
  const fromBase = (c) => {
    if (!c) return null;
    if (removed.has(c.s)) return c.also && !removed.has(c.also.s) ? { v: c.also.v, links: [{ id: c.also.s, q: c.also.q }] } : null;
    return { ...c, also: c.also && !removed.has(c.also.s) ? c.also : null, links: [{ id: c.s, q: c.q }] };
  };
  const fromEdit = (c, base) => {
    if (c.v == null) return null;
    const same = base && base.v === c.v && !c.cur;
    return { ...(same ? { ...fromBase(base) } : { mine: true }), ...c, links: c.links.filter((id) => !removed.has(id)).map((id) => ({ id, q: same && id === base.s ? base.q : null })) };
  };
  const build = (id, base, edit) => {
    const row = { id, own: !base, edited: Boolean(edit), version: edit?.version ?? base?.version ?? 'Chinese', company: edit?.company ?? base?.company, model: edit?.model ?? base?.model, trim: edit?.trim ?? base?.trim };
    let filled = 0;
    for (const key of FIELDS) {
      const change = edit?.cells?.[key];
      row[key] = change ? fromEdit(change, base?.[key]) : fromBase(base?.[key]);
      if (row[key]) filled++;
    }
    return base && !filled ? null : row;
  };
  return [
    ...data.rows.map((r) => build(rowId(r), r, mine[rowId(r)])),
    ...Object.entries(mine).filter(([id, r]) => r.own && !known.has(id)).map(([id, r]) => build(id, null, r)),
  ].filter(Boolean);
}

const inUsd = (cell, costs) => (!cell ? null : cell.cur !== 'EGP' ? cell.v : costs.egp > 0 ? cell.v / costs.egp : null);

// The tax is charged on the promo price, or on the MSRP when there is no promo.
// A car priced in Egypt is already there, so nothing is added.
function costOf(row, costs) {
  const cell = costs.price === 'msrp' ? row.msrp : row.promo ?? row.msrp;
  const price = inUsd(cell, costs);
  if (price == null) return null;
  if (row.version === 'Egypt') return { price, total: price };
  const vat = price * costs.vat / 100;
  return { price, vat, shipping: costs.shipping, clearance: costs.clearance, total: price + costs.shipping + vat + costs.clearance };
}

function sourceLink(cell, source) {
  if (source.official || !cell.q) return source.url;
  // Opens the article at the sentence, in browsers that support it.
  return `${source.url}#:~:text=${encodeURIComponent(cell.q).replace(/-/g, '%2D')}`;
}

// Articles that came in after the table was last read through and look like
// they hold specs or prices.
function waitingArticles(dashboard, articles) {
  return articles.filter((a) => Date.parse(a.date) > Date.parse(dashboard.reviewed) && /kWh|CLTC|\d ?km\b/.test(articleText(a)) && /yuan|USD|\$\d/.test(articleText(a)))
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
}

// The EGP rate used until the person types their own. The service allows a page
// to use and keep its rates, but not to pass them on, so each browser asks itself.
const RATE_URL = 'https://open.er-api.com/v6/latest/USD';
const RATE_AGE = 12 * 3600e3;
let askingRate = false;

async function refreshRate(redraw) {
  if (askingRate || Date.now() - (state.rate?.asked ?? 0) < RATE_AGE) return;
  askingRate = true;
  try {
    const answer = await (await fetch(RATE_URL, { signal: AbortSignal.timeout(15e3) })).json();
    if (!(answer.rates?.EGP > 0)) throw new Error('No rate');
    state.rate = { egp: Math.round(answer.rates.EGP * 100) / 100, date: new Date(answer.time_last_update_unix * 1000).toISOString(), asked: Date.now() };
    save();
    redraw();
  } catch {
    // Offline or refused: the last known rate stays. Reopening the page tries again.
    return;
  }
  askingRate = false;
}

const picks = { company: 'BYD', model: 'Yuan Up', year: '', version: '', sort: 'launch', left: 0, top: 0 };

function rateNote(redraw) {
  const own = state.costs?.egp;
  const { rate } = state;
  return el('p', { class: 'hint' },
    own ? 'EGP rate: yours. ' : rate ? `EGP rate: ${rate.egp}, of ${day(rate.date)}. ` : 'The EGP rate could not be loaded. Type one, or open this page online. ',
    own && el('button', { class: 'link', type: 'button', onclick: () => { delete state.costs.egp; save(); redraw(); } }, rate ? `Use the current rate (${rate.egp})` : "Use the current rate"), own && ' ',
    !own && rate && el('a', { href: 'https://www.exchangerate-api.com', target: '_blank', rel: 'noreferrer' }, 'Rates By Exchange Rate API'), !own && rate && ' · ',
    el('a', { href: 'https://www.google.com/finance/quote/USD-EGP', target: '_blank', rel: 'noreferrer' }, "Compare with Google's rate"));
}

function dashboardView(topic, redraw) {
  const data = state.dashboard;
  const table = tableRows(data, state.edits);
  const sources = allSources();
  const costs = { ...data.costs, egp: state.rate?.egp, ...state.costs };
  refreshRate(redraw);
  const year = (r) => r.year?.v ?? '';
  const values = (key, rows) => [...new Set(rows.map(key))].filter(Boolean).sort();
  const inVersion = table.filter((r) => !picks.version || r.version === picks.version);
  if (picks.company && !inVersion.some((r) => r.company === picks.company)) picks.company = '';
  const inCompany = inVersion.filter((r) => !picks.company || r.company === picks.company);
  if (picks.model && !inCompany.some((r) => r.model === picks.model)) picks.model = '';
  const inModel = inCompany.filter((r) => !picks.model || r.model === picks.model);
  if (picks.year && !inModel.some((r) => year(r) === picks.year)) picks.year = '';
  const last = (n) => (typeof n === 'number' ? n : Number.MAX_VALUE);
  const order = {
    launch: (a, b) => (b.launch?.v ?? '').localeCompare(a.launch?.v ?? ''),
    total: (a, b) => last(costOf(a, costs)?.total) - last(costOf(b, costs)?.total),
    range: (a, b) => (parseInt(String(b.range?.v).match(/\d+/)?.[0] ?? 0, 10)) - (parseInt(String(a.range?.v).match(/\d+/)?.[0] ?? 0, 10)),
  }[picks.sort];
  const rows = inModel.filter((r) => !picks.year || year(r) === picks.year).sort(order);

  const select = (key, label, options) => el('label', {}, label, el('select', { onchange: (e) => { picks[key] = e.target.value; if (key === 'company') picks.model = ''; redraw(); } },
    options.map(([value, text]) => el('option', { value, selected: picks[key] === value }, text))));
  const cost = (key, label) => el('label', {}, label, el('input', { type: 'number', inputmode: 'decimal', min: 0, step: 'any', id: `cost-${key}`, value: costs[key], oninput: (e) => {
    const n = Number(e.target.value);
    if (e.target.value !== '' && (key === 'egp' ? n > 0 : n >= 0)) {
      state.costs = { ...state.costs, [key]: n };
      save();
    }
  }, onchange: () => setTimeout(redraw) })); // After the focus has moved on.

  const cell = (row, key) => {
    if (NAMES.includes(key)) return el('td', { dir: 'auto' }, row[key]);
    if (SUMS.includes(key)) {
      const sum = costOf(row, costs);
      if (sum && sum[key] == null) return el('td', { class: 'num' }, el('span', { class: 'none' }, 'Not added'));
      return el('td', { class: key === 'total' ? 'num total' : 'num' }, sum ? amount(sum[key]) : el('span', { class: 'none' }, 'No price'));
    }
    const c = row[key];
    if (!c) return el('td', {}, el('span', { class: 'none' }, 'Not stated'));
    const usd = MONEY.has(key) ? inUsd(c, costs) : null;
    const shown = key === 'launch' ? day(c.v) : c.cur === 'EGP' ? `${amount(c.v)} EGP` : MONEY.has(key) ? amount(c.v) : typeof c.v === 'number' ? c.v.toLocaleString('en-US') : c.v;
    const [first, ...more] = c.links.map((l) => ({ ...l, source: sources[l.id] })).filter((l) => l.source);
    const official = first?.source.official;
    return el('td', { class: typeof c.v === 'number' ? 'num' : key === 'other' ? 'long' : null, dir: typeof c.v === 'number' ? null : 'auto' },
      first ? openSource(first, shown, c.calc) : shown,
      !first && el('small', {}, 'no source'),
      official && el('small', {}, 'BYD site'),
      c.calc && el('small', {}, key === 'year' ? c.calc : 'calculated'),
      c.note && el('small', {}, 'trade-in price'),
      c.cur === 'EGP' && el('small', {}, usd == null ? 'set the EGP rate in Costs' : `$${amount(usd)}`),
      c.mine && !c.copied && el('small', {}, 'yours'),
      c.copied && el('small', {}, `copied from ${c.copied}`),
      more.map((l) => el('small', {}, 'also: ', openSource(l, l.source.name))),
      // Another source that says something else.
      c.also && el('small', {}, `${sources[c.also.s].name} says: `, openSource({ ...c.also, source: sources[c.also.s] }, c.also.v)));
  };
  const waiting = waitingArticles(data, state.articles.filter((a) => a.topic === topic.id));
  const noted = rows.some((r) => r.promo?.note);

  return [
    el('div', { class: 'picks' },
      select('company', 'Company', [['', 'All companies'], ...values((r) => r.company, inVersion).map((v) => [v, v])]),
      select('model', 'Model', [['', 'All models'], ...values((r) => r.model, inCompany).map((v) => [v, v])]),
      select('version', 'Version', [['', 'All versions'], ...VERSIONS.map((v) => [v, v])]),
      select('year', 'Year', [['', 'All years'], ...values(year, inModel).reverse().map((v) => [v, v])]),
      select('sort', 'Order', [['launch', 'Newest launch'], ['total', 'Lowest total cost'], ['range', 'Longest range']])),
    el('details', { class: 'costs', open: picks.costsOpen }, el('summary', { onclick: (e) => { picks.costsOpen = !e.currentTarget.parentNode.open; } }, `Costs: ${amount(costs.shipping)} shipping, ${costs.vat}% customs/VAT, ${amount(costs.clearance)} clearance`),
      el('div', { class: 'picks' }, cost('shipping', 'Shipping (USD)'), cost('vat', 'Customs/VAT (%)'), cost('clearance', 'Clearance (USD)'), cost('egp', 'EGP for 1 USD'),
        el('label', {}, 'Price used', el('select', { id: 'cost-price', onchange: (e) => { state.costs = { ...state.costs, price: e.target.value }; save(); redraw(); } },
          el('option', { value: 'promo', selected: costs.price !== 'msrp' }, 'Promo, else MSRP'), el('option', { value: 'msrp', selected: costs.price === 'msrp' }, 'MSRP only')))),
      rateNote(redraw),
      el('p', { class: 'hint' }, 'Customs/VAT is charged on the price used. Shipping is added to the total but not taxed. Egypt versions use the local price as the total. The EGP rate is only used for prices in EGP.')),
    el('p', { class: 'meta', role: 'status' }, `Showing ${rows.length} of ${table.length} trims. Swipe the table sideways. Tap a value to open its source.`),
    el('div', { class: 'actions' }, el('a', { class: 'button', href: `#/row/${topic.id}/new` }, 'Add a row'), el('a', { class: 'button quiet', href: `#/sources/${topic.id}` }, `Sources (${activeSources().length})`)),
    noted && el('p', { class: 'hint' }, 'A "trade-in price" is only for buyers in China who hand in an old car. If you can\'t get it, open Costs and set "Price used" to MSRP only.'),
    !rows.length && el('p', { class: 'empty' }, 'No rows match these filters. Add one with "Add a row", or choose "All versions".'),
    rows.length > 0 && el('div', { class: 'sheet', tabindex: 0, role: 'region', 'aria-label': 'Car table' }, el('table', {},
      el('thead', {}, el('tr', {}, el('th', { scope: 'col', class: 'pin' }, 'Car'), COLUMNS.map(([, label]) => el('th', { scope: 'col' }, label)))),
      el('tbody', {}, rows.map((r) => {
        const sum = costOf(r, costs);
        return el('tr', {}, el('th', { scope: 'row', class: 'pin' }, r.model, el('small', { dir: 'auto' }, r.trim), sum && el('small', {}, `Total $${amount(sum.total)}`), el('a', { class: 'edit', href: `#/row/${topic.id}/${encodeURIComponent(r.id)}`, 'aria-label': `Edit ${r.model} ${r.trim}` }, r.own ? 'Edit your row' : 'Edit')), COLUMNS.map(([key]) => cell(r, key)));
      })))),
    el('section', {}, el('h2', {}, 'Articles waiting to be added'),
      el('p', { class: 'meta' }, waiting.length
        ? `${waiting.length} newer ${waiting.length === 1 ? 'article has' : 'articles have'} specs or prices that are not in the table yet:`
        : `None. The table covers articles up to ${moment(data.reviewed)}.`),
      waiting.length > 0 && el('ul', { class: 'plain' }, waiting.slice(0, 20).map((a) => el('li', {}, el('a', { href: `#/article/${topic.id}/${encodeURIComponent(a.url)}` }, a.title), ' ', el('span', { class: 'meta' }, day(a.date)))))),
  ];
}
