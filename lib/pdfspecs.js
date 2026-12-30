// Reads the specification table of a car brochure (PDF). pageCells() turns what
// pdf.js finds on a page into cells with a place; pdfSpecs() finds the trims
// and the values for the dashboard's columns in them. Labels are read in
// English here, and in Chinese by officialCells() of official.js. What is not
// clearly said stays out: the person checks the rest before it is saved.

const TICK = '●';
const CIRCLE = '○';
const DASH = '—';

// ---- from the page to cells ----

// Some brochures leave out which characters their digits are, but embed them in
// order. Ten codes in a row, all of one width in each font, are the digits 0 to 9.
export function digitCodes(glyphs) {
  const codes = [...new Set(glyphs.map((g) => g.code))].sort((a, b) => a - b);
  const inOrder = codes.length === 10 && codes[9] - codes[0] === 9 && new Set(glyphs.map((g) => `${g.font} ${g.width}`)).size === new Set(glyphs.map((g) => g.font)).size;
  return inOrder ? codes[0] : null;
}

// The characters without a meaning, in the order in which the page draws them.
export function unknownGlyphs(operators, OPS) {
  const out = [];
  let font = '';
  operators.fnArray.forEach((fn, i) => {
    if (fn === OPS.setFont) [font] = operators.argsArray[i];
    if (fn !== OPS.showText) return;
    for (const g of operators.argsArray[i][0]) if (g && typeof g === 'object' && g.unicode === '\ufffd') out.push({ font, code: g.originalCharCode, width: Math.round(g.width / 4) });
  });
  return out;
}

// Dots and dashes that are drawn as shapes instead of written.
export function drawnMarks(operators, OPS) {
  const marks = [];
  let m = [1, 0, 0, 1, 0, 0];
  const saved = [];
  const times = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
  operators.fnArray.forEach((fn, i) => {
    const args = operators.argsArray[i];
    if (fn === OPS.save) saved.push(m);
    else if (fn === OPS.restore) m = saved.pop() ?? m;
    else if (fn === OPS.transform) m = times(m, args);
    else if (fn === OPS.paintFormXObjectBegin) { saved.push(m); if (args?.[0]) m = times(m, args[0]); } else if (fn === OPS.paintFormXObjectEnd) m = saved.pop() ?? m;
    else if (fn === OPS.constructPath && args[2] && args[0] !== OPS.endPath) {
      const [x0, y0, x1, y1] = [0, 1, 2, 3].map((k) => args[2][k]);
      const [a, b] = [[x0, y0], [x1, y1]].map(([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]);
      const [w, h] = [Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])];
      const filled = [OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke].includes(args[0]);
      // Round shapes have curves, unlike the squares of a grid.
      const curved = [...Object.values(args[1]?.[0] ?? [])].length > 24;
      if (w >= 1.5 && w <= 9 && Math.abs(w - h) < 0.35 && curved) marks.push({ drawn: true, s: filled ? TICK : CIRCLE, x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w, h });
    }
  });
  return marks;
}

const wide = /[\u2e80-\u9fff\uff00-\uffef]/;

// items: { s, x, y, w, h }. Pieces of one phrase become one cell.
export function joinCells(items) {
  const left = items.filter((i) => i.s.trim()).map((i) => ({ ...i })).sort((a, b) => a.x - b.x);
  const cells = [];
  for (const i of left) {
    const before = cells.findLast((c) => Math.abs(c.y - i.y) < 0.6 * Math.max(c.h, i.h) && i.x - (c.x + c.w) < 0.55 * Math.min(c.h, i.h) && i.x - (c.x + c.w) > -c.h);
    if (before && !isMark(i.s) && !isMark(before.s)) {
      // The small raised number of a footnote.
      if (i.h < 0.75 * before.h && i.y > before.y + 0.15 * before.h && /^[\d,*]+$/.test(i.s.trim())) { before.w = i.x + i.w - before.x; continue; }
      const gap = i.x - (before.x + before.w);
      before.s += (gap > 0.15 * i.h && !/\s$/.test(before.s) && !(wide.test(before.s.at(-1)) && wide.test(i.s[0])) ? ' ' : '') + i.s;
      before.w = Math.max(before.w, i.x + i.w - before.x);
    } else cells.push(i);
  }
  for (const c of cells) c.s = c.s.replace(/\s+/g, ' ').trim();
  // Not the lines of a table of contents.
  return cells.filter((c) => !/[.…·]{4,}/.test(c.s));
}

