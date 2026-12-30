/* The person's own changes to the Dashboard: sources, rows, values, backup.
   They are kept in state.edits:
     sources  { id: { url, name, title, date, pdf? } }   (no url and no pdf: only a name, such as a showroom)
     removed  [source id]
     rows     { row id: { own?, version, company, model, trim, cells: { column: { v, links, details?, cur?, copied? } } } }
   PDF files are too big for that, so they sit in the browser's database. */

const MAX_PDF = 25 * 1024 * 1024;
const pdfUrls = new Map();

function edits() {
  state.edits ??= {};
  state.edits.sources ??= {};
  state.edits.removed ??= [];
  state.edits.rows ??= {};
  return state.edits;
}
const allSources = () => ({ ...dashboardData().sources, ...state.edits?.sources });
const activeSources = () => Object.entries(allSources()).filter(([id]) => !state.edits?.removed?.includes(id));

function openSource(link, shown, calc) {
  const { source } = link;
  const title = [source.name, source.date && day(source.date)].filter(Boolean).join(', ') + (link.q ? `: ${link.q}` : '') + (calc ? ` (${calc})` : '');
  if (!source.pdf && !source.url) return el('span', { title }, shown);
  if (!source.pdf) return el('a', { href: sourceLink(link, source), target: '_blank', rel: 'noreferrer', title }, shown);
  const url = pdfUrls.get(link.id);
  return url ? el('a', { href: url, download: source.name, title }, shown) : el('span', { title: `${source.name} is not on this device` }, shown);
}

// ---- PDF files ----

// A place in the browser for what is too big for localStorage.
const storeIn = (name, store) => (mode, work) => {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(name, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(store);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(store, mode);
      const request = work(tx.objectStore(store));
      tx.oncomplete = () => { db.close(); resolve(request.result); };
      tx.onabort = tx.onerror = () => { db.close(); reject(tx.error); };
    };
  });
};
const pdfStore = storeIn('topic-news', 'pdfs');

async function keepPdf(id, blob) {
  await pdfStore('readwrite', (s) => s.put(blob, id));
  pdfUrls.set(id, URL.createObjectURL(blob));
}

async function loadPdfs() {
  const ids = Object.entries(state.edits?.sources ?? {}).filter(([, s]) => s.pdf).map(([id]) => id);
  for (const id of ids) {
    try {
      const blob = await pdfStore('readonly', (s) => s.get(id));
      if (blob) pdfUrls.set(id, URL.createObjectURL(blob));
    } catch { /* The table says that the file is not here. */ }
  }
  if (ids.length) render();
}

// ---- adding a source ----

let serial = 0;
const newId = () => `u${Date.now().toString(36)}${(serial++).toString(36)}`;

function webAddress(text) {
  let url;
  try {
    url = new URL(/^[a-z][a-z\d+.-]*:/i.test(text) ? text : `https://${text}`);
  } catch { /* reported below */ }
  if (!url || !/^https?:$/.test(url.protocol) || !url.hostname.includes('.')) throw new Error(`"${text}" is not a web address`);
  return url.href;
}

function addLinks(text, name, date) {
  const urls = text.split(/\s+/).filter(Boolean).map(webAddress);
  const e = edits();
  return urls.map((url) => {
    let id = Object.entries(allSources()).find(([, s]) => s.url === url)?.[0];
    if (id) {
      e.removed = e.removed.filter((r) => r !== id);
      if (e.sources[id] && urls.length === 1) Object.assign(e.sources[id], name && { name }, date && { date });
    } else {
      id = newId();
      e.sources[id] = { url, name: (urls.length === 1 && name) || host(url), ...(date && { date }), added: new Date().toISOString() };
    }
    return id;
  });
}

async function addPdf(file, name, date) {
  if (file.size > MAX_PDF) throw new Error('This PDF is larger than 25 MB. Add a link to it instead.');
  if (await file.slice(0, 1024).text().then((t) => !t.includes('%PDF-'))) throw new Error('This file is not a PDF');
  const id = newId();
  try {
    await keepPdf(id, new Blob([file], { type: 'application/pdf' }));
  } catch {
    throw new Error('This browser could not keep the PDF. Add a link to it instead.');
  }
  edits().sources[id] = { pdf: true, name: name || file.name, ...(date && { date }), added: new Date().toISOString() };
  return id;
}

