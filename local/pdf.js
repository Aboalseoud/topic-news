/* Fills the dashboard from a PDF: a specification sheet or a brochure. pdf.js
   reads the file inside the browser, so the PDF is not sent anywhere;
   lib/pdfspecs.js finds the values, and the person checks them on a screen
   before they are saved like the values that they type. */

const PDF_READER = new URL('pdf/', SITE).href;
const PDF_PAGES = 80;
const readings = new Map(); // source id: { page, pages } while reading, then { result } or { error }

let pdfReader = null;
function loadPdfReader() {
  pdfReader ??= import(`${PDF_READER}pdf.min.js`).then((lib) => {
    lib.GlobalWorkerOptions.workerSrc = `${PDF_READER}pdf.worker.min.js`;
    return lib;
  }).catch(() => {
    pdfReader = null;
    throw new Error('The PDF reader could not be loaded. Check your connection and try again.');
  });
  return pdfReader;
}

async function readPdfPages(lib, data, progress) {
  const loading = lib.getDocument({ data, cMapUrl: `${PDF_READER}cmaps/`, cMapPacked: true, fontExtraProperties: true, verbosity: 0 });
  try {
    const doc = await loading.promise;
    const pages = [];
    const count = Math.min(doc.numPages, PDF_PAGES);
    for (let n = 1; n <= count; n++) {
      progress(n, count);
      const page = await doc.getPage(n);
      const [text, operators] = await Promise.all([page.getTextContent(), page.getOperatorList()]);
      pages.push({
        n,
        items: text.items.filter((i) => i.str).map((i) => ({ s: i.str, x: i.transform[4], y: i.transform[5], w: i.width, h: Math.hypot(i.transform[2], i.transform[3]) || i.height })),
        glyphs: PdfSpecs.unknownGlyphs(operators, lib.OPS),
        marks: PdfSpecs.drawnMarks(operators, lib.OPS),
      });
      page.cleanup();
    }
    return { pages: PdfSpecs.pageCells(pages), left: doc.numPages - count };
  } catch (err) {
    throw new Error(err?.name === 'PasswordException' ? 'This PDF is locked with a password' : 'This PDF could not be read');
  } finally {
    loading.destroy();
  }
}

async function readPdf(id, changed) {
  if (readings.has(id) && !readings.get(id).error) return;
  const reading = {};
  readings.set(id, reading);
  try {
    const blob = await pdfStore('readonly', (s) => s.get(id));
    if (!blob) throw new Error('This PDF is not on this device. Add it here again.');
    const lib = await loadPdfReader();
    const { pages, left } = await readPdfPages(lib, new Uint8Array(await blob.arrayBuffer()), (page, count) => { Object.assign(reading, { page, count }); changed(); });
    reading.result = { ...PdfSpecs.pdfSpecs(pages, Official), left, car: carIn(pages, edits().sources[id].name) };
  } catch (err) {
    reading.error = err.message;
  }
  changed();
}

// The car that the brochure is about, as far as its words and its file name
// say it. Only fills the form: the person can change it.
function carIn(pages, file) {
  const rows = dashboardData().rows;
  const words = `${file.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ')}\n${pages.slice(0, 3).flatMap((p) => p.cells.map((c) => c.s)).join('\n')}`;
  const known = (name) => name.replace(/[^\w ]/g, '\\$&');
  // The company named most, written as companies write it: not "smart key".
  const times = (name) => words.match(new RegExp(`(?<![\\w-])(?:${known(name)}|${known(name.toUpperCase())})(?![\\w-])${name === 'Smart' ? '(?= #\\d)' : ''}`, 'g'))?.length ?? 0;
  const company = [...new Set(rows.map((r) => r.company))].map((name) => ({ name, n: times(name) })).filter((c) => c.n).sort((x, y) => y.n - x.n || y.name.length - x.name.length)[0]?.name ?? '';
  // "BYD ATTO 2 DM-i Specification": the words after the company, the ones used most.
  const after = new Map();
  if (company) {
    for (const [, name] of words.matchAll(new RegExp(`(?<![\\w-])${known(company)}[ \\t]+((?:(?!spec|brochure|leaflet|price|auto|south|europe|blade|battery|digital|app|store|key|uk\\b)#?[A-Za-z0-9-]+[ \\t]?){1,4})`, 'gi'))) after.set(name.trim(), (after.get(name.trim()) ?? 0) + 1);
  }
  const model = [...after].filter(([name]) => /\d|^[A-Z]/.test(name)).sort((x, y) => y[1] - x[1] || y[0].length - x[0].length)[0]?.[0] ?? '';
  return { company, model, year: /\b(20[23]\d)\b/.exec(file)?.[1] ?? '' };
}