const YES = /^(?:[●■✓✔√•◆⬤\uf06c\uf0fc]|yes|standard|std\.?|标配|有)$/i;
const MAYBE = /^(?:[○□◇◯\uf0a1]|optional|opt\.?|选配)$/i;
const NO = /^(?:[-–—―−×✗✕xX/]|no|none|n\/?a|not available|无)$/i;
const isMark = (s) => /^[●■✓✔√•◆⬤\uf06c\uf0fc○□◇◯\uf0a1–—―−×✗✕-]$/.test(s.trim());
const markOf = (s) => (YES.test(s) ? TICK : MAYBE.test(s) ? CIRCLE : NO.test(s) ? DASH : null);
const isValue = (s) => markOf(s) != null || /^[<>≤≥~+]?\s*\d/.test(s);

// pages: [{ n, items, glyphs, marks }], as read by local/pdf.js.
export function pageCells(pages) {
  const zero = digitCodes(pages.flatMap((p) => p.glyphs));
  return pages.map(({ n, items, glyphs, marks }) => {
    const unknown = items.reduce((sum, i) => sum + (i.s.match(/\ufffd/g)?.length ?? 0), 0);
    let at = 0;
    const known = zero == null || unknown !== glyphs.length ? items : items.map((i) => ({ ...i, s: i.s.replace(/\ufffd/g, () => String(glyphs[at++].code - zero)) }));
    return { n, cells: [...joinCells(known), ...marks] };
  });
}

// ---- from cells to tables ----

const mid = (c) => c.x + c.w / 2;
// The height of a cell on the page: the middle of its small letters or its dot.
const level = (c) => c.y + (c.drawn ? 0.5 : 0.35) * c.h;

// Lines of cells, from the top of the page to the bottom.
function linesOf(cells) {
  const lines = [];
  for (const c of [...cells].sort((a, b) => level(b) - level(a))) {
    const line = lines.findLast((l) => Math.abs(l.y - level(c)) < 0.45 * Math.min(l.h, c.h));
    if (line) line.cells.push(c); else lines.push({ y: level(c), h: c.h, cells: [c] });
  }
  for (const l of lines) l.cells.sort((a, b) => a.x - b.x);
  return lines;
}


// Which columns each value of a row belongs to. A value that stands in the
// middle of several columns holds for all of them. Null when it is not clear.
export function share(columns, values) {
  const step = Math.min(...columns.slice(1).map((x, i) => x - columns[i]));
  const near = (x, at) => Math.abs(x - at) <= (Number.isFinite(step) ? 0.3 * step : Infinity);
  if (!values.length) return null;
  if (columns.length === 1) return values.length === 1 ? [0] : null;
  let found = null;
  const walk = (from, k, out) => {
    if (found) return;
    if (k === values.length) { if (from === columns.length) found = out; return; }
    for (let to = from; to < columns.length; to++) {
      if (near(mid(values[k]), (columns[from] + columns[to]) / 2)) walk(to + 1, k + 1, [...out, ...Array(to - from + 1).fill(k)]);
    }
  };
  walk(0, 0, []);
  // One dot under the middle one of three trims is not a dot for all three.
  if (found && values.length === 1 && columns.length % 2 && markOf(values[0].s)) return null;
  if (found) return found;
  const each = columns.map((x) => values.findIndex((v) => near(mid(v), x)));
  return each.filter((v) => v >= 0).length === values.length ? each.map((v) => (v < 0 ? null : v)) : null;
}