function addNamed(name, date) {
  const id = newId();
  edits().sources[id] = { name, ...(date && { date }), added: new Date().toISOString() };
  return id;
}

// Not a <form>, because it is also used inside the row form.
// node.finish() adds what was typed here, so that saving a value keeps its source too.
function sourceAdder(done) {
  const links = el('textarea', { rows: 2, inputmode: 'url', autocapitalize: 'none', spellcheck: 'false', dir: 'ltr' });
  const name = el('input', { maxlength: 80, dir: 'auto' });
  const date = el('input', { type: 'date' });
  const file = el('input', { type: 'file', accept: 'application/pdf,.pdf' });
  const error = el('p', { class: 'error', role: 'alert' });
  const read = async () => {
    const called = name.value.trim();
    if (!links.value.trim() && !file.files[0] && !called) throw new Error('Paste a link, choose a PDF or type a name for the source');
    const added = addLinks(links.value, called, date.value);
    if (file.files[0]) added.push(await addPdf(file.files[0], added.length ? '' : called, date.value));
    if (!added.length) added.push(addNamed(called, date.value));
    save();
    done(added);
  };
  const add = async (e) => {
    const button = e.currentTarget;
    button.disabled = true;
    error.textContent = '';
    await read().catch((err) => { error.textContent = err.message; });
    button.disabled = false;
  };
  const node = el('div', { class: 'adder' },
    el('label', {}, 'Links', el('span', { class: 'hint' }, 'One per line.'), links),
    el('label', {}, 'Or a PDF from this device', file),
    el('label', {}, 'Source name (optional)', el('span', { class: 'hint' }, 'Enough by itself when there is no link or PDF, such as a showroom visit.'), name),
    el('label', {}, 'Source date (optional)', date),
    error,
    el('button', { class: 'button quiet', type: 'button', onclick: add }, 'Add source'));
  node.typed = () => [links, name, date, file].some((i) => i.value.trim());
  node.finish = async () => { if (node.typed()) await read(); };
  return node;
}

// ---- the list of sources ----

