/* The Dashboard tab. The numbers live in dashboard.json; each one names the
   article it came from and the words there that say it. */

const COLUMNS = [
  ['version', 'Version'], ['year', 'Model year'], ['company', 'Company'], ['model', 'Model'], ['trim', 'Official trim'], ['body', 'Car type'], ['powertype', 'Powertrain'], ['range', 'CLTC range (km)'], ['battery', 'Battery (kWh)'], ['chem', 'Battery type'], ['cellmaker', 'Battery maker'], ['cycles', 'Battery cycle life (cycles)'],
  ['launch', 'China launch'], ['msrp', 'MSRP (USD)'], ['promo', 'Promo price (USD)'], ['power', 'Power (kW)'], ['topspeed', 'Top speed (km/h)'], ['accel', '0–100 km/h (s)'], ['dcfast', 'DC fast charge'],
  ['dcpeak', 'DC peak (kW)'], ['energy', 'Energy use (kWh/100 km)'], ['curb', 'Curb weight (kg)'], ['size', 'Size L × W × H (mm)'], ['wheelbase', 'Wheelbase (mm)'], ['ground', 'Ground clearance (mm)'], ['tires', 'Tire size'],
  ['frunk', 'Frunk (L)'], ['trunk', 'Trunk, seats up (L)'], ['trunkfold', 'Trunk, seats folded (L)'], ['driverscreen', 'Driver screen (in)'], ['centerscreen', 'Center screen (in)'], ['languages', 'System languages'], ['hud', 'HUD'], ['wireless', 'Wireless charging (W)'], ['massage', 'Massage seats'], ['seats', 'Heated / ventilated seats'],
  ['tpms', 'Tire-pressure monitoring'], ['sentry', 'Sentry mode'], ['fatigue', 'Driver fatigue monitoring'], ['aeb', 'Active braking (AEB)'], ['fcw', 'Forward collision warning'], ['rcw', 'Rear collision warning'], ['cameras', 'Number of cameras'], ['parking', 'Self-parking'], ['valet', 'Valet parking'], ['lidar', 'LiDAR'], ['fridge', 'Fridge'], ['adas', 'ADAS name'], ['level', 'ADAS level'],
  ['other', 'Other key features'], ['shipping', 'Shipping (USD)'], ['vat', 'Customs/VAT (USD)'], ['clearance', 'Clearance (USD)'], ['total', 'Total cost (USD)'],
];
const NAMES = ['version', 'company', 'model', 'trim'];
const SUMS = ['shipping', 'vat', 'clearance', 'total'];
const FIELDS = COLUMNS.map(([key]) => key).filter((key) => !NAMES.includes(key) && !SUMS.includes(key));
// What a person can type: also the customs of one car, instead of the percentage.
const EDITABLE = [...FIELDS, 'vat'];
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
    return { ...c, also: c.also && !removed.has(c.also.s) ? c.also : null, links: [{ id: c.s, q: c.q }, ...(c.more ?? []).filter((m) => !removed.has(m.s)).map((m) => ({ id: m.s, q: m.q }))] };
  };
  const fromEdit = (c, base) => {
    if (c.v == null) return null;
    const same = base && base.v === c.v && base.to === c.to && !c.cur;
    return { ...(same ? { ...fromBase(base) } : { mine: true }), ...c, links: c.links.filter((id) => !removed.has(id)).map((id) => ({ id, q: same && id === base.s ? base.q : null })) };
  };
  const build = (id, base, edit) => {
    const row = { id, own: !base, auto: base?.auto, site: base?.site, added: base?.added, edited: Boolean(edit), version: edit?.version ?? base?.version ?? 'Chinese', company: edit?.company ?? base?.company, model: edit?.model ?? base?.model, trim: edit?.trim ?? base?.trim };
    let filled = 0;
    for (const key of EDITABLE) {
      const change = edit?.cells?.[key];
      row[key] = change ? fromEdit(change, base?.[key]) : fromBase(base?.[key]);
      if (row[key]) filled++;
    }
    return base && !filled ? null : row;
  };
  return [
    ...data.rows.map((r) => build(rowId(r), r, mine[rowId(r)])),
    // Also changes to a row that the update job has since replaced.
    ...Object.entries(mine).filter(([id, r]) => !known.has(id) && (r.own || Object.values(r.cells).some((c) => c.v != null))).map(([id, r]) => build(id, null, r)),
  ].filter(Boolean);
}

