// The specification tables of the carmakers' own sites, each in the site's own
// form, all read into { trims: [{ name, msrp, promo }], rows: [[group, label,
// [value for each trim]]] }. In a value ● is standard, ○ optional, - missing.

export const plain = (html) => html.replace(/<br\s*\/?>/gi, '\n').replace(/<sup[^>]*>[^]*?<\/sup>/gi, '').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/[\u200b-\u200d\u2060\ufeff]/g, '').trim();

// Each site has its own signs for standard, optional and not available.
export const sign = (v) => String(v ?? '').replace(/\u00a0/g, ' ').trim()
  .replace(/^(?:true|S)$/, '●').replace(/^(?:false|[-—−━―─–/]+|无|[×✕xX])$/, '-').replace(/^(?:[⚪oO○〇]|o\d)(?=$|[（(\n ])/, '○').replace(/^标配$/, '●').replace(/^选配$/, '○');

// An empty cell continues the cell before it.
export const fill = (list, n) => {
  const out = [];
  for (let i = 0; i < n; i++) out.push(list[i] == null || list[i] === '' ? out[i - 1] ?? '' : list[i]);
  return out.map(sign);
};
export const yuan = (text) => {
  const m = /(\d[\d,]*(?:\.\d+)?)\s*(万)?/.exec(String(text ?? ''));
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ''));
  return Math.round(m[2] || n < 1000 ? n * 10000 : n);
};

const one = (text) => plain(String(text ?? '')).replace(/\s+/g, ' ').trim();
const NAME = /^(?:配置名称|配置命名|销售配置名称|产品配置|配置版型|配置|版本|版型|车型|车型名称|只看差异配置|上汽旗舰.*|)$/;
const LIST = /指导价|零售价|统一价|官方售价|上市价/;
const OFFER = /限时|权益价|红包价|一口价|优惠价|补贴价/;

// Tables whose first lines are the names and the prices of the trims.
function headed(lines) {
  const name = lines.findIndex(([, label]) => NAME.test(one(label)));
  const names = lines[name][2].map(one);
  const of = (find, not) => lines.find(([, label]) => find.test(label) && !(not && not.test(label)));
  const [list, offer] = [of(LIST, OFFER), of(OFFER)];
  const rows = lines.filter((l, i) => i !== name && l !== list && l !== offer);
  return { trims: names.map((n, i) => ({ name: n, msrp: yuan(list?.[2][i]), promo: yuan(offer?.[2][i]), ...(offer && { offer: one(offer[1]).replace(/[（(]元[）)].*|\*?\d$/, '') }) })), rows };
}