function sourcesScreen(topic) {
  if (!state.dashboard) return missing();
  show = 'dashboard'; // Where Back leads.
  const e = edits();
  const uses = {};
  for (const row of tableRows(dashboardData(), { ...e, removed: [] })) {
    for (const key of EDITABLE) for (const link of row[key]?.links ?? []) uses[link.id] = (uses[link.id] ?? 0) + 1;
  }
  // A link of the person, and the same link as the update job read it, are one source here.
  const twins = (id, s) => (e.sources[id] && s.url ? Object.entries(allSources()).filter(([o, x]) => o !== id && x.url === s.url).map(([o]) => o) : []);
  const valuesOf = (id, s) => {
    const n = [id, ...twins(id, s)].reduce((sum, i) => sum + (uses[i] ?? 0), 0);
    return n ? count(n, 'value') : 'no values yet';
  };
  const change = (work) => () => { work(); save(); render(true); };
  const item = (id, s, ...buttons) => el('li', {},
    el('div', {}, openSource({ id, source: s }, s.title || s.name), el('span', { class: 'meta' }, [s.title && s.name, s.url && host(s.url) !== s.name && !s.title && host(s.url), s.pdf && (pdfUrls.has(id) ? 'PDF on this device' : 'PDF, not on this device'), s.date && day(s.date), (uses[id] || !s.website) && valuesOf(id, s), e.sources[id] && 'yours'].filter(Boolean).join(' · ')), e.sources[id] && !e.removed.includes(id) && linkResult(s)),
    el('div', {}, buttons));
  const doubles = new Set(Object.entries(e.sources).flatMap(([id, s]) => twins(id, s)));
  const all = Object.entries(allSources()).filter(([id]) => !doubles.has(id)).sort(([a], [b]) => Boolean(e.sources[b]) - Boolean(e.sources[a]));
  const removed = all.filter(([id]) => e.removed.includes(id));
  const websites = all.filter(([id, s]) => s.website && !e.removed.includes(id)).sort(([, a], [, b]) => a.name.localeCompare(b.name, 'en'));
  const remover = ([id, s]) => item(id, s, el('button', { class: 'link', type: 'button', 'aria-label': `Remove ${s.title || s.name}`, onclick: change(() => e.removed.push(id, ...twins(id, s))) }, 'Remove'));
  const forget = (id) => {
    delete e.sources[id];
    e.removed = e.removed.filter((r) => r !== id);
    for (const row of Object.values(e.rows)) for (const c of Object.values(row.cells)) c.links = c.links.filter((l) => l !== id);
    URL.revokeObjectURL(pdfUrls.get(id));
    pdfUrls.delete(id);
    pdfStore('readwrite', (s) => s.delete(id)).catch(() => {});
  };
  const message = el('p', { role: 'status' });
  return [
    back(`#/topic/${topic.id}`, 'Dashboard'),
    el('header', { class: 'top' }, el('h1', {}, 'Dashboard sources')),
    el('h2', {}, 'Add a source'),
    el('p', { class: 'hint' }, 'Add the page of a carmaker with the specifications of a car, or a launch article. Then press Check now: the update job tries to read its table, and new rows appear in about 3 to 5 minutes. Rows and values you typed always stay. For your own PDF, use Fill from a PDF.'),
    sourceAdder(() => render(true)),
    el('div', { class: 'actions' }, el('button', { class: 'button quiet', type: 'button', disabled: !githubKey || job.running, onclick: () => check(topic, true) }, 'Check now'), jobLine()),
    githubForm(),
    el('h2', {}, `Carmakers' official websites in China (${websites.length})`),
    el('p', { class: 'hint' }, 'The main website of each carmaker, to look up or check a car. A link listed here has not necessarily been read for the table: the values that come from a carmaker\'s site name its specification table below.'),
    el('ul', { class: 'rows sourcelist' }, websites.map(remover)),
    el('h2', {}, `Articles, tables and your own sources (${all.length - removed.length - websites.length})`),
    el('p', { class: 'hint' }, 'Removing a source hides the table\'s values that came only from it. Values you typed stay, without that link.'),
    el('ul', { class: 'rows sourcelist' }, all.filter(([id, s]) => !s.website && !e.removed.includes(id)).map(remover)),
    removed.length > 0 && el('h2', {}, `Removed (${removed.length})`),
    removed.length > 0 && el('ul', { class: 'rows sourcelist' }, removed.map(([id, s]) => item(id, s,
      el('button', { class: 'link', type: 'button', 'aria-label': `Put back ${s.title || s.name}`, onclick: change(() => { const back = [id, ...twins(id, s)]; e.removed = e.removed.filter((r) => !back.includes(r)); }) }, 'Put back'),
      e.sources[id] && ' ', e.sources[id] && el('button', { class: 'link', type: 'button', onclick: change(() => forget(id)) }, 'Delete')))),
    el('h2', {}, 'Backup'),
    el('p', { class: 'hint' }, 'Your sources, rows, values, costs and PDFs are kept only in this browser. Save them to a file to keep them safe or to move them to another device.'),
    el('div', { class: 'actions' }, el('button', { class: 'button quiet', type: 'button', onclick: () => exportEdits().catch((err) => { message.textContent = err.message; }) }, 'Save a backup')),
    el('label', {}, 'Bring in a backup', el('input', { type: 'file', accept: '.json,application/json', onchange: async (ev) => {
      try {
        await importEdits(ev.target.files[0]);
        render(true);
        document.querySelector('.imported').textContent = 'The backup was added.';
      } catch {
        message.textContent = 'This file could not be read as a dashboard backup.';
      }
    } })),
    message, el('p', { class: 'imported', role: 'status' }),
  ];
}

// ---- backup ----

async function exportEdits() {
  const pdfs = {};
  for (const [id, s] of Object.entries(edits().sources)) {
    const blob = s.pdf && await pdfStore('readonly', (store) => store.get(id)).catch(() => null);
    if (!blob) continue;
    pdfs[id] = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.split(',')[1]);
      reader.onerror = () => reject(new Error(`${s.name} could not be read`));
      reader.readAsDataURL(blob);
    });
  }
  const url = URL.createObjectURL(new Blob([JSON.stringify({ kind: 'topic-news-dashboard', edits: edits(), costs: state.costs, pdfs })], { type: 'application/json' }));
  const link = el('a', { href: url, download: `dashboard-backup-${new Date().toISOString().slice(0, 10)}.json` });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60e3);
}

