/* Reads a car's specs out of a launch article with fixed rules. Each value
   keeps the sentence it came from. A sentence that also talks about another
   car, an older version or a pre-sale is skipped, because its numbers may not
   be this car's: a missing value is better than a wrong one. */

const VERBS = 'launch(?:es|ed)|introduces|introduced|updates|refreshes|revamps|adds';

// Company names as shown in the table, and how the headlines write them.
const BRANDS = Object.entries({
  Denza: '(?:BYD(?:[’\']s)? )?Denza', 'Fang Cheng Bao': '(?:BYD(?:[’\']s)? )?(?:Fang ?Cheng ?Bao|FCB)', Yangwang: '(?:BYD(?:[’\']s)? )?Yangwang', BYD: 'BYD',
  Aito: 'Aito', Luxeed: 'Luxeed', Stelato: 'Stelato', Maextro: 'Maextro', Shangjie: 'Shangjie', Aistaland: 'Aistaland', 'Nio Firefly': '(?:Nio(?:[’\']s)? )?Firefly', 'Nio Onvo': '(?:Nio(?:[’\']s)? )?Onvo', Nio: 'Nio',
  Leapmotor: 'Leapmotor', Xpeng: 'Xpeng', 'Li Auto': 'Li Auto', Xiaomi: 'Xiaomi(?: EV)?', Zeekr: 'Zeekr', 'Lynk & Co': 'Lynk ?(?:&|and) ?Co', 'Geely Galaxy': '(?:Geely(?:[’\']s)? )?Galaxy', Smart: 'Smart(?= (?:#|new|launch|updated|has))', LEVC: 'LEVC', Geely: 'Geely(?: Auto)?',
  'GWM Wey': '(?:GWM(?:[’\']s)? )?Wey', 'GWM Ora': '(?:GWM(?:[’\']s)? )?Ora', 'GWM Haval': '(?:GWM(?:[’\']s)? )?Haval', 'GWM Tank': '(?:GWM(?:[’\']s)? )?Tank', GWM: 'GWM|Great Wall Motor',
  Deepal: '(?:Changan(?:[’\']s)? )?Deepal', Avatr: '(?:Changan(?:[’\']s)? )?Avatr', 'Changan Nevo': '(?:Changan(?:[’\']s)? )?Nevo', Changan: 'Changan', 'IM Motors': 'IM(?: Motors?)?', 'SAIC MG': '(?:SAIC )?MG', Roewe: 'Roewe', Wuling: '(?:SGMW )?Wuling', Baojun: 'Baojun',
  'GAC Aion': '(?:GAC )?Aion', Hyptec: '(?:GAC )?Hyptec', 'GAC Trumpchi': '(?:GAC )?Trumpchi', Voyah: '(?:Dongfeng(?:[’\']s)? )?Voyah', 'Dongfeng Nissan': '(?:Dongfeng )?Nissan', 'M-Hero': 'M-?Hero', 'Dongfeng eπ': 'eπ', Dongfeng: 'Dongfeng',
  iCar: '(?:Chery(?:[’\']s)? )?iCar', Exeed: '(?:Chery(?:[’\']s)? )?Exeed', Jetour: '(?:Chery(?:[’\']s)? )?Jetour', Exlantix: 'Exlantix', Freelander: 'Freelander(?= \\d)', Chery: 'Chery', Arcfox: '(?:BAIC(?:[’\']s)? )?Arcfox', BAIC: 'BAIC', Hongqi: '(?:FAW )?Hongqi', Bestune: '(?:FAW )?Bestune', 'Rox Motor': 'Rox(?: Motor)?', Jetta: 'Jetta',
  Toyota: '(?:GAC |FAW )?Toyota', Honda: 'Honda', Mazda: '(?:Changan )?Mazda', Buick: 'Buick', Cadillac: 'Cadillac', Ford: 'Ford', Hyundai: 'Hyundai', Kia: 'Kia', Mini: '(?:BMW )?Mini(?= )', BMW: 'BMW', 'Mercedes-Benz': 'Mercedes(?:-Benz)?', AUDI: 'AUDI|Audi', Volkswagen: 'Volkswagen|VW', Tesla: 'Tesla', Skoda: 'Skoda', Volvo: 'Volvo', Polestar: 'Polestar', Lotus: 'Lotus', JAC: 'JAC', Neta: 'Neta', Seres: 'Seres', '212': '212',
}).map(([name, pattern]) => ({ name, find: new RegExp(`(?<![\\w-])(?:${pattern})(?![\\w-])`) }));

// Words before the model that are not part of its name. Words in small letters are passed over anyway.
const FILLER = /^(?:EV|BEV|EREV|PHEV|HEV|MPV|SUV|EVs|SUVs|ICE|LiDAR|AI|Chinese|China|Dark|Couture|EU|20(?:2[4-9])|\S*-(?:equipped|tailored|unit|bit|themed|seat|seater|gen|generation|km|kWh)|1st|2nd|3rd|\d|\d+(?=kwh))$/i;
const STOP = /^(?:suvs?|sedans?|mpvs?|evs?|bevs?|erevs?|phevs?|hatchback|coupe|wagon|crossover|pickup|minivan|supercar|hybrid|electric|all-electric|pure|extended-range|flagship|luxury|series|lineup|versions?|variants?|in|with|at|from|for|to|as|on|starting|starts?|priced|and|after|featuring|has|that|by|below|under|equipped|boasts?|offering|offers|compact|large|mid-size|full-size|amid|just|seeking|taking|targeting|betting|adding|adds|via|via|built|above|aim(?:ing|s)?|expanding|deepening|first|launch(?:es|ed)?|is|gets?|brings?|\d-seat|flash|updated|despite|joining|intensifying|securing|–|—|-|\||\+)$/i;

const tidy = (s) => s.replace(/\s+/g, ' ').trim();