const count = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`;

function readingText(id) {
  const r = readings.get(id);
  if (!r) return '';
  if (r.error) return r.error;
  if (!r.result) return r.page ? `Reading page ${r.page} of ${r.count}…` : 'Reading…';
  if (r.result.text < 40) return 'This PDF holds only pictures, without text, so nothing can be read from it.';
  return r.result.found ? `Found ${count(r.result.found, 'value')} for ${count(r.result.trims.length, 'trim')}.` : 'No specifications were recognized in it.';
}

// The part of "Edit topic" with the PDFs. It draws itself again, so that the
// rest of the form keeps what was typed.
function pdfSection(topic) {
  const node = el('section', { class: 'pdfs' });
  const error = el('p', { class: 'error', role: 'alert' });
  const file = el('input', { type: 'file', accept: 'application/pdf,.pdf', multiple: true, id: 'topic-pdfs' });
  const list = el('ul', { class: 'rows sourcelist', 'aria-live': 'polite' });
  const draw = () => {
    const e = edits();
    const uses = {};
    for (const row of Object.values(e.rows)) for (const c of Object.values(row.cells)) for (const id of c.links ?? []) uses[id] = (uses[id] ?? 0) + 1;
    list.replaceChildren(...Object.entries(e.sources).filter(([id, s]) => s.pdf && !e.removed.includes(id)).reverse().map(([id, s]) => {
      const ready = readings.get(id)?.result;
      const busy = readings.has(id) && !ready && !readings.get(id).error;
      return el('li', {},
        el('div', {}, openSource({ id, source: s }, s.name), el('span', { class: 'meta' }, [readingText(id), uses[id] ? `${count(uses[id], 'value')} in the dashboard` : ''].filter(Boolean).join(' '))),
        el('div', {},
          ready?.found ? el('a', { class: 'button', href: `#/pdf/${topic.id}/${id}` }, 'Check and fill') : !busy && !ready && el('button', { class: 'link', type: 'button', onclick: () => readPdf(id, draw) }, 'Read it'), ' ',
          el('button', { class: 'link', type: 'button', 'aria-label': `Remove ${s.name}`, onclick: () => { e.removed.push(id); save(); draw(); } }, 'Remove')));
    }));
  };
  file.addEventListener('change', async () => {
    error.textContent = '';
    for (const f of [...file.files]) {
      try {
        const id = await addPdf(f, '');
        save();
        draw();
        await readPdf(id, draw);
      } catch (err) {
        error.textContent = `${f.name}: ${err.message}`;
      }
    }
    file.value = '';
  });
  draw();
  node.append(el('h2', {}, 'PDFs for the dashboard'),
    el('p', { class: 'hint' }, 'Add specification sheets or brochures, in English or Chinese. The page reads the values for each trim, and you check them before they go into the dashboard. The PDFs stay in this browser and are not sent anywhere.'),
    el('label', {}, 'Add PDFs from this device', file), error, list);
  return node;
}