function cleanSource(s) {
  return { name: String(s.name), added: s.added, ...(/^\d{4}-\d\d-\d\d$/.test(s.date) && { date: s.date }), ...(s.pdf ? { pdf: true } : s.url && { url: webAddress(s.url) }) };
}

// Adds the backup to what is here. Where both have the same thing, the backup wins.
async function importEdits(file) {
  const data = JSON.parse(await file.text());
  if (data.kind !== 'topic-news-dashboard') throw new Error('Not a backup');
  const sources = Object.fromEntries(Object.entries(data.edits.sources).map(([id, s]) => [id, cleanSource(s)]));
  const rows = {};
  for (const [id, r] of Object.entries(withLanguages(data.edits.rows))) {
    const cells = {};
    for (const [key, c] of Object.entries(r.cells)) {
      if (EDITABLE.includes(key) && (c.v === null || typeof c.v === 'string' || Number.isFinite(c.v))) cells[key] = { ...c, links: c.links.map(String), to: Number.isFinite(c.to) ? c.to : undefined, details: typeof c.details === 'string' ? c.details : undefined };
    }
    rows[id] = { own: Boolean(r.own), version: VERSIONS.includes(r.version) ? r.version : 'Chinese', company: String(r.company), model: String(r.model), trim: String(r.trim), cells };
  }
  const removed = data.edits.removed.map(String);
  for (const [id, content] of Object.entries(data.pdfs ?? {})) {
    if (sources[id]?.pdf) await keepPdf(id, new Blob([Uint8Array.from(atob(content), (c) => c.charCodeAt(0))], { type: 'application/pdf' }));
  }
  const e = edits();
  Object.assign(e.sources, sources);
  Object.assign(e.rows, rows);
  e.removed = [...new Set([...e.removed, ...removed])];
  const costs = Object.entries(data.costs ?? {}).filter(([k, v]) => (k === 'price' ? v === 'msrp' || v === 'promo' : ['shipping', 'vat', 'clearance', 'egp'].includes(k) && v >= 0));
  state.costs = { ...state.costs, ...Object.fromEntries(costs) };
  save();
}

// Earlier versions had a column "English system language" with Yes or No.
function withLanguages(rows) {
  for (const row of Object.values(rows ?? {})) {
    const { english, ...cells } = row.cells;
    if (!english) continue;
    const v = english.v == null ? null : /^no\b/i.test(english.v) ? 'Chinese' : 'Chinese, English';
    row.cells = { ...cells, languages: cells.languages ?? { ...english, v } };
  }
  return rows;
}

// ---- adding and editing a row ----

const NUMBERS = new Set(['range', 'battery', 'cycles', 'msrp', 'promo', 'vat', 'power', 'topspeed', 'accel', 'dcpeak', 'energy', 'curb', 'wheelbase', 'ground', 'frunk', 'trunk', 'trunkfold', 'driverscreen', 'centerscreen', 'wireless', 'cameras']);
const latinDigits = (t) => t.replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/٫/g, '.').replace(/٬/g, ',');

// What was typed, as it is stored: a number, a range of numbers, a text, or null for nothing.
function readValue(key, typed) {
  const text = typed.trim();
  if (!text) return { v: null };
  const plain = latinDigits(text);
  const one = '((?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d+)?)';
  const found = new RegExp(`^${one}(?:\\s*[–-]\\s*${one})?$`).exec(plain)?.slice(1).filter(Boolean).map((n) => Number(n.replace(/,/g, '')));
  if (NUMBERS.has(key) && found?.length === 1) return { v: found[0] };
  if (NUMBERS.has(key) && !MONEY.has(key) && found && found[0] <= found[1]) return { v: found[0], to: found[1] };
  if (MONEY.has(key)) throw new Error(`${COLUMNS.find(([k]) => k === key)[1]} must be a number, such as 12,500`);
  return { v: key === 'year' || key === 'level' ? plain : text };
}

const typed = (c) => (c.v == null ? '' : c.to != null ? `${c.v}–${c.to}` : String(c.v));