// The company and model in a headline such as "BYD launches second-gen Seagull from $9,810".
export function carInTitle(title) {
  const t = tidy(title).replace(/[‘“”]/g, '').replace(/ ?[(（].*?[)）]/g, '');
  const found = BRANDS.map((b, i) => ({ ...b, i, m: b.find.exec(t) })).filter((b) => b.m).sort((a, b) => a.m.index - b.m.index || b.m[0].length - a.m[0].length || a.i - b.i);
  if (!found.length) return null;
  const verb = new RegExp(`\\b(?:${VERBS})\\b`, 'i').exec(t);
  if (!verb) return null;
  const at = verb.index;
  // The maker named last before the verb is the most exact: "Huawei-backed Aito".
  let brand = found.filter((b) => b.m.index < at).at(-1) ?? found[0];
  const name = (text) => {
    let words = text.replace(/[,:;].*$/, (m) => (m[0] === ',' && /^,? ?$/.test(m) ? '' : '')).split(' ').filter(Boolean);
    // A maker repeated after the verb: "GWM launches Wey V8X".
    const rest = words.join(' ');
    const inner = BRANDS.map((b) => ({ ...b, m: b.find.exec(rest) })).filter((b) => b.m && b.m.index < 45 && words.length).sort((a, b) => a.m.index - b.m.index)[0];
    if (inner && !/^(?:with|to|in|at|by)\b/.test(rest) && !new RegExp('\\b(?:with|to|on|against|by|from|rival)\\b').test(rest.slice(0, inner.m.index))) {
      brand = inner;
      words = rest.slice(inner.m.index + inner.m[0].length).replace(/^[’']s?\b/, '').split(' ').filter(Boolean);
    }
    while (words.length && (FILLER.test(words[0]) || (/^[a-z][^\d#]*$/.test(words[0]) && !/^(?:in|with|at|for|from|as|on|after|by)$/.test(words[0])))) words.shift();
    const out = [];
    for (const w of words) {
      if (STOP.test(w) || out.length === 4 || /^\d+[.,]\d+|^\$|\dkm$|-km$/i.test(w)) break;
      if (!/^[A-Z0-9#]/.test(w) && !/\d/.test(w)) break;
      out.push(w);
    }
    return out.join(' ').replace(/[’']s$/, '').trim();
  };
  // "X launched in China" has the model before the verb, "maker launches X" after it.
  const start = brand.m.index + brand.m[0].length;
  const before = at > start ? name(t.slice(start, at).replace(/^[’']s?\b/, '').replace(/^\s*(?:brand|sub-brand)\b/, '')) : '';
  let model = before && /\blaunche[ds]|introduced/i.test(t) && !/^(?:brand|sub-brand)$/i.test(before) ? before : name(t.slice(at + verb[0].length));
  if (!model || (model.length < 2 && !/\d|[A-Z]/.test(model)) || /^(?:\d+ USD|Q\d|Standard|LiDAR|Edition)/.test(model)) return null;
  // Two cars in one article: their numbers can't be told apart.
  const after = t.slice(t.indexOf(model) + model.length);
  if (/^(?:,| and| &|\/)\s*(?:[A-Z][a-z]+ )?(?:ID\. )?[#A-Za-z]*\d/.test(after)) return null;
  if (brand.name === 'BYD') model = model.replace(/^Atto 2\b/i, 'Yuan Up'); // Its name abroad.
  return { company: brand.name, model: brand.name === 'Fang Cheng Bao' ? model.replace(/^Ti (?=\d)/, 'Tai ') : model };
}

export function isLaunch(title) {
  return new RegExp(`\\b(?:${VERBS})\\b`, 'i').test(title)
    && !/\b(?:pre-?(?:sales?|orders?)|to (?:officially )?launch|set to|set for|ahead of|Europe|European|Japan|Korea|Thailand|Australia|UK|Germany|Norway|Mexico|Brazil|Israel|Hong Kong|Middle East|UAE|Malaysia|Indonesia|India|Singapore|overseas|global(?:ly)?|exports?|deliveries|firm orders|stations?|battery pack|robotaxi|truck|chip|recall|service|program|insurance|upgrade program)\b/i.test(title.replace(/global mass market|global markets|starting deliveries/gi, ''));
}

// ---- the numbers ----

const num = (t) => Number(t.replace(/,/g, ''));
const OTHER_CAR = /\b(?:predecessors?|previous(?:ly)?|outgoing|compared (?:with|to)|comparison|than the|pre-?sales?|pre-?orders?|earlier|last (?:year|month)|rivals?|competes?|competitors?|competing|versus|originally|used to|sibling|respective(?!ly)|older|current model|existing|first launched|initially|was launched|went on sale|standard-wheelbase|Model [3Y]|in Europe|WLTP|deliver(?:ed|ies)|sold)\b/i;
const CHANGE = /(?:\b(?:by|up|increase of|increased by|adds?|additional|another|extra|gain of|improvement of|down|recover|replenish|add)\s(?:about |around |up to |over |to )?)$/i;

function sentences(title, text) {
  const out = [{ text: tidy(title), title: true }];
  for (const line of text.split('\n')) {
    // Links to other articles and sales tables follow the article itself.
    if (/ - CnEVPost$|\bMonthly (?:Deliveries|Sales)\b.*\d{4}/.test(line)) break;
    if (line.length < 15 || line.includes(' | ') || /^\{|Credit:/.test(line)) continue;
    for (const part of line.split(/(?<=[a-z0-9)%”"]\.)\s+(?=[A-Z0-9“"])/)) out.push({ text: tidy(part) });
  }
  return out;
}

// Every number matching the pattern, except differences such as "up 70 km".
function numbers(text, pattern, low, high) {
  const out = [];
  for (const m of text.matchAll(pattern)) {
    if (CHANGE.test(text.slice(Math.max(0, m.index - 28), m.index))) continue;
    const n = num(m[1]);
    if (n >= low && n <= high) out.push({ v: n, at: m.index, end: m.index + m[0].length });
  }
  return out;
}
// "530 km and 702 km" and "530 and 702 km": the unit is often written once.
const LIST = '(\\d[\\d,]*(?:\\.\\d+)?)';
const withUnit = (unit) => new RegExp(`(?<![\\d.,])${LIST}(?=(?:(?:,| and| or| to|–|-| /)+ ?\\d[\\d,.]*)*[ -]?(?:${unit})(?![\\w/]))`, 'gi');
const KM = withUnit('km|kilometers|kilometres');
const KWH = withUnit('kWh');
const KW = withUnit('kW|kilowatts');
const SECONDS = withUnit('seconds?|s');
const MINUTES = withUnit('minutes?|min');
const LITRES = withUnit('liters?|litres?|L');
const KG = withUnit('kg|kilograms');

// "235/50R19".
const TIRE = /\b(\d{3})\s?\/\s?(\d{2})\s?Z?R\s?(\d{2})\b/;
const FEATURES = {
  lidar: /\bLiDARs?\b/i, fridge: /\b(?:refrigerator|fridge|cooler box)\b/i, massage: /\bmassag(?:e|ing)\b/i, tpms: /\bti?y?re[- ]pressure\b/i, sentry: /\bsentry\b/i,
  // Not "DMS" alone: BYD also has a hybrid system with that name.
  fatigue: /\b(?:fatigue|drows(?:y|iness)|driver[- ](?:state[- ]|attention[- ])?monitoring)\b/i,
  // Not a brake test: "during emergency braking from 100 km/h".
  aeb: /\bG?-?AEB\b|\b(?:automatic|autonomous) (?:emergency )?braking\b|\bactive (?:emergency )?braking\b|\b(?:features?|functions?|including)\b[^.;]*\bemergency braking\b/i,
  fcw: /\bFCW\b|\b(?:forward|front)[- ]collision (?:warning|alert)/i, rcw: /\bRCW\b|\brear(?:ward)?[- ](?:end )?collision (?:warning|alert)/i,
  // The menus, not the voice assistant.
  languages: /\bEnglish(?:[- ]language)? (?:user )?(?:interface|menus?|UI)\b|\b(?:interface|menus?|UI|system language)\b[^.,;]{0,20}\bin English\b/i, hud: /\bX?HUD\b|\bheads?-up display/i,
  parking: /\b(?:automated|automatic|auto|intelligent|smart|memory|assisted|remote(?:-controlled)?) parking\b|\bparking assist|\bself-park|parking-space-to-parking-space|\bparking-to-parking/i, valet: /\bvalet\b/i,
};
// "a 26-inch augmented-reality head-up display": ", 26 in".
const HUD_SIZE = /(\d+(?:\.\d+)?)-inch(?:(?!,|\band\b|screen|cluster|dashboard)[^.]){0,45}?(?:HUD\b|heads?-up display)/i;
// What a sentence says about a feature: "Yes, 26 in", or for the languages the list.
const saysOf = (key, text, optional) => (key === 'languages' ? 'Chinese, English' : `${optional ? 'Optional' : 'Yes'}${detail(key, text)}`);
const detail = (key, text) => {
  if (key === 'hud' && HUD_SIZE.test(text)) return `, ${HUD_SIZE.exec(text)[1]} in`;
  return key === 'fatigue' && !/fatigue|drows/i.test(text) ? ' (driver monitoring)' : '';
};
const ADAS = /God[’']s Eye(?: \d(?:\.\d)?)?(?: [ABC]\b)?|(?:Huawei[’']?s? )?(?:Qiankun )?ADS \d(?:\.\d)?(?: (?:Pro|Max|Ultra|SE))?|G-ASD(?: H\d)?|IM AD(?: [A-Z][a-z]+)?|(?:Tsinghua|Momenta) R\d|Falcon \d+\+?|XNGP|Nio World Model|Coffee Pilot(?: \w+)?|HSD/;
const adasName = (t) => tidy(ADAS.exec(t)[0]).replace(/’/g, "'").replace(/^Huawei(?:'s)? /, '').replace(/^ADS/, 'Qiankun ADS');
const NEGATED = /\b(?:without|no|not|lacks?|unavailable|future|upcoming|plans?|later|expected to|to be upgraded)\b/i;
// Words that say that a sentence is about some of the trims.
const PART = /\b(?:other|remaining|(?:low|high|top)(?:er|est)?[- ](?:priced|tier|end|spec)|entry-level|less[- ]expensive|cheapest|editions?|(?:two|three|four|\d) (?:[\w-]+ ){0,2}(?:variants|versions|trims|models))\b/i;
// ... and words that say that it is about all of them.
const WHOLE = /\b(?:all|both|every|each|(?:comes?|came) (?:\w+ )?(?:with [^,.]* as )?standard|as standard)\b/i;
const KIND_WORD = /\b(?:B?EVs?|EREVs?|PHEVs?|DM-i|EM-i|hybrids?|electric|extended-range)\b/i;
const BATTERY = new Set(['chem', 'cellmaker']);
const BY_KIND = new Set(['range', 'battery', 'chem', 'cellmaker', 'power', 'accel', 'dcfast', 'dcpeak', 'energy', 'curb', 'frunk']);
const PLAUSIBLE = { range: [60, 1150], battery: [8, 180], accel: [1.5, 20], power: [30, 1500] };

// ---- the trims of a car ----

const KINDS = [
  ['range extender', /\b(?:EREVs?|extended-range|range[- ]extend(?:er|ed))\b/i],
  ['plug-in hybrid', /\b(?:PHEVs?|plug-in(?: hybrid)?|DM-i|EM-i|EM-P|EHD|C-DM|DM-p|hybrid)\b/i],
  ['electric', /\b(?:BEVs?|all-electric|pure[- ]electric|fully electric|battery[- ]electric|EV (?:version|variant|trim|model)s?)\b(?! (?:range|driving|mode))/i],
];
// The names in the Powertrain column.
const POWERTRAINS = { electric: 'EV', 'range extender': 'REEV', 'plug-in hybrid': 'PHEV' };
const ENGINE = /\b(?:EREVs?|REEVs?|extended-range|range[- ]extend(?:er|ed)|plug-in hybrid|PHEVs?|DM-i|DM-p|EM-i|EM-P|EHD|C-DM)\b/i;

// What drives one trim, with the sentence that says it. "all" starts with the
// title. An article that never says it, but talks about hybrids, gives nothing.
function powertrain(trim, all, modelKey) {
  const hybridWord = (t) => (KINDS[0][1].test(t) ? 'range extender' : ENGINE.test(t) || /\bhybrid\b(?! (?:chassis|batter|solid|body))|\bDM\b/i.test(t) ? 'plug-in hybrid' : null);
  const says = (kind, q, calc) => ({ v: POWERTRAINS[kind], q, ...(calc && { calc }) });
  if (trim.kind) {
    const find = KINDS.find(([name]) => name === trim.kind)[1];
    const q = [trim.q, ...all].find((t) => t && find.test(t) && (trim.kind === 'electric' || hybridWord(t) === trim.kind));
    if (q) return says(trim.kind, q);
  }
  // "Zeekr launches 9X luxury hybrid SUV", but not "for the EV brand".
  const title = all[0].replace(/\b(?:all-electric|pure[- ]electric|electric|EV|EREV) (?:range|driving|brand|makers?|market|lineup|super cycle)\b/gi, '');
  const kind = hybridWord(title);
  if (kind && !KINDS[2][1].test(title) && !/\b(?:EV|BEV|ICE|gasoline)\b/.test(title)) return says(kind === 'plug-in hybrid' && !ENGINE.test(title) && all.some((t) => KINDS[0][1].test(t) && t.includes(modelKey)) ? 'range extender' : kind, all[0]);
  if (!kind && /\b(?:electric|EV|BEV)\b/.test(title) && !/\b(?:ICE|gasoline)\b/.test(title)) return says('electric', all[0]);
  if (trim.kind === 'electric') return all.some(hybridWord) ? null : says('electric', all[0], 'no engine named');
  // The engine is known, and the article says once what the car is.
  const q = trim.kind && all.find((t) => t.includes(modelKey) && KINDS.slice(0, 2).some(([, find]) => find.test(t)) && hybridWord(t));
  return q ? says(hybridWord(q), q) : null;
}

const BODIES = [
  ['Sedan', 'sedan'], ['SUV', 'SUV|crossover|off-roader'], ['MPV', 'MPV|minivan'], ['Hatchback', 'hatchback'], ['Wagon', 'wagon|shooting[- ]brake'], ['Liftback', 'liftback'], ['Coupe', 'coupe(?!s| SUV| crossover)'], ['Pickup', 'pickup(?: truck)?'],
];
const bodyOf = (word) => BODIES.find(([, find]) => new RegExp(`^(?:${find})$`, 'i').test(word))[0];

// The type of the car: as the title names it, or else as most sentences do that
// say it right next to the model. "SUV-like" and "sedans" are not this car.
function bodyType(about, modelKey) {
  const word = `(?<![\\w-])(${BODIES.map(([, find]) => find).join('|')})(?!s\\b|\\w|-(?:like|style))`;
  const title = new RegExp(word, 'i').exec(about[0].text);
  if (title) return { v: bodyOf(title[1]), q: about[0].text };
  const found = [];
  const model = modelKey.replace(/[^\w ]/g, '\\$&');
  const beside = [new RegExp(`(?<![\\w-])${model}(?!\\w)[^.;]{0,70}?${word}`, 'i'), new RegExp(`${word}[^.;,]{0,25}?(?<![\\w-])${model}(?!\\w)`, 'i')];
  for (const s of about.slice(1)) {
    const hit = beside.map((find) => find.exec(s.text)).find(Boolean);
    if (hit) found.push({ v: bodyOf(hit[1]), q: s.text });
  }
  const often = (b) => found.filter((f) => f.v === b.v).length;
  return found.sort((a, b) => often(b) - often(a))[0] ?? null;
}

const DRIVES = [
  ['tri', /\b(?:tri-motor|3-motor|three-motor)\b/i],
  ['awd', /\b(?:AWD|4WD|all-wheel[- ]drive|four-wheel[- ]drive|4-wheel[- ]drive|dual-motor)\b/i],
  ['rwd', /\b(?:RWD|FWD|rear-wheel[- ]drive|front-wheel[- ]drive|2WD|2-wheel[- ]drive|single-motor)\b/i],
];
const tagOf = (list, text) => {
  const found = list.filter(([, find]) => find.test(text)).map(([name]) => name);
  return found.length === 1 ? found[0] : null;
};

const TO_KEY = [
  ['yuan', /^(?!.*(?:BaaS|limited|promo|trade-in|discount|pre-?sale)).*(?:price|MSRP|RMB|yuan)(?!.*USD\)?$)/i], ['usd', /^(?!.*(?:BaaS|limited|promo|trade-in|discount)).*USD/i],
  ['promo', /^(?!.*(?:BaaS|USD\)?$)).*(?:limited|promo|trade-in|discount)/i], ['promousd', /(?:limited|promo|trade-in|discount).*USD/i],
  ['range', /^(?!.*(?:combined|WLTC|WLTP)).*range/i], ['battery', /battery|kWh/i], ['accel', /0[- –](?:to )?100/i], ['charge', /charg/i], ['adas', /ADAS/i], ['sensors', /sensor/i], ['drive', /powertrain|power|motor|drive/i], ['seatcount', /seats/i],
];

// Trims from tables, in both directions: a row for each trim, or a column.
function fromTables(text, car) {
  const tables = [];
  let open = null;
  for (const line of text.split('\n')) {
    if (/ - CnEVPost$|\bMonthly (?:Deliveries|Sales)\b/.test(line)) break;
    if (!line.includes(' | ')) { open = null; continue; }
    const cells = line.split(' | ').map(tidy);
    if (!open || cells.length < 2) tables.push(open = []);
    open.push({ cells, line: tidy(line) });
  }
  for (const [header, ...rows] of tables) {
    if (!rows.length || /^month$|brand|configuration/i.test(header.cells[0]) || !header.cells.slice(1).some((h) => TO_KEY[0][1].test(h))) continue;
    const keys = header.cells.map((h, i) => (i ? TO_KEY.find(([, find]) => find.test(h))?.[0] : 'name'));
    const trims = [];
    for (const row of rows) {
      const get = (key) => { const i = keys.indexOf(key); return i < 0 ? null : row.cells[i]; };
      const yuan = /\d{2,3},?\d{3}/.exec(get('yuan') ?? '');
      if (!yuan || num(yuan[0]) < 25000) continue;
      const all = row.cells.join(' ');
      const trim = { name: row.cells[0], yuan: num(yuan[0]), q: row.line, table: true, kind: tagOf(KINDS, all), drive: tagOf(DRIVES, all), seats: /^\d$/.exec(get('seatcount') ?? '')?.[0], cells: {} };
      const put = (key, value) => { if (value != null) trim.cells[key] = { ...(typeof value === 'object' ? value : { v: value }), q: row.line }; };
      const usd = /(\d{1,3},\d{3})(?: USD)?\)?$/.exec(get('usd') ?? /\(([^)]*)\)/.exec(get('yuan'))?.[1] ?? '');
      if (usd) trim.usd = num(usd[1]);
      const promo = /\d{2,3},\d{3}/.exec(get('promo') ?? '');
      if (promo) trim.promo = num(promo[0]);
      const number = (key, source, pattern) => {
        const found = [...(source ?? '').matchAll(pattern)].map((m) => num(m[1])).filter((n) => n >= PLAUSIBLE[key][0] && n <= PLAUSIBLE[key][1]);
        if (found.length) put(key, { v: Math.min(...found), ...(Math.max(...found) > Math.min(...found) && { to: Math.max(...found) }) });
      };
      const mixed = keys.indexOf('battery') < 0 && /battery/i.test(header.cells.join(' '));
      number('range', get('range'), mixed ? /([\d,]+) ?km/g : /([\d,]+(?:\.\d+)?)/g);
      number('battery', mixed ? get('range') : get('battery'), mixed ? /([\d.]+) ?kWh/g : /([\d,]+(?:\.\d+)?)/g);
      number('accel', get('accel'), /([\d.]+)/g);
      number('power', get('drive'), /([\d,]+) ?kW\b/g);
      const charge = header.cells[keys.indexOf('charge')]?.match(/(\d+)[-–](\d+)%/);
      const minutes = /[\d.]+/.exec(get('charge') ?? '');
      if (charge && minutes) put('dcfast', `${charge[1]}–${charge[2]}% in ${minutes[0]} min`);
      const aids = [get('adas'), get('sensors')].filter(Boolean).join(' ');
      if (aids) {
        if (ADAS.test(aids)) put('adas', adasName(aids));
        put('lidar', /\bno LiDAR/i.test(aids) ? 'No' : /LiDAR/i.test(aids) && !/optional/i.test(aids) ? 'Yes' : /LiDAR/i.test(aids) ? 'Optional' : null);
        const cameras = /(\d+) cameras?/.exec(aids);
        if (cameras) put('cameras', num(cameras[1]));
      }
      trims.push(trim);
    }
    if (trims.length > 1 || (trims.length && tables.length === 1)) return trims;
  }
  // "305km Vitality Edition: 69,900 yuan (10,300 USD)"
  const lines = text.split('\n').map((l) => [/^[•*-]?\s*(.{2,60}?)\s?(?:[–—:-]|priced at|is)\s(?:RMB )?(\d{2,3},\d{3}) ?(?:yuan)?(?:\s?\((?:\$)?([\d,]{5,7}))?/.exec(l), l]).filter(([m]) => m && num(m[2]) >= 25000 && !/\b(?:price|range|from|start\w*|pre-?sale|with|the|in)\b/i.test(m[1]));
  if (lines.length > 1) {
    return lines.map(([m, l]) => ({ name: tidy(m[1].replace(new RegExp(`^.*?${car.model.replace(/[^\w ]/g, '.')} ?`), '')) || 'Base', yuan: num(m[2]), usd: m[3] && num(m[3]), q: tidy(l).slice(0, 300), kind: tagOf(KINDS, m[1]), drive: tagOf(DRIVES, m[1]), cells: {} }));
  }
  return [];
}

const PRICE = /(?<![$\d,.])(\d{2,3},\d{3})(?![\d,]*\d|%| ?(?:USD|km|units|vehicles|orders|mm|rpm|deliver))/g;
const NAME = '(?:the )?((?:[A-Z][\\w+#.\\-]*|\\d{2,4}(?:km|-km)?)(?: (?:[A-Z\\d][\\w+#.\\-]*)){0,5}\\+?)';
const WORDS = { two: 2, both: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 };
const count = (w) => WORDS[w?.toLowerCase()] ?? Number(w);
const N = '(\\d|two|three|four|five|six|seven|eight|nine)';
const PROMO = /\b(?:limited-time|promotional|trade-in|replacement|introductory|discount\w*|limited time|incentives?|launch (?:offer|discount)|subsid\w+|early[- ]bird)\b/i;
const NOT_PRICE = /\b(?:BaaS|battery[- ](?:rental|as-a-service|leas\w+)|deposit|worth|valued|voucher|package|options? (?:cost|price)|upgrade|kit|positions|positioned|positioning|there (?:is|are) also)\b/i;
// "20,000 yuan lower" and "a subsidy of 10,000 yuan" are not prices.
const onlyPrices = (t) => tidy(t.replace(/\([^()]*(?:USD|\$)[^()]*\)/g, '').replace(/[\d,]+ (?:yuan|RMB)(?: \([^)]*\))? (?:lower|higher|less|more|below|above|cheaper|discount|subsid\w+|reduction|off|voucher|cash|premium)\b/gi, '')
  .replace(/\b(?:RMB )?[\d,]+ or [\d.]+ percent/g, '')
  .replace(/\b(?:discount|reduction|subsid\w+|savings?|cut|lowered|increased?|reduced|down|up|rose|fell|worth|drop)\w*(?: \w+){0,3} (?:of|by) (?:up to |about )?(?:RMB )?[\d,]+(?: yuan)?(?: \([^)]*\))?/gi, ''));

// Trims from sentences: names or versions with a list of prices.
function fromSentences(about, dollars) {
  const lists = [];
  for (const s of about) {
    if (s.title || NOT_PRICE.test(s.text)) continue;
    const parts = onlyPrices(s.text).split(/;|,? while |, whereas |, and (?=the [A-Z\d])|, (?=with the )/);
    for (const part of parts) {
      const prices = [...part.matchAll(PRICE)].map((m) => ({ yuan: num(m[1]), at: m.index }))
        // 200,000 and 70,000 are price classes or discounts, and dollars are not yuan.
        .filter((p) => p.yuan >= 25000 && p.yuan % 10000 && !dollars.has(p.yuan));
      if (!prices.length || !/\b(?:pric\w+|start\w*|cost\w*|yuan|RMB|MSRP)\b/i.test(part)) continue;
      // What stands before each price: "the 850-km all-wheel-drive version is priced at".
      prices.forEach((p, i) => {
        const lead = part.slice(i ? prices[i - 1].at + 7 : 0, p.at);
        p.km = /\b(\d{3,4})[- ]?km\b(?=[\w -]*\b(?:version|variant|trim|model))/i.exec(lead)?.[1];
        p.drive = tagOf(DRIVES, lead);
        p.kind = tagOf(KINDS, lead);
        p.name = /\b[Tt]he ([A-Z][\w+.-]*(?: [A-Z\d][\w+.-]*){0,3})(?: (?:[Ee]dition|version|variant|trim))? (?:is|costs|starts at|starts from|is priced at|priced at|at)(?: RMB)? ?$/.exec(lead)?.[1];
        if (/^(?:EREV|BEV|PHEV|EV|RWD|AWD)$/.test(p.name)) p.name = null;
      });
      for (const key of ['kind', 'drive']) if (prices.some((p) => !p[key])) for (const p of prices) p[key] = null;
      const before = part.slice(0, prices[0].at);
      const spreadOut = prices.length === 2 && /\b(?:from|between|range[sd]?|ranging)\b/i.test(before) && /\d (?:yuan )?(?:\([^)]*\) )?(?:to|and|[–-]) ?(?:RMB )?\d/.test(part);
      const names = [];
      const list = new RegExp(`${NAME}((?:, (?:and )?${NAME})*),? and ${NAME}(?= (?:variants?|trims?|versions?|models?|editions?|are|is|start|carry|—|–|cost)|,? — | —| --|, priced|, start|, with|, at)`).exec(before);
      if (list) names.push(...list[0].split(/, and |, | and /).map((n) => tidy(n.replace(/^the /i, ''))));
      const said = new RegExp(`\\b${N} (?:[\\w-]+ ){0,4}(?:variants|trims|versions|options|configurations|models|trim levels|editions)\\b`, 'i').exec(before) ?? new RegExp(`\\b${N} (?:[\\w-]+ ){0,4}(?:variants|trims|versions|options|configurations|trim levels|editions)\\b`, 'i').exec(s.text);
      lists.push({ s, part, prices, spread: spreadOut, names: names.length === prices.length ? names : prices.length > 1 && prices.every((p) => p.name) && new Set(prices.map((p) => p.name)).size === prices.length ? prices.map((p) => p.name) : null, promo: PROMO.test(part) || (PROMO.test(s.text) && !/list|official|guide/i.test(part)), kind: tagOf(KINDS, part), drive: tagOf(DRIVES, part), km: prices.filter((p) => p.km).length > 1 ? null : /\b(\d{3,4})[- ]?km (?:version|variant|trim|model)s?\b/i.exec(part)?.[1], said: said ? count(said[1]) : null });
    }
  }
  const plain = lists.filter((l) => !l.promo);
  const make = (l, p, name) => ({ name, yuan: p.yuan, q: l.s.text, kind: l.kind ?? p.kind, drive: tagOf(DRIVES, name ?? '') ?? l.drive ?? p.drive, km: l.km ?? p.km ?? null, cells: l.km ?? p.km ? { range: { v: num(l.km ?? p.km), q: l.s.text } } : {}, promoOnly: l.promo });
  const unique = (trims) => trims.filter((t, i) => trims.findIndex((o) => o.yuan === t.yuan && (o.name === t.name || !t.name) && (o.kind === t.kind || !t.kind) && (o.km === t.km || !t.km)) === i);

  const named = lists.filter((l) => l.names);
  if (named.length) {
    const main = named.some((l) => !l.promo) ? named.filter((l) => !l.promo) : named;
    return { trims: unique(main.flatMap((l) => l.prices.map((p, i) => make(l, p, l.names[i])))), lists };
  }
  // One list for each kind of drive or range ("the 530-km version comes in 2
  // trims"). A full list is better than the lowest and highest price, and that
  // is better than the lowest one.
  const groupsOf = new Map();
  const worth = (l) => (l.prices.length > 1 ? (l.spread || (l.said && l.said !== l.prices.length) ? 2 : 3) : l.kind || l.km ? 1 : 0);
  for (const l of plain) {
    const key = `${l.kind ?? ''}|${l.km ?? ''}`;
    if (worth(l) > worth(groupsOf.get(key) ?? { prices: [] })) groupsOf.set(key, l);
  }
  if (groupsOf.size > 1) groupsOf.delete('|');
  if ([...groupsOf.values()].some((l) => l.km)) for (const [key, l] of groupsOf) if (!l.km) groupsOf.delete(key);
  if ([...groupsOf.values()].every((l) => worth(l) < 2) && groupsOf.size < 2) groupsOf.clear();
  if (groupsOf.size) {
    return { lists, trims: unique([...groupsOf.values()].flatMap((l) => {
      if (worth(l) === 3) return l.prices.map((p) => make(l, p, null));
      return l.prices.length > 1 ? [{ ...make(l, l.prices[0], null), end: 'Entry' }, { ...make(l, l.prices.at(-1), null), end: 'Top' }] : [{ ...make(l, l.prices[0], null), end: 'Entry' }];
    })) };
  }
  return { trims: [], lists };
}

const COMMON = /^(?:Smart|LiDAR|Edition|Standard|Long|Range|Electric|Pure|Comfort|Base|Seat|EV|BEV|EREV|PHEV|RWD|AWD|FWD|KM|The|Trim|Charge|Fast|Flash|Wheelbase|China|Launch|Drive|Driving|Luxury|Premium|Version|Tech|Big|Motor|Dual|Single|Black|20\d\d)$/;

// Which trims a piece of text is about: an array for each group it names, in
// order, or null when it names none.
function groups(text, trims, last) {
  const found = [];
  const add = (at, set, by = 'name') => { if (set.length && !found.some((f) => Math.abs(f.at - at) < 3)) found.push({ at, set, by }); };
  const all = /\b(?:all|both|every|each)(?: \w+){0,3} (?:variants?|trims?|versions?|models?|editions?|configurations?)\b|\b(?:across|throughout) (?:the|all) (?:\w+ )?(?:line-?up|range|series|trims|variants|versions)\b|\bstandard across\b|\ball [\w-]+(?: [\w-]+)? (?:variants|versions|trims)\b/i.exec(text);
  for (const t of trims) {
    if (!t.name) continue;
    const at = text.toLowerCase().search(new RegExp(`(?<![\\w-])${t.name.toLowerCase().replace(/[^\w\s]/g, '\\$&')}(?![\\w+])`));
    // "Max" inside "Ultra Max" is another trim.
    if (at >= 0 && !trims.some((o) => o !== t && o.name?.length > t.name.length && o.name.includes(t.name) && text.includes(o.name))) add(at, [t]);
  }
  // "The Ultra version" when the trims are "Ultra 5-Seat" and "Ultra 6-Seat".
  if (!found.length && trims.some((t) => t.name)) {
    const words = new Set(trims.flatMap((t) => (t.name ?? '').split(' ')).filter((w) => /^(?:[A-Z][\w]*\+?|\d{2,4}[A-Z]?)$/.test(w) && w.length > 1 && !COMMON.test(w)));
    const plain = text.replace(new RegExp(ADAS, 'g'), (m) => 'x'.repeat(m.length));
    for (const w of words) {
      const m = new RegExp(`(?<![\\w.,-])${w.replace('+', '\\+')}(?![\\w+.%])(?! ?(?:km|kW|kWh|yuan|V|mm)\\b)`).exec(plain);
      const set = trims.filter((t) => (t.name ?? '').split(' ').includes(w));
      if (m && set.length < trims.length) add(m.index, set);
    }
  }
  for (const [list, key] of [[KINDS, 'kind'], [DRIVES, 'drive']]) {
    if (!trims.some((t) => t[key])) continue;
    for (const [name, find] of list) {
      const m = find.exec(text);
      if (m) add(m.index, trims.filter((t) => t[key] === name), key);
    }
  }
  const many = new RegExp(`\\b(?:the )?(?:${N} )?(lower|higher|upper|cheaper)[\\w-]*(?: [\\w-]+){0,2} (?:variants?|trims?|versions?|models?)`, 'i').exec(text);
  const pool = found.length === 1 && !all ? found[0].set : trims;
  const sorted = [...pool].sort((a, b) => a.yuan - b.yuan);
  if (many && many[1]) {
    const n = count(many[1]);
    if (n < sorted.length) { found.length = 0; add(many.index, /lower|cheaper/i.test(many[2]) ? sorted.slice(0, n) : sorted.slice(-n), 'place'); }
  }
  const complete = !trims.some((t) => t.end);
  const entry = /\b(?:entry(?:-level|-grade)?|base|lowest-priced)\b(?! model S)/i.exec(text);
  if (entry) add(entry.index, sorted.slice(0, 1), 'place');
  const top = /\b(?:top(?:-spec|-tier|-trim|-end|-of-the-line|-level)?|range-topping|flagship|highest-priced)\b(?! speed| suv| sedan| mpv| model)/i.exec(text);
  if (top && !trims.some((t) => /flagship/i.test(t.name ?? '') && /flagship/i.test(top[0]))) add(top.index, sorted.slice(-1), 'place');
  const other = new RegExp(`\\bthe (?:other|remaining)(?: ${N})?(?: [\\w-]+){0,2} (?:variants?|trims?|versions?)`, 'i').exec(text);
  if (other && last?.length && complete) {
    const rest = trims.filter((t) => !last.includes(t));
    if (!other[1] || count(other[1]) === rest.length) add(other.index, rest);
  }
  // "The 530-km version" once the ranges are known.
  for (const m of text.matchAll(/\b(\d{3,4})[- ]?km (?:version|variant|trim|model)s?/gi)) {
    add(m.index, trims.filter((t) => t.cells.range?.v === num(m[1]) || t.name?.startsWith(m[1])));
  }
  if (all && !found.length) return [trims];
  if (all) return found.length === 1 && KINDS.some(([, f]) => f.test(all[0])) ? found.map((f) => f.set) : [trims];
  if (!found.length) return null;
  const sets = found.sort((a, b) => a.at - b.at).map((f) => f.set);
  // "The entry-level rear-wheel-drive BEV" is one trim, not three groups.
  // Names say it all: "the entry-level Vitality and Freedom variants" are two.
  const names = found.filter((f) => f.by === 'name');
  sets.joined = Object.values(Object.groupBy(names.length ? names : found, (f) => f.by)).map((fs) => fs.flatMap((f) => f.set)).reduce((a, b) => a.filter((t) => b.includes(t)));
  sets.listed = names.length > 1;
  return sets;
}

// The battery's chemistry and maker, in the order that a sentence names them.
const CHEMISTRIES = [['Semi-solid-state', /\b(?:hybrid|mixed) solid-liquid|\bsemi-solid(?:-state)?/i], ['LFP', /\bLFP\b|\blithium[- ]iron[- ]phosphate/i], ['NMC (ternary)', /\bternary\b|\bN[MC][MC]\b/i], ['Sodium-ion', /\bsodium(?:-ion)?\b/i]];
const LFP_NAMES = [["BYD's Blade battery is LFP", /\bBlade\b/], ["CATL's Shenxing battery is LFP", /\bShenxing\b/], ["Zeekr's Golden Battery is LFP", /\bGolden (?:Brick )?Battery\b/i]];
const CELL_MAKERS = [
  ['CATL–Geely joint venture', /\bCATL[- ]Geely\b|\bGeely[- ]CATL\b|\bjoint venture between CATL (?:\([^)]*\) )?and Geely\b/], ['CATL–Changan joint venture', /\bCATL[- ]Changan\b|\bChangan[- ]CATL\b/], ['CATL–SAIC joint venture', /\b(?:CATL[- ]SAIC|SAIC[- ]CATL)\b(?:, a (?:battery )?joint venture between [^.]*?\band (?:CATL|SAIC)\b)?/],
  ['CATL', /\bCA(?:TL|LT)\b/], ['FinDreams (BYD)', /\bFinDreams\b|\bFudi\b/i], ['CALB', /\bCALB\b/], ['Gotion', /\bGotion\b/i], ['EVE Energy', /\bEVE Energy\b/i], ['Sunwoda', /\bSunwoda\b/i], ['SVOLT', /\bSVOLT\b/i],
  ['REPT Battero', /\bREPT\b/i], ['Inpow (GAC)', /\bInpow\b/i], ['QingTao', /\bQingtao\b/i], ['Zenergy', /\bZenergy\b/i], ['Farasis', /\bFarasis\b/i], ['Geely (own Golden Battery)', /\bGolden (?:Brick )?Battery\b/i],
];
function batteryWords(t, kinds) {
  let left = t;
  const found = [];
  for (const [v, find] of kinds) {
    const m = find.exec(left);
    if (!m) continue;
    found.push({ v, at: m.index, end: m.index + m[0].length });
    left = left.replace(new RegExp(find, find.flags.includes('i') ? 'gi' : 'g'), (x) => ' '.repeat(x.length));
  }
  return found.sort((a, b) => a.at - b.at);
}

export const FIELD_KEYS = ['body', 'powertype', 'range', 'battery', 'chem', 'cellmaker', 'cycles', 'msrp', 'promo', 'power', 'topspeed', 'accel', 'dcfast', 'dcpeak', 'energy', 'curb', 'size', 'wheelbase', 'ground', 'tires', 'frunk', 'trunk', 'trunkfold', 'driverscreen', 'centerscreen', 'languages', 'hud', 'wireless', 'massage', 'seats', 'tpms', 'sentry', 'fatigue', 'aeb', 'fcw', 'rcw', 'cameras', 'parking', 'valet', 'lidar', 'fridge', 'adas', 'level', 'other'];

// The trims in one launch article with their specs, or null when the article
// says too little. Values in "shared" hold for every trim. A value that differs
// by trim, where the article does not say which trim has which, is in "unclear".
export function readSpecs({ title, text, date }) {
  if (!isLaunch(title)) return null;
  const car = carInTitle(title);
  if (!car) return null;
  const list = sentences(title, text);
  const own = BRANDS.find((b) => b.name === car.company);
  const modelKey = car.model.split(' ').find((w) => /\d/.test(w)) ?? car.model.split(' ')[0];
  if (text.split(modelKey).length < 3) return null;
  if (!/\bkWh\b/i.test(text) || !/\bCLTC\b|electric range|battery range|range of/i.test(text)) return null;
  const about = list.filter(({ text: t, title: first }) => first || (!OTHER_CAR.test(t) && !BRANDS.some((b) => {
    const m = b.find.exec(t);
    return m && b.name !== car.company && !own.find.test(m[0]) && !/^(?:Volkswagen|Mini|212|Smart|BYD|Geely|Changan|Dongfeng|Chery|GWM|BAIC|Nio|Seres|JAC|GAC Aion)$/.test(b.name);
  })));
  const said = about.map((x) => x.text).join(' ');
  const HYBRID = /\b(?:EREVs?|extended-range|range[- ]extend(?:er|ed)|plug-in hybrid|PHEVs?|DM-i|EM-i|EM-P|EHD|C-DM|DM-p)\b/i;
  const hybrid = HYBRID.test(title) || said.split(new RegExp(HYBRID, 'gi')).length > 2
    || /\b\d\.\d[- ]?(?:T|L|liters?|litres?|TD)\b[^.]{0,60}\bengine|\bfuel tank\b/i.test(said);
  const kind = !hybrid ? 'electric' : KINDS[0][1].test(said) ? 'range extender' : 'plug-in hybrid';
  const pure = KINDS[2][1].test(said);

  // Prices, and with them the trims.
  const pairs = [...`${title} ${text}`.matchAll(/([\d,]{6,9})\s*(?:yuan|RMB)?\s*\((?:about |around |approximately )?(?:\$\s?([\d,]{5,8})|([\d,]{5,8})\s*USD)/gi)].map((m) => [num(m[1]), num(m[2] ?? m[3])]).filter(([y, u]) => y >= 25000 && y / u > 5.5 && y / u < 8);
  const rate = pairs.length ? pairs[0][0] / pairs[0][1] : null;
  const price = (yuan, q, extra) => {
    const usd = pairs.find(([y]) => y === yuan)?.[1];
    return usd ? { v: usd, q, ...extra } : rate ? { v: Math.round(yuan / rate), q, calc: `${yuan.toLocaleString('en-US')} yuan at the article's rate`, ...extra } : null;
  };
  let trims = fromTables(text, car);
  const { trims: written, lists } = fromSentences(about, new Set(pairs.map(([, u]) => u)));
  if (!trims.length) trims = written;
  const headline = /(?:\$([\d,]{5,7})|([\d,]{5,7}) USD)/.exec(title);
  const entry = headline ? num(headline[1] ?? headline[2]) : null;
  // The headline's price is the lowest one: far from it is another car's price.
  if (entry && rate && trims.length && !trims.some((t) => Math.abs(t.yuan / rate / entry - 1) < 0.13)) trims = [];
  if (!trims.length) {
    const first = lists.find((l) => !l.spread || l.prices.length);
    const yuan = first && Math.min(...first.prices.map((p) => p.yuan));
    const fits = yuan && rate && (!entry || Math.abs(yuan / rate / entry - 1) < 0.13);
    trims = [{ end: 'Entry', kind: null, drive: null, cells: {}, ...(fits ? { yuan, q: first.s.text, promoOnly: first.promo } : { q: list[0].text }) }];
    if (!fits && entry) trims[0].cells.msrp = { v: entry, q: list[0].text };
  }
  if (trims.length === 1 && /\b(?:only|just|single|sole) (?:in )?(?:a |1 |one )?(?:\w+ )?(?:trim|variant|version|configuration)\b/i.test(said)) trims[0].end = 'Only';
  trims.sort((a, b) => a.yuan - b.yuan);
  for (const t of trims) {
    if (t.name) {
      const at = t.name.toLowerCase().indexOf(car.model.toLowerCase());
      const rest = at < 0 ? '' : tidy(t.name.slice(at + car.model.length));
      const before = tidy(t.name.slice(0, Math.max(0, at)).replace(/\b20\d\d\b/, '').replace(new RegExp(own.find, 'i'), ''));
      if (at >= 0 && (rest || !before)) t.name = rest || 'Base';
      t.name = tidy(t.name.replace(/^the /i, '')) || 'Base';
      t.kind ??= tagOf(KINDS, t.name) ?? (/\bEV\b/.test(t.name) ? 'electric' : null);
      // "301KM Leading" says its range.
      const km = /\b(\d,?\d{3}|\d{2,3}) ?km\b/i.exec(t.name);
      const ev = /^EV (\d{3})\b/.exec(t.name);
      if (ev) t.cells.range ??= { v: num(ev[1]), q: t.q, calc: 'from the name of the trim' };
      if (km && !t.cells.range && num(km[1]) <= PLAUSIBLE.range[1]) t.cells.range = { v: num(km[1]), q: t.q };
    }
    t.kind ??= hybrid && pure ? null : kind;
    if (t.yuan) {
      const at = price(t.yuan, t.q);
      t.price = t.promoOnly ? 'promo' : 'msrp';
      if (at && !t.cells[t.promoOnly ? 'promo' : 'msrp']) t.cells[t.promoOnly ? 'promo' : 'msrp'] = t.usd ? { v: t.usd, q: t.q } : at;
    }
    if (t.promo) { const at = price(t.promo, t.q); if (at) t.cells.promo = at; }
  }
  // Limited-time prices, and list prices when only the others were named.
  for (const wantPromo of [true, false]) {
    const key = wantPromo ? 'promo' : 'msrp';
    if (trims.some((t) => t.cells[key])) continue;
    for (const l of lists.filter((x) => x.promo === wantPromo)) {
      const extra = wantPromo && /trade-in|replacement/i.test(l.part) ? { note: 'trade-in' } : {};
      const set = (t, p) => {
        const at = price(p.yuan, l.s.text, extra);
        const base = t.cells[wantPromo ? 'msrp' : 'promo'];
        const ok = at && (!base || (wantPromo ? at.v < base.v && at.v > base.v * 0.7 : at.v > base.v && at.v < base.v * 1.4));
        if (ok) t.cells[key] ??= at;
      };
      const same = l.kind ? trims.filter((t) => t.kind === l.kind) : trims;
      if (!same.length) continue;
      if (l.names) l.names.forEach((n, i) => { const t = trims.find((x) => x.name === n); if (t) set(t, l.prices[i]); });
      else if (l.spread) { set(same[0], l.prices[0]); if (same.length > 1) set(same.at(-1), l.prices[1]); } else if (l.prices.length === same.length) l.prices.forEach((p, i) => set(same[i], p));
      else if (l.prices.length === 1) set(same[0], l.prices[0]);
      if (trims.some((t) => t.cells[key])) break;
    }
  }

  const shared = {};
  const unclear = {};
  let last = null;

  // Finds a value in each sentence and gives it to the trims it is about.
  // read(text) gives the values in the order they are written.
  const spec = (key, test, read) => {
    const loose = [];
    for (const s of about) {
      if (!test.test(s.text)) continue;
      const whole = read(s.text) ?? [];
      if (!whole.length) continue;
      const given = (set, value) => { for (const t of set) t.cells[key] ??= { ...value, q: s.text }; };
      let named = s.title ? null : groups(s.text, trims, last);
      if (named?.length > 1 && !named.listed && whole.length === 1 && whole[0].at) {
        // "BEV and EREV options, with the BEV variants offering 640 km".
        const from = s.text.lastIndexOf(', ', whole[0].at);
        const to = s.text.slice(whole[0].at).search(/;|, (?:while|whereas|and|but) /);
        named = groups(s.text.slice(from < 0 ? 0 : from + 2, to < 0 ? undefined : whole[0].at + to), trims, last) ?? named;
      }
      const clean = whole.map(({ at, end, ...value }) => value);
      if (named && named.length === clean.length && clean.length > 1) named.forEach((set, i) => given(set, clean[i]));
      else if (named && clean.length === 1 && !/\bup to\b|as (?:little|fast|quickly|low) as/i.test(named[0].length > 1 ? s.text : '')) given(named.joined ?? named.flat(), clean[0]);
      else if (named?.length === 1 && clean.length === named[0].length && named[0].length > 1 && !trims.some((t) => t.end)) [...named[0]].sort((a, b) => a.yuan - b.yuan).forEach((t, i) => given([t], clean[i]));
      else {
        // Clause by clause: "the RWD version makes 185 kW, while the AWD ... 335 kW".
        let placed = 0;
        const clauses = s.text.split(/;|,? (?:while|whereas) |, and (?=(?:the|a) )/);
        if (clauses.length > 1) {
          for (const c of clauses) {
            const values = test.test(c) ? read(c) : [];
            const who = groups(c, trims, last);
            if (values.length === 1 && who?.joined?.length) { given(who.joined, (({ at, end, ...v }) => v)(values[0])); placed++; } else if (values.length && who?.length === values.length) { who.forEach((set, i) => given(set, (({ at, end, ...v }) => v)(values[i]))); placed += values.length; }
          }
        }
        if (placed < clean.length) loose.push({ s, values: clean, upTo: (key !== 'cycles' && /\bup to\b|as (?:little|fast|quickly|low) as|maximum of/i.test(s.text)) || Boolean(s.title) || (BATTERY.has(key) && PART.test(s.text) && !WHOLE.test(s.text)) });
      }
      if (named?.length === 1 && named[0].length < trims.length) last = named[0];
    }
    // "625 Pro": the range is in the name when the article gives that range.
    if (key === 'range') {
      for (const { s, values } of loose) for (const v of values) for (const t of trims) if (new RegExp(`(?<![\\d.])${v.v}(?!\\d)`).test((t.name ?? '').replace(/,/g, ''))) t.cells.range ??= { ...v, q: s.text };
    }
    const missing = trims.filter((t) => !t.cells[key]);
    if (!missing.length || (missing.length === trims.length && !loose.length)) return;
    const known = [...new Set([...trims.map((t) => t.cells[key]?.v), ...loose.flatMap((l) => l.values.map((v) => v.v))].filter((v) => v != null))];
    const sure = loose.find((l) => l.values.length === 1 && !l.upTo) ?? loose.find((l) => l.values.length === 1);
    const only = known.length === 1 && sure;
    // The one battery or range in an article on an electric and a hybrid version
    // is that of one of them.
    const kinds = new Set(trims.map((t) => t.kind)).size > 1 || (hybrid && pure);
    if (known.length < 2 && !loose.length) return;
    if (only && (trims.length === 1 || !sure.upTo) && !(kinds && BY_KIND.has(key) && !(BATTERY.has(key) && WHOLE.test(sure.s.text) && !KIND_WORD.test(sure.s.text)))) {
      for (const t of missing) t.cells[key] = { ...sure.values[0], q: sure.s.text };
      if (missing.length === trims.length) shared[key] = { ...sure.values[0], q: sure.s.text };
    } else {
      const numeric = known.filter((v) => typeof v === 'number').sort((a, b) => a - b);
      const words = numeric.length ? (numeric.length > 1 ? numeric : [`up to ${numeric[0]}`]) : BATTERY.has(key) && known.length === 1 ? [`${known[0]} on some trims`] : known;
      unclear[key] = { v: null, differs: words.slice(0, 6).map((v) => (typeof v === 'number' ? v.toLocaleString('en-US') : v)).join(' / '), q: loose[0]?.s.text ?? trims.find((t) => t.cells[key]).cells[key].q };
    }
  };

  spec('range', /\brange|CLTC/i, (t) => {
    if (/\b(?:charg\w+ (?:for|in|adds?)|in (?:just )?\d+ minutes|NEDC|EPA|wading|km\/h.*range-topping)\b/i.test(t)) return [];
    return numbers(t, KM, ...PLAUSIBLE.range).filter(({ at, end }) => {
      const near = `${t.slice(Math.max(0, at - 70), end + 25)} ${t.slice(Math.max(0, t.slice(0, at).search(/[^,;(]*$/)), end + 45)}`;
      if (/km\/h|per 100|kilometers? per hour/i.test(t.slice(at, end + 24)) || /^[- ]?km (?:version|variant|trim|model)/i.test(t.slice(end))) return false;
      if (hybrid && /\b(?:combined|comprehensive|total|overall|full-tank|petrol|gasoline)\b/i.test(near)) return false;
      return !hybrid || /\b(?:electric|battery|EV|pure|CLTC)\b/i.test(t);
    });
  });
  spec('battery', /\b(?:batter(?:y|ies)|packs?|cells)\b.*kWh|kWh.*\b(?:batter(?:y|ies)|packs?|cells|variants?|versions?)\b/i, (t) => numbers(t.replace(/kWh (?:per|\/) ?100|kWh\/100/gi, 'xx'), KWH, ...PLAUSIBLE.battery));
  // Not "battery electric vehicle", and not who owns the brand.
  const ownBattery = (t) => !/\bbacked by\b/i.test(t) && /\b(?:batter(?:y|ies)|packs?|cells?)\b(?! electric| swap\w* ecosystem)/i.test(t) && !/\b(?:12V|low-voltage|starter|stake|shares|rivals?|earlier|previous(?:ly)?|predecessor|compared|outgoing|replac(?:es|ing)|later|future|will also)\b/i.test(t);
  spec('chem', /\bLFP\b|lithium[- ]iron|ternary|\bN[MC][MC]\b|sodium|semi-solid|solid-liquid|\bBlade\b|\bShenxing\b|\bGolden\b/i, (t) => {
    if (!ownBattery(t)) return [];
    const found = batteryWords(t, CHEMISTRIES);
    const name = !found.length && !/\bQilin\b/.test(t) && LFP_NAMES.find(([, find]) => find.test(t));
    return name ? [{ v: 'LFP', calc: name[0] }] : found;
  });
  spec('cellmaker', new RegExp(`${CELL_MAKERS.map(([, find]) => find.source).join('|')}|\\b(?:Shenxing|Freevoy|Qilin|Blade)\\b`, 'i'), (t) => {
    if (!ownBattery(t)) return [];
    const found = batteryWords(t, CELL_MAKERS);
    if (found.length) return found;
    if (/\b(?:Shenxing|Freevoy|Qilin)\b/.test(t)) return [{ v: 'CATL', calc: 'Shenxing, Freevoy and Qilin are CATL batteries' }];
    return car.company !== 'BYD' && !/\bBYD\b/.test(t) ? [] : /\bBlade\b/.test(t) ? [{ v: 'FinDreams (BYD)', calc: "the Blade battery is made by BYD's FinDreams" }] : [];
  });
  spec('cycles', /\bcycles\b|\bcycle life\b/i, (t) => {
    if (!ownBattery(t)) return [];
    const m = /\b(\d{1,2},?\d{3})(?: (?:full|complete|charge|charging|charge[- ](?:and[- ])?discharge)){0,3} cycles\b/i.exec(t) ?? /\bcycle life (?:of |is |exceeding |reaching |reaches )(?:up to |more than |over )?(\d{1,2},?\d{3})\b/i.exec(t);
    return m && num(m[1]) >= 1000 && !/\b(?:retain\w*|retention|remain\w*|after)\b/i.test(t) ? [{ v: num(m[1]) }] : [];
  });
  spec('power', /\bkW\b/, (t) => {
    if (!/\b(?:motors?|power|output|powertrain)\b/i.test(t) || /\b(?:charging|charger|discharge|V2L|vehicle-to-load|external|supercharg\w+)\b/i.test(t)) return [];
    const total = [...t.matchAll(/\b(?:combined|total|system(?:'s)? (?:combined )?(?:output|power))\b[^.]*?(\d[\d,]*(?:\.\d+)?)[ -]?kW\b/gi)].at(-1);
    const split = /\b(?:front|rear)\b(?!-wheel|-mounted| axle)/i.test(t);
    const engine = /\bengine\b|turbo|\b(?:generator|range extender)\b/i.test(t);
    if (split || engine) return total && !/\bwhile\b/.test(t) ? [{ v: num(total[1]) }] : [];
    return numbers(t, KW, ...PLAUSIBLE.power);
  });
  spec('topspeed', /\b(?:top|maximum|max) speed\b/i, (t) => {
    const m = /\b(?:top|maximum|max) speed (?:of |is |reaches |reaching |limited to |at |stands at )*(?:up to )?(\d{2,3})(?:(?: km\/h)?(?:,| and| or) (\d{2,3}))? ?(?:km\/h|kph|kilometers per hour)/i.exec(t) ?? /(\d{3}) ?(?:km\/h|kph) (?:top|maximum) speed/i.exec(t);
    return m ? m.slice(1).filter(Boolean).map((n) => ({ v: num(n) })).filter(({ v }) => v >= 90 && v <= 400) : [];
  });
  spec('accel', /\b0(?: km\/h)?(?: to |[-–])100[ -]?(?:km\/h|kph)/i, (t) => numbers(t, SECONDS, ...PLAUSIBLE.accel));
  spec('dcfast', /\d+%.*\d+%.*\bmin(?:utes?)?\b|\bminutes?\b.*\d+%.*\d+%/i, (t) => {
    if (/\bminus \d|[-−]\d+ ?°|sub-zero|\bcold\b/i.test(t)) return [];
    const share = /(\d+)(?:%| percent)?\s?(?:to|[-–])\s?(\d+)(?:%| percent)/i.exec(t);
    return share ? numbers(t, MINUTES, 2, 90).slice(0, (t.match(/\d+(?:%| percent)?\s?(?:to|[-–])\s?\d+(?:%| percent)/gi) ?? []).length > 1 ? 1 : 9).map(({ v, at, end }) => ({ v: `${share[1]}–${share[2]}% in ${v} min`, at, end })) : [];
  });
  spec('dcpeak', /\bcharging (?:power|rate|speed)[^.]*\bkW\b/i, (t) => {
    const m = /charging (?:power|rate|speed)[^.]*?(\d[\d,]*)[ -]?kW\b/i.exec(t);
    return m && num(m[1]) >= 40 ? [{ v: num(m[1]) }] : [];
  });
  spec('energy', /kWh ?(?:per|\/) ?100/i, (t) => numbers(t, /(\d+(?:\.\d+)?)(?= ?(?:(?:and|to|or|-|–) ?\d+(?:\.\d+)? ?)?kWh ?(?:per|\/) ?100)/gi, 6, 35));
  spec('curb', /\b(?:curb|kerb) weight\b|\bweighs?\b/i, (t) => numbers(t, KG, 600, 4000));
  spec('size', /\bmm\b/, (t) => {
    const long = /([\d,]{5}) ?(?:mm|millimeters)? ?(?:in length|long)[^.]*?([\d,]{5}) ?(?:mm)? ?(?:in width|wide)[^.]*?([\d,]{5}) ?(?:mm)? ?(?:in height|tall|high)/i.exec(t)
      ?? /length[^.]*?([\d,]{5}) ?mm[^.]*?width[^.]*?([\d,]{5}) ?mm[^.]*?height[^.]*?([\d,]{5}) ?mm/i.exec(t)
      ?? /\b(\d,?\d{3}) ?(?:mm)? ?[/x×*] ?(\d,?\d{3}) ?(?:mm)? ?[/x×*] ?(\d,?\d{3})(?:-\d,?\d{3})? ?mm/i.exec(t);
    if (!long) return [];
    const [l, w, h] = long.slice(1).map(num);
    return l > 2400 && l < 6500 && w > 1400 && w < 2300 && h > 1100 && h < 2300 ? [{ v: [l, w, h].map((n) => n.toLocaleString('en-US')).join(' × ') }] : [];
  });
  spec('wheelbase', /\bwheelbase\b/i, (t) => {
    const m = /wheelbase (?:of |is |measures |measuring |at |stretche[sd] to |reaches )?(?:up to )?(\d,?\d{3}) ?mm/i.exec(t) ?? /(\d,?\d{3}) ?mm wheelbase/i.exec(t);
    return m && num(m[1]) > 1500 && num(m[1]) < 3900 ? [{ v: num(m[1]) }] : [];
  });
  spec('ground', /\bground clearance\b/i, (t) => {
    const m = /ground clearance(?: \([^)]*\))? (?:of |is |at |reaches |stands at |ranges? from )?(?:up to |a |an |the )?(\d{3}) ?(?:mm|millimet)/i.exec(t) ?? /\b(\d{3}) ?(?:mm|millimet(?:er|re)s?)(?: \([^)]*\))? (?:of |unladen |minimum |in )*ground clearance/i.exec(t);
    return m && num(m[1]) >= 80 && num(m[1]) <= 400 && !/\b(?:more|increase[sd]?|extra|raise[sd]?|adjust\w*)\b/i.test(t) ? [{ v: num(m[1]) }] : [];
  });
  const litres = (whole, place) => {
    const t = whole.replaceAll(modelKey, 'X');
    const m = new RegExp(`${LIST}[ -]?(?:liters?|litres?|L)\\b(?: of)?(?: [\\w-]+){0,2} (?:${place})`, 'i').exec(t) ?? new RegExp(`(?:${place})\\b[^,.;]{0,45}?${LIST}[ -]?(?:liters?|litres?|L)\\b`, 'i').exec(t);
    return m ? [{ v: num(m[1]) }] : [];
  };
  spec('frunk', /\b(?:frunk|front trunk)\b/i, (t) => litres(t, 'frunk|front trunk').filter(({ v }) => v >= 10 && v < 500));
  spec('trunk', /\b(?:trunk|boot|cargo|luggage)\b/i, (t) => (/\bfold(?:ed|ing)\b|\bup to\b.*\bseats\b|expand/i.test(t) ? []
    : litres(t.replace(/front trunk|frunk/gi, 'fr'), 'trunk|boot|cargo(?: space| capacity| volume)?|luggage(?: space| compartment| capacity)?').filter(({ v }) => v >= 80 && v <= 1000)));
  spec('trunkfold', /\bfold(?:ed|ing)\b|expand/i, (t) => {
    if (!/\b(?:trunk|boot|cargo|luggage|storage|seats?)\b/i.test(t)) return [];
    const found = numbers(t, LITRES, 600, 4000);
    return found.length ? [{ v: Math.max(...found.map((x) => x.v)) }] : [];
  });
  const INCH = '(\\d{1,2}(?:\\.\\d{1,2})?)[- ]?(?:inch(?:es)?|in\\b|["”″])';
  const screen = (t, what, low, high) => {
    if (/\boption(?:al)?\b/i.test(t)) return [];
    const m = new RegExp(`${INCH}(?:(?! \\d|, | and | with )[^.]){0,45}?(?:${what})`, 'i').exec(t);
    return m && num(m[1]) >= low && num(m[1]) <= high ? [{ v: num(m[1]) }] : [];
  };
  spec('driverscreen', /instrument|cluster|driver[’']?s? (?:display|screen)/i, (t) => screen(t, 'instrument|cluster|driver[’\']?s? (?:display|screen)', 4, 30));
  spec('centerscreen', /\b(?:cent(?:er|re|ral)|touchscreen|infotainment|floating)\b/i, (t) => (/\b(?:passenger|rear|second-row)\b[^,.]*touchscreen/i.test(t) && !/cent/i.test(t) ? [] : screen(t, 'cent(?:er|re|ral)|touchscreen|infotainment', 7, 50)));
  spec('tires', TIRE, (t) => {
    if (/\boption(?:al(?:ly)?)?\b/i.test(t) && !/\bstandard\b/i.test(t)) return [];
    const all = [...t.matchAll(new RegExp(TIRE, 'g'))].map((m) => `${m[1]}/${m[2]} R${m[3]}`);
    return all.length === 2 && all[0] !== all[1] && /\bfront\b/i.test(t) && /\brear\b/i.test(t) ? [{ v: `${all[0]} front, ${all[1]} rear` }] : [...new Set(all)].map((v) => ({ v }));
  });
  spec('wireless', /\bwireless\b/i, (t) => {
    if (/\boption(?:al)?\b/i.test(t)) return [];
    const m = /(\d{2,3}) ?W\b(?:(?! \d)[^.,]){0,30}wireless|wireless[^.,]{0,40}?(\d{2,3}) ?W\b/i.exec(t);
    return m && num(m[1] ?? m[2]) >= 10 && num(m[1] ?? m[2]) <= 120 ? [{ v: num(m[1] ?? m[2]) }] : /wireless(?: \w+){0,2} charg/i.test(t) ? [{ v: 'Yes' }] : [];
  });
  spec('cameras', /\bcameras?\b/i, (t) => {
    const m = /\b(\d{1,2}) (?:[\w-]+ ){0,3}cameras\b/i.exec(t);
    return m && num(m[1]) >= 2 && num(m[1]) <= 20 ? [{ v: num(m[1]) }] : [];
  });
  spec('seats', /\bseats?\b/i, (t) => {
    const heat = /\bheat(?:ed|ing)\b/i.test(t);
    const air = /\bventilat(?:ed|ion|ing)\b/i.test(t);
    return heat || air ? [{ v: heat && air ? 'Heated, ventilated' : heat ? 'Heated' : 'Ventilated' }] : [];
  });
  spec('adas', ADAS, (t) => [{ v: adasName(t) }]);
  // "Designed for Level 3" is not a car that drives at Level 3 today.
  spec('level', /\b(?:Level [234]\b\+*|L[234]\b\+*)/, (t) => {
    if (!/driv|autonom|ADAS|assist/i.test(t) || /robotaxi|\bpermit\b|\bthe (?:latter|former) (?:variant|version|trim)\b|\bas (?:L|Level )\d[^.]*\badvances?\b/i.test(t)) return [];
    const v = /\b(?:Level [234]\+*|L[234]\+*)/.exec(t)[0].replace('Level ', 'L');
    return [{ v: /^L[34]/.test(v) && /[- ]ready\b|\bdesigned for\b|\barchitecture\b/i.test(t) ? `${v}-ready` : v }];
  });
  spec('other', /\b[3-9]\d{2}[ -]?(?:V\b|volts?\b)/i, (t) => [{ v: `${/\b([3-9]\d{2})[ -]?(?:V\b|volts?\b)/i.exec(t)[1]} V` }]);

  // Equipment: "Yes" for the trims a sentence names, or for all when it names none.
  const SOME = /\b(?:optional(?:ly)?|options?|only|some|select(?:ed)?|depending|high-(?:spec|end|trim)|higher\S*|highest\S*|top(?:-\w+)?|certain|LiDAR-equipped|variants? with|(?:\d|two|three|four) (?:[\w-]+ )?(?:variants|trims|versions))\b/i;
  for (const [key, find] of Object.entries(FEATURES)) {
    const hits = about.filter((s) => find.test(s.text) && !NEGATED.test(s.text));
    if (!hits.length) continue;
    const part = [];
    let every = null;
    for (const s of hits) {
      const clause = s.text.split(/;|,? (?:while|whereas) /).find((c) => find.test(c));
      const optional = /\boption(?:al(?:ly)?|s)?\b/i.test(clause);
      const who = s.title ? null : groups(clause, trims, last);
      const all = who?.length === 1 && who[0].length === trims.length;
      if (who && !all) { for (const t of who.joined ?? who.flat()) t.cells[key] ??= { v: saysOf(key, s.text, optional), q: s.text }; part.push(s); } else if (SOME.test(clause) && !all) part.push(s);
      else every ??= { v: saysOf(key, s.text), q: s.text };
    }
    if (every && (!part.length || trims.length === 1)) {
      shared[key] = every;
      for (const t of trims) t.cells[key] ??= every;
    } else if (part.length) unclear[key] = { v: null, differs: 'on some trims', q: part[0].text };
  }

  const body = bodyType(about, modelKey);
  if (body) {
    shared.body = body;
    for (const t of trims) t.cells.body = body;
  }
  const all = [...about, ...list].map((s) => s.text);
  for (const t of trims) {
    const power = powertrain(t, all, modelKey);
    if (power) t.cells.powertype = power;
    else if (pure && KINDS.slice(0, 2).some(([, find]) => find.test(said))) unclear.powertype = { v: null, differs: KINDS[0][1].test(said) ? 'EV / REEV' : 'EV / PHEV', q: list[0].text };
  }

  const known = (t) => ['range', 'battery', 'msrp', 'promo', 'power', 'size', 'wheelbase', 'accel', 'dcfast'].filter((k) => t.cells[k] || unclear[k]).length;
  if (known(trims[0]) < 4 || !['range', 'battery'].some((k) => unclear[k] || trims.some((t) => t.cells[k]))) return null;
  const year = new RegExp(`\\b(20(?:2[4-9]|3\\d))\\b(?= (?:model|version|${car.company.split(' ').at(-1).replace(/[^\w ]/g, '.')}|${modelKey.replace(/[^\w ]/g, '.')}))`).exec(title);
  return {
    ...car,
    year: year ? { v: year[1], q: list[0].text } : { v: date.slice(0, 4), q: list[0].text, calc: 'launch year' },
    launch: { v: date.slice(0, 10), q: list[0].text, calc: 'article date' },
    trims: trims.map(({ name, yuan, kind: k, end, seats, price: key, q, cells }) => ({ name: name ?? null, yuan: yuan ?? null, kind: k, end: end ?? null, ...(seats && { seats }), ...(yuan && !cells[key] && { unpriced: { key, q } }), cells })),
    rate, shared, unclear, mixed: hybrid && pure,
  };
}

// ---- one table from many articles ----

const DAY = 864e5;
const weight = (r) => r.trims.reduce((n, t) => n + Object.keys(t.cells).length, 0) + r.trims.filter((t) => t.name).length * 12;

// Fills the gaps of one article's trims from another article about the same launch.
function fill(lead, other) {
  for (const t of lead.trims) {
    const twin = other.trims.find((o) => t.yuan && o.yuan === t.yuan && (!o.kind || !t.kind || o.kind === t.kind)) ?? (t.name && other.trims.find((o) => o.name?.toLowerCase() === t.name.toLowerCase()));
    if (twin && !t.name && twin.name) t.name = twin.name;
    for (const [k, v] of Object.entries(twin?.cells ?? {})) if (k !== 'msrp' && k !== 'promo') t.cells[k] ??= v;
    for (const [k, v] of Object.entries(other.shared)) if (!lead.unclear[k]) t.cells[k] ??= v;
  }
  for (const [k, v] of Object.entries(other.unclear)) lead.unclear[k] ??= v;
  lead.from.push(...other.from);
}

// What to call a trim whose name the article does not give: by its price.
function trimName(t, trims) {
  if (t.name) return t.name;
  const price = t.yuan ? `${t.yuan.toLocaleString('en-US')} yuan` : '';
  const kind = trims.some((o) => o.kind !== t.kind) && t.kind ? t.kind : '';
  if (!t.end && price) return `Trim at ${price}${kind ? ` (${kind})` : ''}`;
  const range = t.cells.range && trims.some((o) => o !== t && o.end === t.end) && !kind ? `${t.cells.range.v} km` : '';
  const more = [kind || range, price].filter(Boolean).join(', ');
  return `${t.end ?? 'Entry'} trim${more ? ` (${more})` : ''}`;
}

// Rows from [{ url, title, date, row }], one row for each trim. Two articles
// about the same launch count as one; the one that says more leads and the
// other fills its gaps. A later launch in the same model year replaces the
// earlier one, unless it says little.
export function specTable(read) {
  const items = [];
  for (const a of read) {
    if (!a.row?.trims) continue;
    const row = { ...structuredClone(a.row), from: [a.url] };
    // The headlines leave out the brand of this one.
    if (row.company === 'GWM' && row.model === 'H10') row.company = 'GWM Haval';
    for (const c of [row.year, row.launch, ...[row.shared, row.unclear, ...row.trims.map((t) => t.cells)].flatMap(Object.values)]) c.s = a.url;
    items.push({ row, time: Date.parse(a.date), size: weight(row) });
  }
  items.sort((x, y) => y.time - x.time);
  // An article with prices in yuan only: the rate of the article nearest in time.
  const rated = items.filter((i) => i.row.rate);
  for (const { row, time } of items) {
    const near = rated.reduce((a, b) => (!a || Math.abs(b.time - time) < Math.abs(a.time - time) ? b : a), null);
    for (const t of row.trims) {
      if (t.unpriced && near) t.cells[t.unpriced.key] ??= { v: Math.round(t.yuan / near.row.rate), q: t.unpriced.q, s: row.launch.s, calc: `${t.yuan.toLocaleString('en-US')} yuan at the rate of that week` };
    }
  }
  const cars = new Map();
  for (const item of items) {
    const key = `${item.row.company}|${item.row.model}`.toLowerCase();
    const group = cars.get(key) ?? cars.set(key, []).get(key);
    const same = group.find((g) => Math.abs(g.time - item.time) < 21 * DAY);
    if (same) {
      const [lead, other] = item.size > same.size ? [item, same] : [same, item];
      fill(lead.row, other.row);
      group[group.indexOf(same)] = lead;
    } else {
      const i = group.findIndex((g) => g.row.year.v === item.row.year.v);
      if (i < 0) group.push(item);
      else if (group[i].size < item.size * 0.6) group[i] = item;
    }
  }
  const rows = [];
  for (const { row } of [...cars.values()].flat().sort((x, y) => y.time - x.time)) {
    const names = new Set();
    row.trims.forEach((t, i) => {
      let name = trimName(t, row.trims);
      // Two trims with one name differ in drive or seats, or else in price.
      const twins = t.name ? row.trims.filter((o) => o.name === t.name) : [];
      const short = { ...POWERTRAINS, 'range extender': 'EREV' }; // As before, because the name is in saved edits.
      const differ = [new Set(twins.map((o) => o.kind)).size > 1 && short[t.kind], new Set(twins.map((o) => o.seats)).size > 1 && t.seats && `${t.seats} seats`].filter(Boolean);
      if (differ.length) name += ` (${differ.join(', ')})`;
      if (names.has(name.toLowerCase())) name += ` (${t.yuan ? `${t.yuan.toLocaleString('en-US')} yuan` : i + 1})`;
      if (names.has(name.toLowerCase())) return;
      names.add(name.toLowerCase());
      const cells = { ...row.unclear, ...t.cells };
      rows.push({ version: 'Chinese', auto: true, from: row.from, yuan: t.yuan, rate: row.rate, company: row.company, model: row.model, trim: name, year: { ...row.year }, launch: { ...row.launch }, ...Object.fromEntries(FIELD_KEYS.filter((k) => cells[k]).map((k) => [k, { ...cells[k] }])) });
    });
  }
  return rows;
}