const inUsd = (cell, costs) => (!cell ? null : cell.cur !== 'EGP' ? cell.v : costs.egp > 0 ? cell.v / costs.egp : null);

// The tax is charged on the promo price, or on the MSRP when there is no promo.
// An amount typed for one car comes before the percentage.
// A car priced in Egypt is already there, so nothing else is added.
function costOf(row, costs) {
  const cell = costs.price === 'msrp' ? row.msrp : row.promo ?? row.msrp;
  const price = inUsd(cell, costs);
  if (price == null) return null;
  const typed = inUsd(row.vat, costs);
  if (row.vat && typed == null) return null; // In EGP, without a rate.
  if (row.version === 'Egypt') return { price, vat: typed, total: price + (typed ?? 0) };
  const vat = typed ?? price * costs.vat / 100;
  return { price, vat, shipping: costs.shipping, clearance: costs.clearance, total: price + costs.shipping + vat + costs.clearance };
}

function sourceLink(cell, source) {
  if (source.official || !cell.q) return source.url;
  // Opens the article at the sentence, in browsers that support it.
  return `${source.url}#:~:text=${encodeURIComponent(cell.q).replace(/-/g, '%2D')}`;
}

// ---- filters and order ----

const CHECKS = ['version', 'year', 'company', 'model', 'trim', 'body', 'powertype', 'chem', 'cellmaker', 'adas', 'level', 'tires', 'languages', 'hud', 'fridge', 'lidar', 'sentry', 'fatigue', 'aeb', 'fcw', 'rcw', 'valet', 'parking', 'tpms', 'seats', 'massage'];
const LIMITS = ['range', 'battery', 'cycles', 'topspeed', 'ground', 'driverscreen', 'centerscreen', 'wireless', 'cameras', 'total', 'trunkfold', 'trunk', 'frunk'];
const SORTS = ['range', 'total', 'power', 'energy', 'ground', 'cycles'];
const PAGE = 60; // Rows drawn at a time: hundreds of rows take seconds on a phone.
const picks = { checks: {}, whole: new Set(), limits: {}, sort: null, costs: {}, view: null, left: 0, top: 0, shown: PAGE };
const labelOf = (key) => COLUMNS.find(([k]) => k === key)[1];

// The checkboxes that a row belongs to: one, or one for each of its languages.
function choicesOf(row, key) {
  const text = row[key]?.v;
  if (text != null && ['chem', 'cellmaker'].includes(key)) return [...new Set(String(text).replace(/optional /gi, '').split(/; ?| or | and | \/ /).map((l) => l.trim()).filter(Boolean))];
  if (key !== 'languages' || text == null) return [choiceOf(row, key)];
  const each = String(text).split(/\s*(?:[,،;/+&]|\band\b)\s*/).filter(Boolean).map((l) => l[0].toUpperCase() + l.slice(1));
  return each.length ? [...new Set(each)] : ['Not stated'];
}

function choiceOf(row, key) {
  if (NAMES.includes(key)) return row[key];
  const value = row[key]?.v;
  if (row[key]?.differs) return key === 'powertype' ? 'EV or hybrid, not stated which' : ['chem', 'cellmaker', 'adas', 'level'].includes(key) ? 'Differs by trim, not stated which' : 'Some trims';
  if (value == null) return 'Not stated';
  const text = String(value);
  // By the wheel diameter: "235/50 R19" and "19 in wheels" are both 19 in.
  if (key === 'tires') return /R\d\d|\d\d in\b/.test(text) ? `${/R(\d\d)|(\d\d) in\b/.exec(text).slice(1).find(Boolean)} in` : 'Not stated';
  if (key === 'year' || key === 'body') return text;
  if (key === 'powertype') return text.split(',')[0].trim(); // "PHEV, methanol"
  if (key === 'level') return text;
  // The makers and the articles write one system in more than one way:
  // "Qiankun ADS 3.0" and "Huawei Qiankun ADS 3", "Falcon 700PLUS" and "700+".
  if (key === 'adas') return /^none\b/i.test(text) ? 'None' : text.replace(/^(?:Huawei )?Qiankun/, 'Huawei Qiankun').replace(/(ADS \d)\.0\b/, '$1').replace(/(\d)PLUS\b/i, '$1+').replace(/\s+/g, ' ').trim();
  if (/^(?:no|none)\b/i.test(text)) return 'No';
  if (key === 'seats') {
    const heat = /heat/i.test(text);
    const air = /ventilat/i.test(text);
    return heat && air ? 'Heated and ventilated' : heat ? 'Heated' : air ? 'Ventilated' : 'Yes';
  }
  if (/^optional\b/i.test(text)) return 'Optional';
  return /\b(?:some|optional|option|top trim|higher trims?)\b/i.test(text) ? 'Some trims' : 'Yes';
}