// A list of the sources, where a new one can be added too.
function picker(label, onpick, { open = false } = {}) {
  const select = el('select', { 'aria-label': label });
  const slot = el('div', {});
  const mine = (id) => Number(Boolean(state.edits?.sources?.[id])); // Listed first.
  const fill = (chosen = '') => {
    select.replaceChildren(el('option', { value: '' }, label), ...activeSources().sort(([a], [b]) => mine(b) - mine(a)).map(([sid, s]) => el('option', { value: sid }, s.title || s.name)), el('option', { value: 'new' }, 'New link or PDF…'));
    select.value = chosen;
  };
  select.addEventListener('focus', () => fill(select.value));
  const showAdder = () => slot.replaceChildren(sourceAdder((ids) => { slot.replaceChildren(); fill(); ids.forEach((s) => onpick(s, fill)); }));
  select.addEventListener('change', () => {
    slot.replaceChildren();
    if (select.value === 'new') showAdder();
    else onpick(select.value, fill);
  });
  fill(open ? 'new' : '');
  if (open) showAdder();
  return { nodes: [select, slot], typed: () => Boolean(slot.firstChild?.typed()), finish: async () => slot.firstChild?.finish() };
}

// One value with its currency and sources. usual() gives the source for a new value.
// alone: the only value in its form, so its source is always asked for.
function valueField([key, label], cell, usual, restore, alone) {
  const start = { v: null, cur: 'USD', links: [], details: '', copied: null };
  const f = { key, start, links: null }; // links stays null until a source is added or removed here
  const input = el('input', { name: key, dir: 'auto', type: key === 'launch' ? 'date' : 'text', inputmode: NUMBERS.has(key) ? 'decimal' : null, maxlength: 300 });
  const money = MONEY.has(key) && el('select', { 'aria-label': `Currency of ${label}` }, ['USD', 'EGP'].map((c) => el('option', { value: c }, c)));
  const chips = el('ul', { class: 'chips' });
  const source = picker('Add a source for this value', (s, fill) => { if (s) f.links = [...new Set([...f.now(), s])]; fill(); f.draw(); }, { open: alone && !cell?.links.length });
  const details = el('input', { maxlength: 300, dir: 'auto' });
  const detailsBox = el('label', {}, 'Details of the source (optional)', el('span', { class: 'hint' }, 'Such as the page number or the exact words.'), details);
  const more = el('div', { class: 'field' }, source.nodes, detailsBox);
  f.finish = async () => {
    if (!alone && !input.value.trim()) return;
    if (alone && !input.value.trim() && (source.typed() || f.links?.length || details.value.trim() !== start.details)) throw new Error('Type the value too');
    await source.finish();
  };
  f.edited = () => f.changed() || Boolean(f.links) || details.value.trim() !== start.details;
  f.changed = () => input.value.trim() !== typed(start) || Boolean(money && input.value.trim() && money.value !== start.cur);
  f.now = () => f.links ?? (f.changed() ? (usual() ? [usual()] : []) : start.links);
  f.read = () => ({ ...readValue(key, input.value), links: f.now(), ...(money && money.value === 'EGP' && { cur: 'EGP' }), ...(details.value.trim() && input.value.trim() && { details: details.value.trim() }), ...(start.copied && !f.changed() && { copied: start.copied }) });
  f.draw = () => {
    const sources = allSources();
    more.hidden = !alone && !input.value.trim();
    detailsBox.hidden = !alone && !f.edited() && !start.details;
    chips.replaceChildren(...(alone || input.value.trim() ? f.now() : []).filter((s) => sources[s]).map((s) => el('li', {}, el('span', { dir: 'auto' }, sources[s].title || sources[s].name),
      el('button', { class: 'link', type: 'button', 'aria-label': `Remove this source from ${label}`, onclick: () => { f.links = f.now().filter((l) => l !== s); f.draw(); } }, 'Remove'))));
  };
  f.set = (cell, copied) => {
    Object.assign(start, { v: cell?.v ?? null, to: cell?.to, cur: cell?.cur ?? 'USD', links: cell?.links.map((l) => l.id) ?? [], details: cell?.details ?? '', copied: copied ?? cell?.copied ?? null });
    f.links = null;
    details.value = start.details;
    input.value = typed(start);
    if (money) money.value = start.cur;
    f.draw();
  };
  f.set(cell);
  input.addEventListener('input', f.draw);
  if (money) money.addEventListener('change', f.draw);
  if (alone && !NUMBERS.has(key) && key !== 'launch') input.setAttribute('list', 'usual-values');
  f.node = el('div', { class: 'field' },
    el('label', {}, label, money ? el('span', { class: 'pair' }, input, money) : input), chips,
    more,
    restore && el('button', { class: 'link', type: 'button', onclick: () => f.set(restore()) }, 'Restore the original'));
  return f;
}