// Xpeng: a line is a label and a cell for each trim, or one cell for all.
export function readXpeng(html) {
  const lines = [];
  let group = '';
  for (const part of html.split(/(?=<div class="section-title"|<div class="pc-row )/).slice(1)) {
    if (part.startsWith('<div class="section-title')) { group = one(part.slice(0, part.indexOf('</div>'))); continue; }
    // The site draws standard as a filled circle and optional as an empty one.
    const [head, ...cells] = part.replace(/<span class="filled-circle">/g, '●$&').replace(/<span class="empty-circle">/g, '○$&').split(/<div class="data-col[^"]*">/);
    const values = cells.map((c) => plain(c.slice(0, c.indexOf('</div>') < 0 ? undefined : c.indexOf('</div>'))));
    // A number in a circle is the option pack that has it.
    if (values.length) lines.push([group, one(head), values.map((v) => v.replace(/^[①-⑳]+$/, '○'))]);
  }
  const n = lines.find(([, label]) => label === '版本')[2].length;
  const seen = new Set();
  return headed(lines.filter(([g, label]) => !seen.has(`${g}|${label}`) && seen.add(`${g}|${label}`)).map(([g, label, v]) => [g, label, v.length === 1 ? Array(n).fill(sign(v[0])) : v.map(sign)]));
}

// A page can go on with the table of another car, from its first group again. The
// same cars have different values somewhere, another car has one for all.
function tables(lines, n) {
  const starts = lines.flatMap(([g], i) => (g === lines[0][0] && g !== lines[i - 1]?.[0] ? [i] : []));
  const parts = starts.map((from, i) => lines.slice(from, starts[i + 1]));
  return parts.filter((part, i) => i === 0 || part.some(([, , v]) => v.length === n && new Set(v).size > 1)).flat();
}

// Aito and the other brands that Huawei sells (hima.auto).
export function readHima(html) {
  const lines = [];
  let group = '';
  for (const part of html.split(/(?=<div class="line(?: [^"]*)?")/).slice(1)) {
    const at = part.search(/<div class="list(?: [^"]*)?"/);
    const label = one((at < 0 ? part : part.slice(0, at)).replace(/^<div[^>]*>/, '').replace(/<(?:button|svg)[^]*?<\/(?:button|svg)>/g, ''));
    if (at < 0) { if (label && label.length < 30) group = label; continue; }
    const body = part.slice(at).replace(/<(?:button|svg)[^]*?<\/(?:button|svg)>/g, '');
    let cells = body.split(/<div class="mc-col-1(?: [^"]*)?"[^>]*>/).slice(1);
    // The M5 has bare cells, with an empty one first.
    if (!cells.length && body.includes('class="list-')) {
      cells = [...body.matchAll(/<div class="(?:list )?list-(first|two|three)[^"]*">([^]*?)(?=<div class="(?:list )?list-|$)/g)].flatMap((m) => Array({ first: 1, two: 2, three: 3 }[m[1]]).fill(m[2]));
    }
    if (!cells.length) cells = body.replace(/^<div[^>]*>/, '').split(/<div[^>]*>/).slice(1).filter((c, i) => i || plain(c));
    lines.push([group, label, cells.map((c) => sign(plain(c)))]);
  }
  const prices = lines.findIndex(([, label]) => LIST.test(label));
  const n = lines[prices][2].length;
  const seat = [...html.slice(0, html.indexOf('零<span') + 1 || undefined).matchAll(/mc-col-1 (four|five|six)-seat-car"><span>/g)].slice(0, n).map((m) => m[1]);
  const names = lines.slice(0, prices).findLast(([, , v]) => v.length === n);
  // The same names for the cars with five and with six seats.
  const several = new Set(names[2]).size < n;
  return {
    trims: names[2].map((name, i) => ({ name: one(name.replace('-->', '')) + (several ? ` ${{ four: 4, five: 5, six: 6 }[seat[i]]}座` : ''), msrp: yuan(lines[prices][2][i]), promo: null })),
    rows: tables(lines.slice(prices + 1), n).filter(([, , v]) => v.length === n || (v.length && new Set(v).size === 1)).map(([g, l, v]) => [g, l, v.length === n ? v : Array(n).fill(v[0])]),
  };
}

// Great Wall's brands: [{ title, p1, p2 }], and "~" before the name of a group.
export function readGreatWall(list) {
  const keys = Object.keys(list[0]).filter((k) => /^p\d+$/.test(k) && one(list[0][k]));
  const lines = [];
  let group = '';
  for (const row of list) {
    if (row.title?.startsWith('~')) group = one(row.title.slice(1));
    else if (row.title) lines.push([group, one(row.title), keys.map((k) => sign(plain(String(row[k] ?? ''))))]);
  }
  return headed(lines);
}

// { cars: the names and prices in the page, data: the table that it asks for }
export function readArcfox({ cars, data }) {
  return {
    trims: cars.map((c) => ({ name: one(c.name), msrp: yuan(c.price), promo: yuan(c.offer) === yuan(c.price) ? null : yuan(c.offer), offer: '限时补贴价' })),
    rows: data.flatMap((g) => g.specifications.flatMap((s) => s.information.map((r) => {
      const cell = new Map(r.parameters.map((p) => [p.car_version_id, sign(plain(String(p.car ?? '')))]));
      return [one(g.specifications_name), one(r.parameters_name), cars.map((c) => cell.get(c.id) ?? '')];
    }))),
  };
}

export function readLynk({ data }) {
  return {
    trims: data.series.map((s) => ({ name: [one(s.name), /^[A-Z][a-z]|Max|Ultra/.test(s.displacement?.name ?? '') && one(s.displacement.name)].filter(Boolean).join(' '), msrp: yuan(s.price), promo: null })),
    rows: data.groups.flatMap((g) => g.rows.map((r) => {
      const cell = new Map(r.cells.flatMap((c) => c.series.map((s) => [s.itemId, sign(plain(String(c.value ?? '')))])));
      return [one(g.name), one(r.name), data.series.map((s) => cell.get(s.itemId) ?? '')];
    })),
  };
}

export function readJetour({ data }) {
  const labels = new Map();
  data.forEach((trim, i) => {
    for (const g of trim.config) for (const r of g.children ?? []) {
      const id = `${one(g.name).replace('■', '')}|${one(r.name)}`;
      if (!labels.has(id)) labels.set(id, Array(data.length).fill(''));
      labels.get(id)[i] = sign(plain(String(r.value ?? '')));
    }
  });
  return { trims: data.map((t) => ({ name: one(t.modelName), msrp: yuan(t.carPrice), promo: null })), rows: [...labels].map(([id, v]) => [...id.split('|'), v]) };
}

export function readMg(json) {
  const name = (t) => one(t.val).replace(/\s*(?:官方指导价|限时价).*$/, '');
  return {
    trims: json.tr.map((t) => ({ name: name(t), msrp: yuan(t.price), promo: null })),
    rows: json.th.flatMap((g) => g.val.flatMap((part) => part.val.map((r) => [one(g.name), one(r.name), r.val.map((v) => sign(plain(String(v.val ?? ''))))]))),
  };
}

// IM Motors keeps its table as a rich-text document with merged cells.
export function readIm(json) {
  const MARK = { selected: '●', unselect: '○', notSelect: '-' };
  const text = (n) => n.type === 'vehicleOption' ? MARK[n.attrs.option] : n.text ?? (n.type === 'hardBreak' ? '\n' : (n.content ?? []).map(text).join(n.type === 'tableCell' ? '\n' : ''));
  const lines = [];
  for (const table of JSON.parse(json.data.blocks.value).content.filter((n) => n.type === 'table')) {
    const down = [];
    let [group, n] = ['', 0];
    for (const row of table.content) {
      if (!row.content) continue;
      const cells = [];
      const next = [...row.content];
      while (next.length || down[cells.length]?.left) {
        const above = down[cells.length];
        if (above?.left) { above.left--; cells.push(above.v); continue; }
        const c = next.shift();
        const v = text(c).trim();
        for (let i = 0; i < (c.attrs?.colspan ?? 1); i++) { down[cells.length] = { v, left: (c.attrs?.rowspan ?? 1) - 1 }; cells.push(v); }
      }
      n ||= cells.length;
      if (cells.length !== n || new Set(cells).size === 1) { group = one(cells[0]); continue; }
      lines.push([group, one(cells[0]), cells.slice(1).map((v) => sign(plain(v)))]);
    }
  }
  return headed(lines);
}

// SAIC-GM-Wuling has every car in one page: a list in which numbers point to
// other places of the same list.
export function readWuling(html, wanted) {
  const all = JSON.parse(/<script[^>]*id="__NUXT_DATA__"[^>]*>([^]*?)<\/script>/.exec(html)[1]);
  const at = (i) => (Number.isInteger(i) && i >= 0 ? all[i] : i);
  const cars = new Map();
  for (const item of all) {
    if (!item || typeof item !== 'object' || !('vehicleConfigDetails' in item)) continue;
    const details = at(item.vehicleConfigDetails);
    const text = details && at(details.configDetails);
    if (!text || !wanted(one(at(item.marketNaming)))) continue;
    const lines = JSON.parse(text).flatMap((g) => g.value.map((r) => [one(g.name), one(r.name), r.value.map((v) => sign(plain(String(v ?? ''))))]));
    // The first line has the names, whatever its label.
    lines[0][1] = '车型';
    cars.set(one(at(item.marketNaming)), headed(lines));
  }
  return cars;
}

// Exeed writes the cars and the names of the lines as two JavaScript lists.
const literal = (html, name) => {
  const at = html.search(new RegExp(`(?:var|let|const)\\s+${name}\\s*=\\s*[\\[{]`));
  if (at < 0) return null;
  const start = html.slice(at).search(/[[{]/) + at;
  let [depth, end, quoted] = [0, start, ''];
  for (; end < html.length; end++) {
    const c = html[end];
    if (quoted) { if (c === '\\') end++; else if (c === quoted) quoted = ''; } else if (c === '"' || c === "'") quoted = c;
    else if (c === '[' || c === '{') depth++;
    else if ((c === ']' || c === '}') && --depth === 0) break;
  }
  // Only quotes, bare names and trailing commas differ from JSON.
  const strings = [];
  const code = html.slice(start, end + 1).replace(/"(?:[^"\\]|\\[^])*"|'(?:[^'\\]|\\[^])*'/g, (s) => `\u0001${strings.push(s.slice(1, -1).replace(/\\'/g, "'").replace(/[\n\r\t]/g, ' ')) - 1}\u0001`)
    .replace(/\/\*[^]*?\*\/|\/\/[^\n]*/g, '').replace(/([{,]\s*)([\w$]+)\s*:/g, '$1"$2":').replace(/,(\s*[}\]])/g, '$1');
  return JSON.parse(code.replace(/\u0001(\d+)\u0001/g, (_, i) => `"${strings[i].replace(/(?<!\\)"/g, '\\"')}"`));
};
export function readExeed(html) {
  const cars = literal(html, 'carList');
  return {
    trims: cars.map((c) => ({ name: one(c.type), msrp: yuan(c.price), promo: null })),
    rows: literal(html, 'config').flatMap((g) => g.props.map((p) => [one(g.label), one(p.label), cars.map((c) => sign(plain(String(c[p.value] ?? ''))))])),
  };
}

// Chery: { "trim": { "group": [{ "label": "value" }] } } for each trim.
export function readChery(html) {
  const trims = literal(html, 'configJson').config.map((t) => Object.entries(t)[0]);
  const labels = new Map();
  trims.forEach(([, groups], i) => {
    for (const [group, list] of Object.entries(groups)) for (const row of list) for (const [label, value] of Object.entries(row)) {
      const id = `${one(group)}|${one(label)}`;
      if (!labels.has(id)) labels.set(id, Array(trims.length).fill(''));
      labels.get(id)[i] = sign(plain(String(value ?? '')));
    }
  });
  return headed([['', '版型', trims.map(([name]) => name)], ...[...labels].map(([id, v]) => [...id.split('|'), v]).filter(([, l]) => !NAME.test(l))]);
}

export function readFangChengBao(html) {
  const text = [...html.matchAll(/vue-data-form-json="([^"]*)"/g)].map((m) => plain(m[1])).find((t) => t.includes('"edition"'));
  const { edition } = JSON.parse(text);
  const labels = new Map();
  edition.forEach(({ list }, i) => {
    let group = '';
    for (const r of list) {
      if (r.type === 'title' && !r.value) { group = one(r.label); continue; }
      const id = `${group}|${one(r.label)}`;
      if (!labels.has(id)) labels.set(id, Array(edition.length).fill(''));
      labels.get(id)[i] = sign(plain(String(r.value ?? '')));
    }
  });
  return headed([['', '版型', edition.map((e) => e.title)], ...[...labels].map(([id, v]) => [...id.split('|'), v]).filter(([, l]) => !NAME.test(l))]);
}

export function readVoyah({ data }) {
  // Pictures of the signs: bp standard, bzp not available, xz optional.
  // One price with two values, "230 (2WD) 405 (4WD)", does not say which one it is.
  const signs = (v) => (/两驱[^]*四驱/.test(v ?? '') && /\d/.test(v) ? '' : String(v ?? '')).replace(/special_bzp/g, '-').replace(/special_bp/g, '●').replace(/special_(?:jp)?xz/g, '○').replace(/special_\w+/g, '');
  const rows = data.parameter.flatMap((g) => [g, ...(g.secondConfig ?? [])].flatMap((part) => (part.dataList ?? []).map((r) => [one(g.typeName), one(r.configName), data.model.map((m) => sign(plain(signs(r[m.modelCode]))))])));
  return { trims: data.model.map((m) => ({ name: one(m.modelName), msrp: yuan(m.price), promo: null })), rows };
}

export const READERS = { xpeng: readXpeng, aito: readHima, hima: readHima, haval: readGreatWall, wey: readGreatWall, tank: readGreatWall, ora: readGreatWall, arcfox: readArcfox, lynk: readLynk, jetour: readJetour, mg: readMg, im: readIm, exeed: readExeed, fulwin: readChery, cheryqq: readChery, fcb: readFangChengBao, voyah: readVoyah };