// The lowest and highest number of a value, or null when there is none.
function span(row, key, costs) {
  if (key === 'total') {
    const total = costOf(row, costs)?.total;
    return total == null ? null : [total, total];
  }
  const c = row[key];
  if (c?.v == null) return null;
  if (/^(?:no|none)\b/i.test(c.v)) return [0, 0];
  if (typeof c.v === 'number') return [c.v, c.to ?? c.v];
  const found = String(c.v).replace(/(\d),(?=\d{3})/g, '$1').match(/\d+(?:\.\d+)?/g)?.map(Number);
  return found ? [Math.min(...found), Math.max(...found)] : null;
}

function passes(row, picked, costs, except) {
  for (const [key, chosen] of Object.entries(picked.checks)) {
    if (key !== except && chosen.length && !choicesOf(row, key).some((c) => chosen.includes(c))) return false;
  }
  for (const [key, { min, max }] of Object.entries(picked.limits)) {
    if (min == null && max == null) continue;
    const has = span(row, key, costs);
    if (!has || (min != null && has[1] < min) || (max != null && has[0] > max)) return false;
  }
  return true;
}

// Newest launch first, or by a column. Rows without that number come last.
function inOrder(rows, sort, costs) {
  const when = (row) => (row.added ? '9' : row.launch?.v ?? ''); // Cars from added links come first.
  if (!sort) return [...rows].sort((a, b) => when(b).localeCompare(when(a)));
  const value = (row) => span(row, sort.key, costs)?.[sort.down ? 1 : 0];
  return [...rows].sort((a, b) => {
    const [x, y] = [value(a), value(b)];
    if (x == null || y == null) return (x == null) - (y == null);
    return sort.down ? y - x : x - y;
  });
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

function rateNote(redraw) {
  const own = state.costs?.egp;
  const { rate } = state;
  return el('p', { class: 'hint' },
    own ? 'EGP rate: yours. ' : rate ? `EGP rate: ${rate.egp}, of ${day(rate.date)}. ` : 'The EGP rate could not be loaded. Type one, or open this page online. ',
    own && el('button', { class: 'link', type: 'button', onclick: () => { delete state.costs.egp; save(); redraw(); } }, rate ? `Use the current rate (${rate.egp})` : "Use the current rate"), own && ' ',
    !own && rate && el('a', { href: 'https://www.exchangerate-api.com', target: '_blank', rel: 'noreferrer' }, 'Rates By Exchange Rate API'), !own && rate && ' · ',
    el('a', { href: 'https://www.google.com/finance/quote/USD-EGP', target: '_blank', rel: 'noreferrer' }, "Compare with Google's rate"));
}

// The rows checked by hand, then the ones that the update job read by itself.
const dashboardData = () => ({ ...state.dashboard, rows: [...state.dashboard.rows, ...(state.auto?.rows ?? []), ...pageRows().rows], sources: { ...pageRows().sources, ...state.auto?.sources, ...state.dashboard.sources } });
const currentCosts = () => ({ ...state.dashboard.costs, egp: state.rate?.egp, ...state.costs, ...picks.costs });

// ---- sharing a view ----

const SITE = 'https://aboalseoud.github.io/topic-news/topic-news.html';
const SHARED_COSTS = ['shipping', 'vat', 'clearance'];

// The filters, the order and changed costs, as they are written in a link.
function viewText(picked, costs, usual) {
  const out = new URLSearchParams({ view: 1 });
  for (const [key, chosen] of Object.entries(picked.checks)) for (const value of chosen) out.append(key, value);
  for (const [key, limit] of Object.entries(picked.limits)) for (const side of ['min', 'max']) if (limit[side] != null) out.append(`${side}.${key}`, limit[side]);
  if (picked.sort) out.append(picked.sort.down ? 'highest' : 'lowest', picked.sort.key);
  for (const key of SHARED_COSTS) if (costs[key] !== usual[key]) out.append(`cost.${key}`, costs[key]);
  if (costs.price === 'msrp') out.append('cost.price', 'msrp');
  return String(out);
}

// Anyone can write such a link, so only known columns and real numbers count.
function readView(text) {
  const from = new URLSearchParams(text);
  const number = (key) => {
    const typed = from.get(key);
    return typed && Number.isFinite(Number(typed)) && Number(typed) >= 0 ? Number(typed) : null;
  };
  const view = { checks: {}, limits: {}, sort: null, costs: {} };
  for (const key of CHECKS) if (from.has(key)) view.checks[key] = from.getAll(key);
  // Links from before the list of languages.
  if (from.get('english') === 'Yes') view.checks.languages ??= ['English'];
  for (const key of LIMITS) {
    const [min, max] = [number(`min.${key}`), number(`max.${key}`)];
    if (min != null || max != null) view.limits[key] = { min, max };
  }
  for (const side of ['lowest', 'highest']) if (SORTS.includes(from.get(side))) view.sort = { key: from.get(side), down: side === 'highest' };
  for (const key of SHARED_COSTS) if (number(`cost.${key}`) != null) view.costs[key] = number(`cost.${key}`);
  if (from.get('cost.price') === 'msrp') view.costs.price = 'msrp';
  return view;
}

// Opens the view in a link once, so that later changes are not undone.
function openView(text) {
  if (picks.view === text) return false;
  Object.assign(picks, readView(text), { whole: new Set(), view: text, left: 0, top: 0, shown: PAGE });
  return true;
}

function openShare(topic) {
  const page = location.protocol === 'https:' ? location.href.split('#')[0] : SITE;
  const link = `${page}#/topic/${topic.id}/${viewText(picks, currentCosts(), state.dashboard.costs)}`;
  const field = el('input', { type: 'text', readOnly: true, value: link, dir: 'ltr', 'aria-label': 'Link to this view', onfocus: (e) => e.target.select() });
  const status = el('p', { class: 'hint', role: 'status' });
  const own = Object.keys(state.edits?.rows ?? {}).length > 0 || state.edits?.removed?.length > 0;
  const dialog = el('dialog', { class: 'choices', 'aria-label': 'Share this view' });
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      status.textContent = 'Link copied.';
    } catch {
      field.focus();
      field.select();
      status.textContent = 'Press and hold the link, or press Ctrl+C, to copy it.';
    }
  };
  dialog.append(el('h2', {}, 'Share this view'),
    el('p', { class: 'hint' }, 'Anyone with this link sees the dashboard with your filters, order and costs. They can change them without changing yours.'),
    own ? el('p', { class: 'hint' }, 'Rows, values and sources that you added or changed are only in your browser, so they are not in the link.') : '',
    field, status,
    el('div', { class: 'actions' }, el('button', { class: 'button', type: 'button', onclick: copy }, 'Copy link'),
      navigator.share ? el('button', { class: 'button quiet', type: 'button', onclick: () => navigator.share({ title: `${topic.name} dashboard`, url: link }).catch(() => {}) }, 'Send…') : '',
      el('button', { class: 'button quiet', type: 'button', onclick: () => dialog.close() }, 'Close')));
  dialog.addEventListener('close', () => { dialog.remove(); document.getElementById('share-view')?.focus({ preventScroll: true }); });
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
  document.body.append(dialog);
  dialog.showModal();
}