// Forgets the person's change to one value, and gives the value that is left.
function restoreValue(id, key) {
  const row = state.edits.rows[id];
  delete row.cells[key];
  const base = dashboardData().rows.find((r) => rowId(r) === id);
  if (base && !Object.keys(row.cells).length && [...NAMES].every((k) => row[k] === (base[k] ?? 'Chinese'))) delete state.edits.rows[id];
  save();
  return tableRows(dashboardData(), state.edits).find((r) => r.id === id)?.[key];
}
const isChanged = (id, key) => !state.edits?.rows?.[id]?.own && Boolean(state.edits?.rows?.[id]?.cells?.[key]);

// The values that can always be changed without leaving the table. The others
// can when they are empty or typed by the person.
const IN_TABLE = {
  languages: { name: 'system languages', label: 'System languages', hint: 'Type every language of the car\'s own menus with commas between them, such as Chinese, English. The voice assistant does not count.' },
  promo: { name: 'promo price', label: 'Promo price', hint: 'Type the price in USD or EGP. Leave the price empty to use the MSRP in the total.' },
  vat: { name: 'customs/VAT', label: 'Customs/VAT amount', hint: 'Type the exact amount for this car in USD or EGP. Leave it empty to use the percentage in Costs.' },
};

const cellText = (key) => IN_TABLE[key] ?? {
  name: labelOf(key),
  label: labelOf(key),
  hint: key === 'launch' ? 'Choose the date.' : MONEY.has(key) ? 'Type the price in USD or EGP.' : NUMBERS.has(key) ? 'Type a number, or a range such as 40–50.' : 'Type the value. Words that other cars use in this column are suggested, so that the filters keep them together.',
};
const canOpen = (cell, key) => Boolean(IN_TABLE[key] || (EDITABLE.includes(key) && (!cell || cell.differs || cell.mine)));

// The texts used most in a column, to choose from while typing.
function usualValues(key) {
  const count = new Map();
  for (const r of dashboardData().rows) if (typeof r[key]?.v === 'string') count.set(r[key].v, (count.get(r[key].v) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1]).slice(0, 40).map(([v]) => v);
}

function openCell(row, key, redraw) {
  const { label, hint } = cellText(key);
  const dialog = el('dialog', { class: 'choices', 'aria-label': `${label} of ${row.model} ${row.trim}` });
  const error = el('p', { class: 'error', role: 'alert' });
  const finish = () => { dialog.close(); redraw(); document.getElementById(`${key}-${row.id}`)?.focus({ preventScroll: true }); };
  const field = valueField([key, label], row[key], () => '', isChanged(row.id, key) && (() => { const left = restoreValue(row.id, key); finish(); return left; }), true);
  const submit = async (event) => {
    event.preventDefault();
    const button = event.target.querySelector('.actions .button');
    button.disabled = true;
    try {
      await field.finish();
      const cell = field.read();
      if (field.edited()) {
        const { rows } = edits();
        rows[row.id] ??= { own: false, ...Object.fromEntries(NAMES.map((n) => [n, row[n]])), cells: {} };
        if (cell.v == null && (row.own || key === 'vat')) restoreValue(row.id, key);
        else rows[row.id].cells[key] = cell;
        save();
      }
      finish();
    } catch (err) {
      error.textContent = err.message;
      button.disabled = false;
    }
  };
  dialog.append(el('h2', { dir: 'auto' }, `${row.model} ${row.trim}`), el('form', { class: 'form', novalidate: true, onsubmit: submit, oninput: () => { error.textContent = ''; } },
    el('p', { class: 'hint' }, `${hint} Add its source below: a link, a PDF or a name. The change stays in this browser.`),
    field.node, el('datalist', { id: 'usual-values' }, usualValues(key).map((v) => el('option', { value: v }))), error,
    el('div', { class: 'actions' }, el('button', { class: 'button' }, 'Save'), el('button', { class: 'button quiet', type: 'button', onclick: () => dialog.close() }, 'Cancel'))));
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}