// What stands in front of the names of the trims, but is not one.
const NOT_TRIM = /^(?:配置(?:项|名称|版型)?|版本|版型|车型(?:名称)?|隐藏.*|只看.*|.*(?:零售价|指导价|统一价|售价).*|配置项\s*\/.*|specifications?|versions?|trims?|models?|price)$/i;
const nameLike = (c) => !NOT_TRIM.test(c.s.trim()) && /[A-Za-z\u4e00-\u9fff]/.test(c.s) && !/^[●○]|\d{3}\s*\/\s*\d{2}/.test(c.s) && c.s.length <= 45 && markOf(c.s) == null && !/^\d+(?:\.\d+)?\s*[(（]/.test(c.s) && !/^\d[\d.,\s]*(?:mm|kg|km|kw|l|s|h|min|nm|v|inch|in)$/i.test(c.s);

// "Fuel type | petrol | diesel": a line of values, not of names.
const KIND = /(?:类型|级别|形式|型式|方式|种类|材质|结构|模式|标准)$/;

// A line of names with values under each of them, for at least two lines.
function headerIn(lines, at, taken) {
  const cells = lines[at].cells.filter((c) => !taken.has(c));
  if (cells.some((c) => KIND.test(c.s.trim()))) return null;
  let best = null;
  for (let from = 0; from < cells.length - 1; from++) {
    for (let to = cells.length - 1; to > from; to--) {
      const names = cells.slice(from, to + 1);
      if (best && names.length <= best.length) continue;
      if (!names.every(nameLike) || new Set(names.map((c) => c.s)).size < names.length) continue;
      const columns = names.map(mid);
      const gaps = columns.slice(1).map((x, i) => x - columns[i]);
      if (Math.max(...gaps) > 2.2 * Math.min(...gaps)) continue;
      const reach = Math.min(...gaps) / 2;
      let good = 0;
      for (const l of lines.slice(at + 1, at + 40)) {
        const under = l.cells.filter((c) => mid(c) > columns[0] - reach && mid(c) < columns.at(-1) + reach);
        if (under.length === names.length && under.every((c, i) => isValue(c.s) && Math.abs(mid(c) - columns[i]) < 0.3 * 2 * reach)) good++;
        if (good === 2) break;
      }
      if (good === 2) best = names;
    }
  }
  return best && { names: best.map((c) => c.s), columns: best.map(mid), y: lines[at].y, reach: Math.min(...best.slice(1).map((c, i) => mid(c) - mid(best[i]))) / 2, cells: best };
}

function tablesOf(page, carried) {
  const lines = linesOf(page.cells);
  const tables = [];
  const over = (a, b) => a.columns.length === b.columns.length && a.columns.every((x, i) => Math.abs(x - b.columns[i]) < 0.3 * a.reach * 2);
  const add = (line, h) => {
    // Names under the same columns are a new part of that table, or, with
    // other words, a line such as "Drive type: RWD, AWD".
    const inside = (t) => h.columns.every((x) => t.columns.some((y) => Math.abs(x - y) < 0.6 * t.reach));
    const above = [...carried.filter((t) => !tables.some((o) => over(o, t))), ...tables].filter(inside).at(-1);
    if (above && above.names.join('|') !== h.names.join('|')) return;
    tables.push({ ...h, title: line.cells.filter((c) => c.x < h.cells[0].x && !h.cells.includes(c)).at(-1), rows: [] });
  };
  // Tables side by side can have their names on one line.
  lines.forEach((line, at) => {
    const taken = new Set();
    for (let h = headerIn(lines, at, taken); h; h = headerIn(lines, at, taken)) {
      add(line, h);
      for (const c of h.cells) taken.add(c);
    }
  });
  // A table that goes on from the page before.
  for (const c of carried) if (!tables.some((t) => over(t, c))) tables.push({ ...c, title: null, y: Infinity, rows: [], cells: [] });
  const used = new Set(tables.flatMap((t) => t.cells));
  for (const t of tables) {
    // Until the next line of names under or across these columns.
    const next = tables.filter((o) => o !== t && o.y < t.y && o.columns[0] < t.columns.at(-1) + t.reach && o.columns.at(-1) > t.columns[0] - t.reach).map((o) => o.y);
    t.end = next.length ? Math.max(...next) : -Infinity;
  }
  for (const t of tables) {
    const labels = [];
    const values = [];
    for (const l of lines) {
      if (l.y >= t.y || l.y <= t.end) continue;
      // Another table on the left, at this height, has its own labels.
      const left = Math.max(-Infinity, ...tables.filter((o) => o.columns.at(-1) < t.columns[0] - 0.1 && l.y <= o.y && l.y > o.end).map((o) => o.columns.at(-1) + o.reach));
      const mine = l.cells.filter((c) => !used.has(c) && c.x > left);
      const before = mine.filter((c) => mid(c) <= t.columns[0] - t.reach);
      if (before.length) labels.push({ y: l.y, h: l.h, before, values: [] });
      values.push(...mine.filter((c) => mid(c) > t.columns[0] - t.reach && mid(c) < t.columns.at(-1) + t.reach).map((c) => ({ c, y: l.y })));
    }
    // Each value goes to the nearest label. In the middle of two lines of
    // words, those are one label.
    for (const { c, y } of values) {
      const [one, two] = labels.filter((l) => Math.abs(l.y - y) < 1.1 * l.h).sort((a, b) => Math.abs(a.y - y) - Math.abs(b.y - y));
      if (!one) continue;
      const between = two && Math.abs(Math.abs(two.y - y) - Math.abs(one.y - y)) < 0.25 * one.h && Math.abs(one.y - y) > 0.45 * one.h;
      if (between) { const [up, down] = one.y > two.y ? [one, two] : [two, one]; (up.joined ??= { with: down, values: [] }).values.push(c); } else one.values.push(c);
    }
    for (const l of labels) {
      if (l.joined && !l.values.length && !l.joined.with.values.length) {
        l.before = [{ ...l.before[0], s: `${l.before[0].s} ${l.joined.with.before[0].s}` }, ...l.before.slice(1)];
        l.values = l.joined.values;
        l.joined.with.gone = true;
      }
    }
    for (const { before, values: found, gone } of labels) {
      if (gone) continue;
      found.sort((a, b) => a.x - b.x);
      let at = share(t.columns, found);
      // The size of a car, written once in the last column.
      if (found.length === 1 && markOf(found[0].s) == null && /^(?:length|width|height|wheel ?base)\b/i.test(before[0].s)) at = t.columns.map(() => 0);
      t.rows.push({ group: t.title?.s ?? '', label: before[0].s, more: before.slice(1).map((c) => c.s), values: t.names.map((_, k) => (at?.[k] == null ? null : found[at[k]].s)), clear: Boolean(at) || !found.length });
      for (const c of [...before, ...found]) if (found.length) used.add(c);
    }
  }
  // "Length  4455": one value for the whole car, outside those tables.
  const single = [];
  for (const l of lines) {
    l.cells.forEach((c, i) => {
      const next = l.cells[i + 1];
      // With more values after it, the first one is only for the first trim.
      if (used.has(c) || isValue(c.s) && !/^\d+(?:\.\d+)?\s*(?:"|”|in|-)|^0/.test(c.s)) return;
      const inside = /^(.*[A-Za-z\u4e00-\u9fff)）])\s*[:：]\s*(\S.*)$/.exec(c.s);
      if (inside) single.push({ group: '', label: inside[1], more: [], values: [inside[2]], clear: true });
      else if (next && !used.has(next) && next.x - c.x - c.w < 60 * c.h && next.s.length < 80 && !(l.cells[i + 2] && isValue(next.s) && isValue(l.cells[i + 2].s))) single.push({ group: '', label: c.s, more: [], values: [next.s], clear: true });
    });
  }
  return { tables, single };
}

// ---- from rows to the dashboard's columns ----

const num = (s) => {
  const m = /\d+(?:\.\d+)?/.exec(String(s).replace(/(\d)[ ,\u00a0\u202f](?=\d{3}(?!\d))/g, '$1'));
  return m ? Number(m[0]) : null;
};
const within = (low, high) => (v) => {
  const n = num(v);
  return n != null && n >= low && n <= high ? n : null;
};
const inches = (s) => Number(/(\d{1,2}(?:\.\d+)?)\s*(?:-|–)?\s*(?:"|”|″|''|inch|in\b)/i.exec(s)?.[1]) || null;
const CYCLE = /\b(CLTC|WLTP|WLTC|NEDC|EPA)\b/i;
const cycleOf = (r) => [r.value, r.label, r.group].map((t) => CYCLE.exec(t)?.[1].toUpperCase()).find(Boolean);
// British brochures give miles.
const MILES = 1.609344;
const inKm = (v, r) => (v != null && /\bmph\b|\bmiles?\b/i.test(`${r.label} ${r.value}`) && !/\bkm/i.test(`${r.label} ${r.value}`) ? { v: Math.round(v * MILES), said: `converted from ${v} ${/mph/i.test(`${r.label} ${r.value}`) ? 'mph' : 'miles'}` } : { v });
const chemistry = (v) => (/\bLFP\b|lithium[- ]iron|LiFePO/i.test(v) ? 'LFP' : /\bNMC\b|\bNCM\b|ternary/i.test(v) ? 'NMC (ternary)' : null);
const fuel = (v) => (/\b(?:REEV|EREV|range[- ]extend)/i.test(v) ? 'REEV' : /\b(?:PHEV|plug-?in)|DM-i/i.test(v) ? 'PHEV' : /\b(?:BEV|EV|(?:pure|battery|all)[- ]electric)\b/i.test(v) ? 'EV' : null);
const drive = (v) => (/\b(?:AWD|4WD|all[- ]wheel)/i.test(v) ? 'all-wheel drive' : /\b(?:FWD|front[- ]wheel)/i.test(v) ? 'front-wheel drive' : /\b(?:RWD|rear[- ]wheel)/i.test(v) ? 'rear-wheel drive' : null);
const size = (v) => {
  const n = v.replace(/(\d)[ ,](?=\d{3}(?!\d))/g, '$1').match(/\d{4}/g)?.map(Number);
  return n?.length === 3 && n[0] > n[1] && n[0] > 2500 && n[1] > 1300 && n[2] > 1200 ? n.map((x) => x.toLocaleString('en-US')).join(' × ') : null;
};
const tire = (v) => {
  const full = v.match(/\d{3}\s*\/\s*\d{2}\s*Z?R\s*\d{2}/g);
  if (full) return [...new Set(full.map((t) => t.replace(/\s+/g, '').replace(/Z?R/, ' R')))].join(' / ');
  const rim = /\bR\s?(1[4-9]|2[0-4])\b/.exec(v)?.[1] ?? /\b(1[4-9]|2[0-4])\s*(?:"|”|-?\s*inch)/i.exec(v)?.[1];
  return rim ? `${rim} in wheels` : null;
};

// [column, words of the label, what the value must be, words that make it another thing].
// The first line that fits a row wins. For a column with two lines, such as the
// power, the upper line wins, or else the first row in the brochure.
const NUMBER_ROWS = [
  ['battery', /batter(?:y|ies).*(?:capacity|energy|kwh)|(?:usable|nominal|rated) (?:capacity|energy)/i, within(5, 200), /\bAh\b|voltage|warranty|density/i],
  ['chem', /battery (?:type|chemistry|cell)|cell chemistry|type of battery/i, chemistry],
  ['powertype', /^(?:energy|power(?:train)?|vehicle|fuel) type$|^powertrain$/i, fuel],
  ['drive', /\b(?:drive|driv(?:e|ing) ?train|traction) ?(?:type|system|mode)?$|^wheel drive/i, drive, /mode/i],
  ['accel', /0\s*(?:-|–|—|to|~)\s*100(?!\s*%)/i, within(1.5, 25), /charg|consum|kwh/i],
  ['topspeed', /(?:top|max(?:imum|\.)?) speed/i, within(90, 400), /rpm|motor|charg/i],
  ['power', /(?:system|combined|total).*(?:max(?:imum|\.)?|peak)?.*\b(?:power|output)\b/i, within(18, 1500), /charg|torque|consum|\bAC\b|\bDC\b|engine max|regen/i],
  ['power', /(?:max(?:imum|\.)?|peak|motor|rated).*\b(?:power|output)\b/i, within(18, 1500), /charg|torque|consum|\bAC\b|\bDC\b|engine|regen|rated|v2l|vtol|discharg|front|rear/i],
  ['dcfast', /(?=.*(?:charg|\bDC\b))(?=.*(?:time|\d+\s*%?\s*(?:-|–|to|~)\s*\d+\s*%|min))/i, null, /\bAC\b|wall|0\s*(?:-|–)\s*100\s*%/i],
  ['dcpeak', /(?=.*\bDC\b)(?=.*(?:charg|power))/i, within(20, 1600), /time|port|output|min\b/i],
  ['energy', /consumption/i, within(6, 45), /fuel|l\/100|petrol|city|urban|highway|extra|low|high/i],
  ['range', /\brange\b/i, within(15, 1300), /combined driving|total|fuel|consum|city|urban|rover|highway/i],
  ['curb', /(?:curb|kerb|unladen|empty) (?:vehicle )?(?:weight|mass)/i, within(600, 4500)],
  ['size', /dimensions?|length.*width.*height|l\s*[x×*]\s*w\s*[x×*]\s*h/i, size],
  ['length', /^(?:overall |vehicle |total )?length\b/i, within(2500, 6000)],
  ['width', /^(?:overall |vehicle |total )?width\b/i, within(1300, 2300), /mirror(?!s? (?:folded|excl))|(?<!without |excl\w* )(?:with|incl\w*)/i],
  ['height', /^(?:overall |vehicle |total )?height\b/i, within(1200, 2300)],
  ['wheelbase', /wheel ?base/i, within(1800, 4000)],
  ['ground', /ground clearance/i, null],
  ['tires', /\bt[iy]res?\b|\bwheels?\b(?!base)/i, tire, /pressure|steering|repair|spare|kit|drive|arch|warming|heated/i],
  ['frunk', /frunk|front (?:trunk|boot|storage|luggage)/i, within(10, 400), /light|open|electric/i],
  ['trunk', /trunk|boot|luggage|cargo/i, null, /light|open|cover|tray|lid|shelf|release|net/i],
  ['driverscreen', /instrument|cluster|dashboard|driver'?s? (?:display|screen)/i, null, /material|type$/i],
  ['centerscreen', /touch ?screen|(?:cent(?:er|re|ral)|multimedia|infotainment).*(?:screen|display)/i, null, /rear|roof/i],
];

// Equipment, with a dot for each trim. [column, words, words of another thing].
const YES_ROWS = [
  ['hud', /\bW?-?(?:AR-?)?HUD\b|heads?-?up/i], ['tpms', /tpms|t[iy]re[- ]pressure/i], ['sentry', /sentry/i],
  ['fatigue', /fatigue|drows|driver (?:attention|state|monitoring)|\bDMS\b/i],
  ['aeb', /\bAEB\b|(?:automatic|autonomous) emergency brak/i], ['fcw', /\bFCW\b|(?:forward|front) collision (?:warning|alert)/i], ['rcw', /\bRCW\b|rear collision (?:warning|alert)/i],
  ['lidar', /\blidar\b/i], ['fridge', /refrigerator|fridge|cool(?:er|ing) box/i], ['massage', /massage/i], ['valet', /valet/i],
  ['parking', /(?:auto\w*|intelligent|remote|smart|self)[- ]?park|park\w* assist/i, /brake|radar|sensor|camera|lock|hold/i],
  ['wireless', /wireless.*charg/i],
];
const SEAT = /\bseats?\b/i;

// The values of one trim. rows = [{ group, label, value, page }].
export function englishCells(rows) {
  const cells = {};
  const put = (key, v, r, more) => { if (v != null) cells[key] ??= { v, q: `${r.label}: ${r.value === TICK ? 'yes' : r.value === CIRCLE ? 'optional' : r.value === DASH ? 'no' : r.value}`, page: r.page, ...more }; };
  const others = [];
  const seats = { heated: new Set(), ventilated: new Set(), q: [], no: null };
  for (const r of rows) {
    if (/\ufffd/.test(r.value)) continue;
    const mark = markOf(r.value);
    const said = (words) => (mark === TICK ? words : mark === CIRCLE ? `Optional${words === 'Yes' ? '' : `, ${words}`}` : mark === DASH ? 'No' : null);
    if (SEAT.test(r.label) && /heat|ventilat/i.test(r.label)) {
      const where = /rear|2nd|second/i.test(r.label) ? 'rear' : /passenger/i.test(r.label) && !/driver/i.test(r.label) ? 'passenger' : /driver/i.test(r.label) && !/passenger/i.test(r.label) ? 'driver' : 'front';
      if (mark === TICK) { if (/heat/i.test(r.label)) seats.heated.add(where); if (/ventilat/i.test(r.label)) seats.ventilated.add(where); seats.q.push(r); } else if (mark === DASH) seats.no ??= r;
      continue;
    }
    const kit = YES_ROWS.find(([, find, not]) => find.test(r.label) && !not?.test(r.label));
    if (kit) {
      const [key] = kit;
      const watt = key === 'wireless' && Number(/(\d+)\s*W\b/i.exec(`${r.label} ${r.value}`)?.[1]);
      if (key === 'wireless' && watt && (mark === TICK || mark == null)) put(key, watt, r);
      else if (key === 'fatigue') put(key, mark === TICK && !/fatigue|drows/i.test(r.label) ? 'Yes (driver monitoring)' : said('Yes'), r);
      else put(key, said('Yes') ?? (/^yes\b/i.test(r.value) ? r.value : null), r);
      // A later "no" about a second system does not undo a "yes", but a "yes" does replace a "no".
      if (cells[key]?.v === 'No' && mark === TICK) { delete cells[key]; put(key, 'Yes', r); }
      continue;
    }
    // "15.6-inch touchscreen" with a dot: the number is in the label.
    const text = mark === TICK ? r.label : r.value;
    if (mark === DASH || mark === CIRCLE) continue;
    for (const [rank, [key, find, read, not]] of NUMBER_ROWS.entries()) {
      if (!find.test(r.label) || not?.test(r.label) || (key === 'tires' && mark === TICK && !/\d/.test(r.label))) continue;
      if (key === 'range') {
        const cycle = cycleOf(r);
        const { v, said: how } = inKm(read(text), r);
        if (v == null) break;
        // A hybrid has a second, longer range with its engine.
        const electric = /electric|\bEV\b|\bAER\b/i.test(r.label);
        const known = others.findIndex((o) => o.range);
        if (cycle === 'CLTC') { if (electric && cells.range && !cells.range.electric) delete cells.range; put('range', v, r, { electric, ...(how && { said: how }) }); } else if (known < 0 || (electric && !others[known].electric)) {
          if (known >= 0) others.splice(known, 1);
          others.push({ range: true, electric, v: `${cycle ? `${cycle} ` : ''}range ${v} km${cycle ? '' : ' (test cycle not named)'}`, r });
        }
      } else if (key === 'drive') { const v = read(text); if (v && !others.some((o) => /drive/.test(o.v))) others.push({ v, r }); } else if (key === 'energy') { if (!/mi(?:les?)?\s*\/\s*kWh|km\s*\/\s*kWh/i.test(`${r.label} ${r.value}`)) put(key, read(text), r, cycleOf(r) && { said: cycleOf(r) }); } else if (key === 'topspeed') { const { v, said: how } = inKm(num(text), r); put(key, read(String(v)), r, how && { said: how }); }
      else if (key === 'dcfast') {
        const share = /(\d+)\s*%?\s*(?:-|–|~|to)\s*(\d+)\s*%/.exec(`${r.label} ${r.value}`);
        const min = /(\d+)\s*(?:min|’|')/i.exec(r.value)?.[1] ?? (/min/i.test(r.label) ? num(r.value) : null);
        if (share && min) put(key, `${share[1]}–${share[2]}% in ${min} min`, r);
      } else if (key === 'ground') {
        const v = Number(/(?:unladen|empty|no load)\D*(\d{2,3})/i.exec(r.value)?.[1]) || within(80, 400)(r.value);
        put(key, v, r, /laden|load|empty/i.test(r.value + r.label) ? { said: /unladen|empty|no load/i.test(r.value) || /unladen|empty/i.test(r.label) ? 'unladen' : 'laden' } : null);
      } else if (key === 'trunk') {
        const two = /(\d[\d,]*)\s*(?:L|litres?)?\s*(?:\/|-|–|~|to)\s*(\d[\d,]*)/i.exec(text)?.slice(1).map(num);
        if (two?.[1] > two?.[0]) { if (two[0] >= 50) put('trunk', two[0], r); if (two[1] <= 3500) put('trunkfold', two[1], r); } else put(/fold|down|max/i.test(r.label) ? 'trunkfold' : 'trunk', within(50, 3500)(text), r);
      } else if (key === 'driverscreen' || key === 'centerscreen') put(key, inches(text) ?? inches(r.label) ?? (/inch|\bsize\b/i.test(r.label) ? within(4, 50)(r.value) : null), r);
      else {
        const v = read(text);
        if (v != null && cells[key]?.rank > rank) delete cells[key];
        put(key, v, r, { rank });
      }
      break;
    }
  }
  if (!cells.size && cells.length && cells.width && cells.height) put('size', [cells.length, cells.width, cells.height].map((c) => c.v.toLocaleString('en-US')).join(' × '), { label: 'Length, width, height', value: [cells.length, cells.width, cells.height].map((c) => c.v).join(', '), page: cells.length.page });
  for (const key of ['length', 'width', 'height']) delete cells[key];
  for (const c of Object.values(cells)) { delete c.rank; delete c.electric; }
  if (seats.q.length) {
    const places = (set) => (set.has('front') || (set.has('driver') && set.has('passenger')) ? ['front', ...(set.has('rear') ? ['rear'] : [])] : [...set]).join(', ');
    const [hot, air] = [places(seats.heated), places(seats.ventilated)];
    const v = hot === air ? `Heated and ventilated (${hot})` : [hot && `Heated (${hot})`, air && `${hot ? 'ventilated' : 'Ventilated'} (${air})`].filter(Boolean).join('; ');
    cells.seats = { v, q: seats.q.slice(0, 3).map((r) => r.label).join('; '), page: seats.q[0].page };
  } else if (seats.no) put('seats', 'No', seats.no);
  if (others.length) cells.other = { v: others.map((o) => o.v).join(', '), q: others.map((o) => `${o.r.label}: ${o.r.value}`).join('; '), page: others[0].r.page };
  return cells;
}

// pages: [{ n, cells }]. Gives the trims with their values, and how many
// numbers could not be read. chinese = { officialCells, powertrain, trimInLatin }.
// strict: with several trims, only what stands in their own columns. That is
// for web pages, which nobody checks before the values are shown.
export function pdfSpecs(pages, chinese, strict = false) {
  const tables = [];
  const single = [];
  let carried = [];
  let unread = 0;
  for (const page of pages) {
    const found = tablesOf(page, carried);
    for (const t of found.tables) tables.push({ ...t, page: page.n });
    single.push(...found.single.map((r) => ({ ...r, page: page.n })));
    carried = found.tables.filter((t) => t.rows.length > 3);
    unread += page.cells.filter((c) => /\ufffd/.test(c.s)).length;
  }
  const words = pages.flatMap((p) => p.cells.map((c) => c.s)).join(' ');
  const isChinese = (words.match(/[\u4e00-\u9fff]/g)?.length ?? 0) > words.length * 0.1;
  const read = (rows) => {
    if (!isChinese) return englishCells(rows);
    const lines = rows.map((r) => [r.group, r.label, markOf(r.value) === DASH ? '-' : markOf(r.value) ?? r.value]);
    const cells = chinese.officialCells(lines);
    const fuelOf = chinese.powertrain(lines);
    if (fuelOf) cells.powertype = fuelOf;
    const flat = (s) => s.replace(/\s+/g, '');
    return Object.fromEntries(Object.entries(cells).filter(([, c]) => !/\ufffd/.test(c.v)).map(([k, c]) => [k, { ...c, page: rows.find((r) => flat(c.q).startsWith(flat(r.label)))?.page ?? rows[0].page }]));
  };
  // A row such as "Tyre size | R16 | ● | ●": the value stands before the dots.
  const forTrim = (r, i) => {
    const under = r.values[i];
    const known = (t) => NUMBER_ROWS.some(([, find]) => find.test(t)) || YES_ROWS.some(([, find]) => find.test(t));
    if (!r.more.length || !under) return under || !r.more.length || r.values.length > 1 || !r.clear ? [{ ...r, value: under }] : [{ ...r, value: r.more[0] }];
    const inner = r.more.at(-1);
    if (markOf(under)) return known(r.label) && !known(inner) && markOf(under) === TICK && !YES_ROWS.some(([, find]) => find.test(r.label)) ? [{ ...r, value: inner }] : [{ ...r, group: r.label, label: isValue(inner) ? `${r.label} ${inner}` : inner, value: under }];
    return [{ ...r, group: `${r.group} ${r.label}`, label: isValue(inner) ? r.label : inner, value: under }];
  };
  // Outside a table, a Chinese line needs a number or a dot, not just more words.
  const alone = single.map((r) => ({ ...r, value: r.values[0] })).filter((r) => !isChinese || isValue(r.value));
  const sets = new Map();
  for (const t of tables) (sets.get(t.names.join('|')) ?? sets.set(t.names.join('|'), []).get(t.names.join('|'))).push(t);
  let best = { trims: [], size: 0 };
  for (const list of sets.values()) {
    const rows = list.flatMap((t) => t.rows.map((r) => ({ ...r, page: t.page })));
    const trims = list[0].names.map((name, i) => ({ name: isChinese ? chinese.trimInLatin(name) : name, cells: read([...rows.flatMap((r) => forTrim(r, i)).filter((r) => r.value), ...(strict ? [] : alone)]) }));
    const count = trims.reduce((n, t) => n + Object.keys(t.cells).length, 0);
    if (count > best.size) best = { trims, size: count };
  }
  if (!best.size) {
    const cells = read(alone);
    if (Object.keys(cells).length) best = { trims: [{ name: '', cells }], size: Object.keys(cells).length };
  }
  return { trims: best.trims, found: best.size, unread, chinese: isChinese, text: words.replace(/\s/g, '').length };
}

// The car that the brochure is about, as far as its words and its file name
// say it. Only fills the form: the person can change it.
export function carIn(pages, file, rows) {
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