function openChoices(key, redraw) {
  const dialog = el('dialog', { class: 'choices', 'aria-label': `Filter by ${labelOf(key)}` });
  const costs = currentCosts();
  const rows = tableRows(dashboardData(), state.edits).filter((r) => passes(r, picks, costs, key));
  const count = new Map(key === 'version' ? VERSIONS.map((v) => [v, 0]) : []);
  for (const row of rows) for (const choice of choicesOf(row, key)) count.set(choice, (count.get(choice) ?? 0) + 1);
  // Many cars have a trim of the same name, so each trim says whose it is.
  const cars = new Map();
  if (key === 'trim') for (const row of rows) cars.set(row.trim, (cars.get(row.trim) ?? new Set()).add(`${row.company} ${row.model}`));
  const carsOf = (value) => {
    const all = [...(cars.get(value) ?? [])].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
    return all.length > 3 ? `${all.slice(0, 2).join(', ')} and ${all.length - 2} more cars` : all.join(', ');
  };
  for (const chosen of picks.checks[key] ?? []) if (!count.has(chosen)) count.set(chosen, 0);
  const rank = (v) => ['EV', 'REEV', 'PHEV', 'HEV', 'EV or hybrid, not stated which', 'Yes', 'Heated and ventilated', 'Heated', 'Ventilated', 'Optional', 'Some trims', 'Differs by trim, not stated which', 'No', 'None', 'Not stated'].indexOf(v);
  const options = [...count].sort(([a], [b]) => (key === 'year' ? b.localeCompare(a) : key === 'version' ? 0 : rank(a) - rank(b) || a.localeCompare(b, 'en', { numeric: true })));
  const boxes = options.map(([value, n]) => el('label', { class: 'check', dir: 'auto' }, el('input', { type: 'checkbox', value, checked: picks.whole.has(key) || picks.checks[key]?.includes(value), onchange: apply }), key === 'trim' ? el('span', {}, `${value} (${n})`, el('small', {}, carsOf(value))) : `${value} (${n})`));
  // What can be typed to find each box: for a trim also all of its cars.
  const words = options.map(([value]) => [value, ...(cars.get(value) ?? [])].join(' ').toLowerCase());
  // With every box ticked nothing is left out, so it is not a filter: cars that
  // the update job adds later are shown too.
  function apply() {
    const chosen = boxes.map((b) => b.firstChild).filter((b) => b.checked).map((b) => b.value);
    const whole = chosen.length === boxes.length;
    picks.whole[whole ? 'add' : 'delete'](key);
    if (whole || !chosen.length) delete picks.checks[key];
    else picks.checks[key] = chosen;
    showAll();
    redraw();
  }
  const everything = el('input', { type: 'checkbox', onchange: () => {
    for (const b of boxes) if (!b.hidden) b.firstChild.checked = everything.checked;
    apply();
  } });
  const allText = el('span', {});
  function showAll() {
    const seen = boxes.filter((b) => !b.hidden);
    const on = seen.filter((b) => b.firstChild.checked).length;
    everything.checked = on > 0 && on === seen.length;
    everything.indeterminate = on > 0 && on < seen.length;
    everything.disabled = !seen.length;
    allText.textContent = seen.length < boxes.length ? `Select all ${seen.length} found` : 'Select all';
  }
  showAll();
  const close = () => dialog.close();
  dialog.append(
    el('h2', {}, labelOf(key)),
    key === 'trim' ? el('p', { class: 'hint' }, 'Several cars can share a trim name. To see one car only, filter by Model too.') : '',
    options.length > 12 ? el('input', { type: 'search', placeholder: key === 'trim' ? 'Find a trim or a car' : 'Find', 'aria-label': `Find in ${labelOf(key)}`, oninput: (e) => {
      const wanted = e.target.value.trim().toLowerCase();
      boxes.forEach((b, n) => { b.hidden = !words[n].includes(wanted); });
      showAll();
    } }) : '',
    el('label', { class: 'check all' }, everything, allText),
    el('div', { class: 'checklist' }, boxes),
    el('div', { class: 'actions' }, el('button', { class: 'button', type: 'button', onclick: close }, 'Done'),
      el('button', { class: 'button quiet', type: 'button', onclick: () => { delete picks.checks[key]; picks.whole.delete(key); redraw(); close(); } }, 'Clear')));
  dialog.addEventListener('close', () => { dialog.remove(); document.getElementById(`pick-${key}`)?.focus({ preventScroll: true }); });
  dialog.addEventListener('click', (e) => { if (e.target === dialog) close(); });
  document.body.append(dialog);
  dialog.showModal();
}