function rowScreen(topic, id) {
  if (!state.dashboard) return missing();
  show = 'dashboard'; // Where Back leads.
  const rows = tableRows(dashboardData(), state.edits);
  const row = id === 'new' ? null : rows.find((r) => r.id === id);
  if (id !== 'new' && !row) return missing();
  let usual = ''; // The source for every value typed here, unless another is chosen.
  const fields = new Map();
  const error = el('p', { class: 'error', role: 'alert' });

  const name = (key, label) => el('label', {}, label, el('input', { name: key, dir: 'auto', maxlength: 80, required: true, value: row?.[key] ?? '' }));
  const columns = COLUMNS.filter(([key]) => EDITABLE.includes(key)).map((column) => {
    const field = valueField(column, row?.[column[0]], () => usual, isChanged(id, column[0]) && (() => restoreValue(id, column[0])));
    fields.set(column[0], field);
    return field.node;
  });
  const submit = async (event) => {
    event.preventDefault();
    const form = Object.fromEntries(new FormData(event.target));
    try {
      const names = Object.fromEntries(['company', 'model', 'trim'].map((key) => [key, form[key].trim()]));
      for (const [key, value] of Object.entries(names)) if (!value) throw new Error(`Fill in the ${key}`);
      // Sources that were typed, but not added yet.
      await usualPicker.finish();
      for (const f of fields.values()) await f.finish();
      const e = edits();
      const saved = e.rows[id];
      const cells = { ...saved?.cells };
      let filled = 0;
      for (const f of fields.values()) {
        const cell = f.read();
        if (cell.v != null) filled++;
        if (row && !f.edited()) continue;
        if (cell.v == null && (!row || row.own)) delete cells[f.key];
        else cells[f.key] = cell;
      }
      if (!filled) throw new Error('Fill in at least one value');
      const target = row ? id : newId();
      e.rows[target] = { own: !row || row.own, version: form.version, ...names, cells };
      save();
      // Make sure that the row can be seen in the table.
      Object.assign(picks, { checks: { company: [names.company], model: [names.model] }, limits: {}, top: 0 });
      show = 'dashboard';
      location.hash = `#/topic/${topic.id}`;
    } catch (err) {
      error.textContent = err.message;
    }
  };
  const usualPicker = picker('No source', (s, fill) => { usual = s; fill(s); for (const f of fields.values()) f.draw(); });
  const undo = (label, text) => el('details', { class: 'danger' }, el('summary', {}, label), el('p', {}, text),
    el('button', { class: 'button red', type: 'button', onclick: () => { delete edits().rows[id]; picks.checks = {}; save(); location.hash = `#/topic/${topic.id}`; } }, label));

  return [
    back(`#/topic/${topic.id}`, 'Dashboard'),
    el('header', { class: 'top' }, el('h1', {}, row ? 'Edit row' : 'Add a row')),
    el('form', { class: 'form', onsubmit: submit, novalidate: true },
      !row && el('label', {}, 'Start from a copy (optional)', el('span', { class: 'hint' }, 'Copies the specs with their sources, but not the prices or launch date. Check them, because another version can differ.'),
        el('select', { onchange: (e) => {
          const from = rows.find((r) => r.id === e.target.value);
          const form = e.target.form;
          for (const key of ['company', 'model', 'trim']) form.elements[key].value = from?.[key] ?? '';
          for (const f of fields.values()) f.set(['msrp', 'promo', 'vat', 'launch'].includes(f.key) ? null : from?.[f.key], from && `${from.version} ${from.trim}`);
        } }, el('option', { value: '' }, 'Empty row'), rows.map((r) => el('option', { value: r.id }, `${r.model} ${r.trim} (${[r.version, r.year?.v].filter(Boolean).join(', ')})`)))),
      el('label', {}, 'Version', el('select', { name: 'version' }, VERSIONS.map((v) => el('option', { value: v, selected: (row?.version ?? 'Global') === v }, v)))),
      name('company', 'Company'), name('model', 'Model'), name('trim', 'Official trim'),
      el('div', { class: 'field' }, el('strong', {}, 'Source for the values you type'), el('span', { class: 'hint' }, 'Used for every value you add or change below, unless you choose another one there.'),
        usualPicker.nodes),
      columns,
      error,
      el('button', { class: 'button' }, 'Save row')),
    row?.own && undo('Delete this row', "This removes your row. It can't be undone."),
    row && !row.own && row.edited && undo('Restore the original row', 'This removes all your changes to this row.'),
  ];
}