// The values found in one PDF, to check and save.
function pdfScreen(topic, id) {
  const source = state.edits?.sources?.[id];
  if (!state.dashboard || !source?.pdf) return missing();
  show = 'dashboard';
  const head = [back(`#/edit/${topic.id}`, 'Edit topic'), el('header', { class: 'top' }, el('h1', {}, 'Fill from a PDF')), el('p', { dir: 'auto' }, openSource({ id, source }, source.name))];
  const { result, error: failed } = readings.get(id) ?? {};
  if (!result) {
    const status = el('p', { role: 'status', class: failed ? 'error' : null }, readingText(id) || 'Reading…');
    if (!failed && !readings.has(id)) readPdf(id, () => { status.textContent = readingText(id); if (!status.isConnected) return; const r = readings.get(id); if (r.result || r.error) render(true); });
    return [...head, status];
  }
  if (!result.found) return [...head, el('p', {}, readingText(id)), el('p', {}, el('a', { class: 'button quiet', href: `#/row/${topic.id}/new` }, 'Type the values in a new row')), el('p', { class: 'hint' }, 'You can choose this PDF as their source there.')];

  const rows = tableRows(dashboardData(), state.edits);
  const names = {};
  const field = (key, label, value, extra) => el('label', {}, label, names[key] = el('input', { name: key, dir: 'auto', maxlength: 80, value, autocomplete: 'off', ...extra }));
  const options = (key, list) => el('datalist', { id: key }, [...new Set(list)].sort((a, b) => a.localeCompare(b, 'en')).map((v) => el('option', { value: v })));
  const version = el('select', { name: 'version' }, VERSIONS.map((v) => el('option', { value: v, selected: v === (result.chinese ? 'Chinese' : 'Global') }, v)));
  const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

  const cards = result.trims.map((trim, n) => {
    const card = { trim };
    const where = el('select', { 'aria-label': `Where to put trim ${n + 1}` });
    const name = el('input', { dir: 'auto', maxlength: 80, value: trim.name });
    const nameBox = el('label', {}, 'Official trim', name);
    const list = el('ul', { class: 'found' });
    const values = Object.entries(trim.cells).filter(([key]) => EDITABLE.includes(key)).sort(([a], [b]) => EDITABLE.indexOf(a) - EDITABLE.indexOf(b)).map(([key, c]) => {
      const use = el('input', { type: 'checkbox', 'aria-label': `Use ${labelOf(key)}` });
      const input = el('input', { dir: 'auto', maxlength: 300, value: typed(c), 'aria-label': `${labelOf(key)} of ${trim.name || 'this car'}` });
      const now = el('span', { class: 'hint' });
      input.addEventListener('input', () => { use.checked = Boolean(input.value.trim()); });
      list.append(el('li', {}, el('label', { class: 'check' }, use, el('span', {}, labelOf(key))), el('div', {}, input, now, el('span', { class: 'hint', dir: 'auto' }, `Page ${c.page}: “${c.q}”${c.said ? ` (${c.said})` : ''}`))));
      return { key, c, use, input, now };
    });
    card.draw = () => {
      const row = rows.find((r) => r.id === where.value);
      nameBox.hidden = where.value !== 'new';
      list.hidden = where.value === 'skip';
      for (const v of values) {
        const old = row?.[v.key];
        const has = old && !old.differs;
        v.use.checked = !has;
        v.now.textContent = !row ? '' : !has ? 'The dashboard says: Not stated' : same(typed(old), v.input.value) ? 'The dashboard says the same' : `The dashboard says: ${typed(old)}`;
      }
    };
    // The rows of this company, with a row that has the same names chosen.
    card.fill = () => {
      const chosen = where.value;
      const mine = rows.filter((r) => same(r.company, names.company.value)).sort((a, b) => same(b.model, names.model.value) - same(a.model, names.model.value) || a.model.localeCompare(b.model, 'en'));
      const match = mine.find((r) => same(r.model, names.model.value) && r.version === version.value && same(r.trim, trim.name));
      where.replaceChildren(el('option', { value: 'new' }, 'A new row'), el('option', { value: 'skip' }, 'Nowhere: skip this trim'),
        mine.length ? el('optgroup', { label: 'A row of the dashboard' }, mine.map((r) => el('option', { value: r.id }, `${r.model} ${r.trim} (${[r.version, r.year?.v].filter(Boolean).join(', ')})`))) : '');
      where.value = card.touched && [...where.options].some((o) => o.value === chosen) ? chosen : match?.id ?? 'new';
      card.draw();
    };
    where.addEventListener('change', () => { card.touched = true; card.draw(); });
    Object.assign(card, { where, name, values, node: el('fieldset', { class: 'trimcard' }, el('legend', { dir: 'auto' }, trim.name || 'This car'), el('label', {}, 'Put these values in', where), nameBox, list) });
    return card;
  });

  const error = el('p', { class: 'error', role: 'alert' });
  const submit = (event) => {
    event.preventDefault();
    try {
      const car = Object.fromEntries(Object.entries(names).map(([key, input]) => [key, input.value.trim()]));
      const used = cards.filter((c) => c.where.value !== 'skip');
      if (!used.length) throw new Error('Every trim is skipped. Choose where to put at least one.');
      const ready = used.map(({ where, name, values, trim }) => {
        const fresh = where.value === 'new';
        if (fresh) for (const [key, label] of [['company', 'company'], ['model', 'model']]) if (!car[key]) throw new Error(`Fill in the ${label}`);
        if (fresh && !name.value.trim()) throw new Error('Fill in the official trim of each new row');
        if (fresh && car.year && !/^20\d\d$/.test(latinDigits(car.year))) throw new Error('The model year must be a year, such as 2026');
        const cells = {};
        for (const v of values) {
          if (!v.use.checked || !v.input.value.trim()) continue;
          const read = readValue(v.key, v.input.value);
          const changed = v.input.value.trim() !== typed(v.c);
          cells[v.key] = { ...read, links: [id], details: `Page ${v.c.page}: “${v.c.q}”${changed ? ' (value changed by you)' : v.c.said ? ` (${v.c.said})` : ''}`.slice(0, 300) };
        }
        if (fresh && car.year) cells.year = { v: latinDigits(car.year), links: [] };
        if (fresh && !Object.keys(cells).some((k) => k !== 'year')) throw new Error(`Choose at least one value for ${trim.name || 'this car'}, or skip it`);
        return { fresh, target: fresh ? newId() : where.value, trim: name.value.trim(), cells };
      });
      const keys = new Set(used.flatMap((c) => (c.where.value === 'new' ? [] : [c.where.value])));
      if (keys.size < used.filter((c) => c.where.value !== 'new').length) throw new Error('Two trims go into the same row. Choose another row for one of them.');
      if (!ready.some((r) => Object.keys(r.cells).length)) throw new Error('No value is chosen');
      const e = edits();
      const seen = { company: new Set(), model: new Set() };
      for (const { fresh, target, trim, cells } of ready) {
        const row = rows.find((r) => r.id === target);
        const from = fresh ? { version: version.value, company: car.company, model: car.model, trim } : Object.fromEntries(NAMES.map((k) => [k, row[k]]));
        if (Object.keys(cells).length) {
          e.rows[target] ??= { own: fresh, ...from, cells: {} };
          Object.assign(e.rows[target].cells, cells);
        }
        seen.company.add(from.company);
        seen.model.add(from.model);
      }
      save();
      // Only these cars, so that the person sees what was filled in.
      Object.assign(picks, { checks: { company: [...seen.company], model: [...seen.model] }, limits: {}, top: 0, left: 0 });
      location.hash = `#/topic/${topic.id}`;
    } catch (err) {
      error.textContent = err.message;
    }
  };
  const form = el('form', { class: 'form', novalidate: true, onsubmit: submit },
    field('company', 'Company', result.car.company, { list: 'pdf-companies' }), field('model', 'Model', result.car.model, { list: 'pdf-models' }), field('year', 'Model year (optional)', result.car.year, { inputmode: 'numeric' }),
    el('label', {}, 'Version', version),
    options('pdf-companies', rows.map((r) => r.company)), options('pdf-models', rows.map((r) => r.model)),
    cards.map((c) => c.node), error,
    el('button', { class: 'button' }, 'Save to the dashboard'));
  const refill = () => cards.forEach((c) => c.fill());
  for (const input of [names.company, names.model, version]) input.addEventListener('change', refill);
  refill();
  return [...head,
    el('p', {}, `${readingText(id)} Check them against the PDF, correct what is wrong and untick what you don't want.`),
    result.unread > 0 && el('p', { class: 'hint' }, `${count(result.unread, 'text')} in this PDF could not be read, because the file does not say which characters it uses. Add those values yourself.`),
    result.left > 0 && el('p', { class: 'hint' }, `Only the first ${PDF_PAGES} pages were read.`),
    form];
}