function columnHead([key, label], redraw) {
  const arrow = (down) => {
    const on = picks.sort?.key === key && picks.sort.down === down;
    return el('button', { type: 'button', class: 'arrow', id: `sort-${key}-${down ? 'down' : 'up'}`, 'aria-pressed': String(on), 'aria-label': `${label}: ${down ? 'highest' : 'lowest'} first`, onclick: () => { picks.sort = on ? null : { key, down }; redraw(); } }, down ? '▼' : '▲');
  };
  const limit = (side) => el('input', { type: 'number', inputmode: 'decimal', min: 0, step: 'any', id: `${side}-${key}`, placeholder: side, 'aria-label': `${label}: ${side === 'min' ? 'minimum' : 'maximum'}`, value: picks.limits[key]?.[side], onchange: (e) => {
    picks.limits[key] = { ...picks.limits[key], [side]: e.target.value === '' ? null : Number(e.target.value) };
    setTimeout(redraw); // After the focus has moved on.
  } });
  const chosen = picks.checks[key]?.length;
  return el('th', { scope: 'col', 'aria-sort': picks.sort?.key === key ? (picks.sort.down ? 'descending' : 'ascending') : null },
    el('div', { class: 'head' }, el('span', {}, label), SORTS.includes(key) && el('span', { class: 'arrows' }, arrow(false), arrow(true))),
    CHECKS.includes(key) && el('button', { type: 'button', class: chosen ? 'pick on' : 'pick', id: `pick-${key}`, 'aria-label': `Filter by ${label}`, onclick: () => openChoices(key, redraw) }, chosen ? `${chosen} chosen` : 'All', ' ▾'),
    LIMITS.includes(key) && el('div', { class: 'limits' }, limit('min'), limit('max')));
}

function dashboardView(topic, redraw) {
  const data = dashboardData();
  const table = tableRows(data, state.edits);
  const sources = allSources();
  const costs = currentCosts();
  refreshRate(redraw);
  const rows = inOrder(table.filter((r) => passes(r, picks, costs)), picks.sort, costs);

  const cost = (key, label) => el('label', {}, label, el('input', { type: 'number', inputmode: 'decimal', min: 0, step: 'any', id: `cost-${key}`, value: costs[key], oninput: (e) => {
    const n = Number(e.target.value);
    if (e.target.value !== '' && (key === 'egp' ? n > 0 : n >= 0)) {
      state.costs = { ...state.costs, [key]: n };
      delete picks.costs[key];
      save();
    }
  }, onchange: () => setTimeout(redraw) })); // After the focus has moved on.

  const cell = (row, key) => {
    if (NAMES.includes(key)) return el('td', { dir: 'auto' }, row[key]);
    if (SUMS.includes(key) && !(key === 'vat' && row.vat)) {
      const sum = costOf(row, costs);
      if (sum && sum[key] == null) return el('td', { class: 'num' }, el('span', { class: 'none' }, 'Not added'));
      return el('td', { class: key === 'total' ? 'num total' : 'num' }, sum ? amount(sum[key]) : el('span', { class: 'none' }, 'No price'),
        key === 'vat' && sum && el('small', {}, `${costs.vat}%${/REEV|PHEV|HEV/.test(row.powertype?.v) ? ', has an engine: likely higher' : ''}`));
    }
    const c = row[key];
    if (!c) return el('td', {}, el('span', { class: 'none' }, 'Not stated'));
    // The article gives the values, but not which trim has which.
    if (c.differs) {
      const link = c.links.map((l) => ({ ...l, source: sources[l.id] })).find((l) => l.source);
      return el('td', { dir: 'auto' }, el('small', {}, 'Not stated for this trim. ', link && openSource(link, /^on some/.test(c.differs) ? 'Article: on some trims' : `Article: ${c.differs}`)));
    }
    const usd = MONEY.has(key) ? inUsd(c, costs) : null;
    const shown = key === 'launch' ? day(c.v) : c.cur === 'EGP' ? `${amount(c.v)} EGP` : MONEY.has(key) ? `${c.from ? 'from ' : ''}${amount(c.v)}` : typeof c.v === 'number' ? [c.v, c.to].filter((n) => n != null).map((n) => n.toLocaleString('en-US')).join('–') : c.v;
    const [first, ...more] = c.links.map((l) => ({ ...l, source: sources[l.id] })).filter((l) => l.source);
    // Said once for a row from the maker's site: only its other sources stand out.
    const maker = first?.source.official;
    const from = row.site ? (!maker && first?.source.name) : maker && `${maker === true ? 'BYD' : maker} site`;
    return el('td', { class: typeof c.v === 'number' ? 'num' : key === 'other' ? 'long' : null, dir: typeof c.v === 'number' ? null : 'auto' },
      first ? openSource(first, shown, c.calc) : shown,
      !first && el('small', {}, 'no source'),
      from && el('small', {}, from),
      c.calc && el('small', {}, /^(?:launch year|article date|from the name of the trim|has an engine|no engine named|no engine in the table)$/.test(c.calc) ? c.calc : ['chem', 'cellmaker', 'cycles'].includes(key) ? 'see note' : 'calculated'),
      c.note && el('small', {}, 'trade-in price'),
      c.cur === 'EGP' && el('small', {}, usd == null ? 'set the EGP rate in Costs' : `$${amount(usd)}`),
      // Named in the cell, because a phone doesn't show the text behind a link.
      c.mine && !c.copied && el('small', {}, first ? `yours, from ${[first.source.title || first.source.name, first.source.date && day(first.source.date)].filter(Boolean).join(', ')}` : 'yours'),
      c.details && el('small', { class: 'details', dir: 'auto' }, c.details),
      c.copied && el('small', {}, `copied from ${c.copied}`),
      more.map((l) => el('small', {}, 'also: ', openSource(l, l.id === first.id ? 'same article' : l.source.name))),
      // Another source that says something else.
      c.also && el('small', {}, `${sources[c.also.s].name} says: `, openSource({ ...c.also, source: sources[c.also.s] }, c.also.v)));
  };
  const line = (r) => {
    const sum = costOf(r, costs);
    return el('tr', {}, el('th', { scope: 'row', class: 'pin' }, r.model, el('small', { dir: 'auto' }, r.trim), sum && el('small', {}, `Total $${amount(sum.total)}`), el('a', { class: 'edit', href: `#/row/${topic.id}/${encodeURIComponent(r.id)}`, 'aria-label': `Edit ${r.model} ${r.trim}` }, r.own ? 'Edit your row' : 'Edit'), (r.auto || r.site) && el('small', {}, r.site ? `from the ${r.company} site` : 'read automatically', r.edited && ', edited by you')), COLUMNS.map(([key]) => {
      const td = cell(r, key);
      const verb = (r[key] && !r[key].differs) || key === 'vat' ? 'Edit' : 'Add';
      if (canOpen(r[key], key)) td.append(el('button', { type: 'button', class: 'link small', id: `${key}-${r.id}`, 'aria-label': `${verb} the ${cellText(key).name} of ${r.model} ${r.trim}`, onclick: () => openCell(r, key, redraw) }, verb));
      return td;
    }));
  };
  const noted = rows.some((r) => r.promo?.note);
  const active = [
    ...Object.entries(picks.checks).filter(([, v]) => v.length).map(([key, v]) => [`${labelOf(key)}: ${v.length > 3 ? `${v.length} chosen` : v.join(', ')}`, () => delete picks.checks[key]]),
    ...Object.entries(picks.limits).filter(([, { min, max }]) => min != null || max != null).map(([key, { min, max }]) => [`${labelOf(key)}: ${min != null && max != null ? `${amount(min)} to ${amount(max)}` : min != null ? `from ${amount(min)}` : `up to ${amount(max)}`}`, () => delete picks.limits[key]]),
    ...(picks.sort ? [[`${picks.sort.down ? 'Highest' : 'Lowest'} first: ${labelOf(picks.sort.key)}`, () => { picks.sort = null; }]] : []),
    ...(Object.keys(picks.costs).length ? [['Costs from the link', () => { picks.costs = {}; }]] : []),
  ];

  // More rows come by themselves on the way down. A new filter or order starts at the top.
  const view = JSON.stringify([picks.checks, picks.limits, picks.sort]);
  if (picks.drawn !== view) Object.assign(picks, { shown: PAGE, top: picks.drawn == null ? picks.top : 0, drawn: view });
  const body = el('tbody', {}, rows.slice(0, picks.shown).map(line));
  const sheet = el('div', { class: 'sheet', tabindex: 0, role: 'region', 'aria-label': 'Car table' }, el('table', {},
    el('thead', {}, el('tr', {}, el('th', { scope: 'col', class: 'pin' }, 'Car'), COLUMNS.map((c) => columnHead(c, redraw)))),
    body));
  if (rows.length > picks.shown) {
    const end = el('tr', { class: 'end' }, el('td', { colspan: COLUMNS.length + 1 }, 'More rows…'));
    body.append(end);
    const seen = new IntersectionObserver((entries) => {
      if (!entries.at(-1).isIntersecting) return;
      end.before(...rows.slice(picks.shown, picks.shown + PAGE).map(line));
      picks.shown += PAGE;
      seen.unobserve(end);
      if (rows.length > picks.shown) seen.observe(end); else end.remove(); // Asks again, if the end is still near.
    }, { root: sheet, rootMargin: '0px 0px 1200px 0px' });
    seen.observe(end);
  }

  return [
    el('details', { class: 'costs', open: picks.costsOpen }, el('summary', { onclick: (e) => { picks.costsOpen = !e.currentTarget.parentNode.open; } }, `Costs: ${amount(costs.shipping)} shipping, ${costs.vat}% customs/VAT, ${amount(costs.clearance)} clearance`),
      el('div', { class: 'picks' }, cost('shipping', 'Shipping (USD)'), cost('vat', 'Customs/VAT (%)'), cost('clearance', 'Clearance (USD)'), cost('egp', 'EGP for 1 USD'),
        el('label', {}, 'Price used', el('select', { id: 'cost-price', onchange: (e) => { state.costs = { ...state.costs, price: e.target.value }; delete picks.costs.price; save(); redraw(); } },
          el('option', { value: 'promo', selected: costs.price !== 'msrp' }, 'Promo, else MSRP'), el('option', { value: 'msrp', selected: costs.price === 'msrp' }, 'MSRP only')))),
      rateNote(redraw),
      el('p', { class: 'hint' }, 'Customs/VAT is charged on the price used, unless you type the amount for a car in its Customs/VAT cell. Shipping is added to the total but not taxed. Egypt versions use the local price as the total. The EGP rate is only used for amounts in EGP.'),
      el('p', { class: 'hint' }, '14% is the VAT on fully electric cars, which pay no customs duty (', el('a', { href: 'https://www.masrawy.com/autos/autos_news/details/2026/8/10/3030726', target: '_blank', rel: 'noreferrer' }, 'Masrawy, 10 Aug 2026'), '). A car that also has an engine is listed with 30% or 100% customs duty on top, depending on engine size (', el('a', { href: 'https://www.gomruky.com/car-customs', target: '_blank', rel: 'noreferrer' }, 'Gomruky, July 2026, not an official site'), '), so its 14% here is likely too low. Ask customs for the exact amount.')),
    state.auto?.official && el('p', { class: 'hint' }, `Rows marked "from the … site" are the specification tables on the carmakers' own websites, read by ${day(state.auto.official)}. The trim name there is in Chinese, so it stands in brackets. A value taken from an article instead names it.`),
    el('p', { class: 'hint' }, 'Rows marked "read automatically" come from launch articles on your websites or from links that were added as sources. Fixed rules pick out the numbers, so some can be missing or wrong. Tap a value to check it in its article. When an article does not name its trims, the row carries the price instead, such as "Trim at 129,900 yuan", or "Entry trim" and "Top trim" when it gives only the lowest and highest price.'),
    el('div', { class: 'actions' }, el('a', { class: 'button', href: `#/row/${topic.id}/new` }, 'Add a row'), el('a', { class: 'button quiet', href: `#/edit/${topic.id}` }, 'Fill from a PDF'), el('a', { class: 'button quiet', href: `#/sources/${topic.id}` }, `Sources (${activeSources().length})`),
      el('button', { type: 'button', class: 'button quiet', id: 'share-view', onclick: () => openShare(topic) }, 'Share this view')),
    el('div', { class: 'quick' }, ['company', 'model', 'trim', 'body', 'powertype', 'languages', 'version', 'year'].map((key) => el('button', { type: 'button', class: picks.checks[key]?.length ? 'pick on' : 'pick', onclick: () => openChoices(key, redraw) }, labelOf(key), ' ▾'))),
    active.length > 0 && el('div', { class: 'quick' }, active.map(([text, clear]) => el('button', { type: 'button', class: 'chip', 'aria-label': `Remove: ${text}`, onclick: () => { clear(); redraw(); } }, text, ' ✕')),
      el('button', { type: 'button', class: 'link', onclick: () => { Object.assign(picks, { checks: {}, whole: new Set(), limits: {}, sort: null, costs: {} }); redraw(); } }, 'Clear all')),
    el('p', { class: 'meta', role: 'status' }, `${rows.length} of ${table.length} rows match, ${picks.sort ? 'in your order' : rows[0]?.added ? 'cars from your links first, then the newest launch' : 'newest launch first'}. The other filters and the arrows are in the column headings: swipe the table sideways. With a min or max set, cars without that number are hidden.`),
    sheet,
    !rows.length && el('p', { class: 'empty' }, 'No rows match these filters.'),
    noted && el('p', { class: 'hint' }, 'A "trade-in price" is only for buyers in China who hand in an old car. If you can\'t get it, open Costs and set "Price used" to MSRP only.'),
    state.auto && el('p', { class: 'meta' }, `Last looked for new launch articles ${moment(state.auto.updated)}.`),
  ];
}
