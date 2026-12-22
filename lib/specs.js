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
const OTHER_CAR = /\b(?:predecessor|previous(?:ly)?|outgoing|compared (?:with|to)|than the|pre-?sales?|earlier|last (?:year|month)|rivals?|competes?|competitors?|competing|versus|originally|used to|sibling|respective(?!ly)|old(?:er)? (?:model|version)|current model|existing|first launched|was launched|went on sale|existing|standard-wheelbase|Model [3Y]|in Europe|WLTP|deliver(?:ed|ies)|sold)\b/i;
const CHANGE = /(?:\b(?:by|up|increase of|increased by|adds?|additional|another|extra|gain of|improvement of|down|recover|replenish|add)\s(?:about |around |up to |over |to )?)$/i;

function sentences(title, text) {
  const out = [{ text: tidy(title), title: true }];
  for (const line of text.split('\n')) {
    // Links to other articles and sales tables follow the article itself.
    if (/ - CnEVPost$|\bMonthly (?:Deliveries|Sales)\b.*\d{4}/.test(line)) break;
    if (line.length < 25 || line.includes(' | ') || /^\{|Credit:/.test(line)) continue;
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
    if (n >= low && n <= high) out.push({ n, at: m.index, end: m.index + m[0].length });
  }
  return out;
}
const spread = (list) => {
  const all = list.map((x) => x.n ?? x);
  const v = Math.min(...all);
  const to = Math.max(...all);
  return to > v ? { v, to } : { v };
};
// "530 km and 702 km" and "530 km, 702 km": the unit is often written once.
const LIST = '(\\d[\\d,]*(?:\\.\\d+)?)';
const withUnit = (unit) => new RegExp(`${LIST}(?=(?:(?:,| and| or| to|–|-| /)+ ?\\d[\\d,.]*)*[ -]?(?:${unit})(?![\\w/]))`, 'gi');
const KM = withUnit('km|kilometers|kilometres');
const KWH = withUnit('kWh');
const KW = withUnit('kW|kilowatts');
const SECONDS = withUnit('seconds?|s');
const LITRES = withUnit('liters?|litres?|L');

const FEATURES = {
  lidar: /\bLiDARs?\b/i, fridge: /\b(?:refrigerator|fridge|cooler box)\b/i, massage: /\bmassag(?:e|ing)\b/i, tpms: /\bti?y?re[- ]pressure\b/i,
  parking: /\b(?:automated|automatic|auto|intelligent|smart|memory|assisted|remote(?:-controlled)?) parking\b|\bparking assist|\bself-park|parking-space-to-parking-space|\bparking-to-parking/i, valet: /\bvalet\b/i,
};
const ADAS = /God[’']s Eye(?: \d(?:\.\d)?)?(?: [ABC]\b)?|(?:Huawei[’']?s? )?(?:Qiankun )?ADS \d(?:\.\d)?(?: (?:Pro|Max|Ultra|SE))?|G-ASD(?: H\d)?|IM AD(?: [A-Z][a-z]+)?|(?:Tsinghua|Momenta) R\d|Falcon \d+\+?|XNGP|Nio World Model|Coffee Pilot(?: \w+)?|HSD/;
const PARTLY = /\b(?:top(?:-\w+)?|high(?:er|est)\S*|optional(?:ly)?|options?|only|some|select(?:ed)?|\d (?:variants|trims|versions)|(?:two|three|four) \S*(?:variants|trims|versions)|LiDAR-equipped (?:variants|trims|versions)|(?:Pro|Max|Ultra|Plus) (?:trim|variant|version)s?|variants? with|depending)\b/i;
const FULLY = /\b(?:standard (?:on|across|for|in)|as standard|comes? standard|standard equipment|all (?:variants|trims|versions|models)|entire (?:range|lineup))\b/i;

// The specs in one launch article, or null when it holds too few to be useful.
export function readSpecs({ title, text, date }) {
  if (!isLaunch(title)) return null;
  const car = carInTitle(title);
  if (!car) return null;
  const list = sentences(title, text);
  const ownBrand = BRANDS.find((b) => b.name === car.company);
  const modelKey = car.model.split(' ').find((w) => /\d/.test(w)) ?? car.model.split(' ')[0];
  const mentions = text.split(modelKey).length - 1;
  if (mentions < 2) return null;
  if (!/\bkWh\b/i.test(text) || !/\bCLTC\b|electric range|battery range|range of/i.test(text)) return null;
  const about = list.filter(({ text: t, title: first }) => first || (!OTHER_CAR.test(t) && !BRANDS.some((b) => {
    const m = b.find.exec(t);
    return m && b.name !== car.company && !ownBrand.find.test(m[0]) && !/^(?:Volkswagen|Mini|212|Smart|BYD|Geely|Changan|Dongfeng|Chery|GWM|BAIC|Nio|Seres|JAC|GAC Aion)$/.test(b.name);
  })));
  const cells = {};
  const put = (key, sentence, value) => {
    if (cells[key] || value == null || value.v == null || Number.isNaN(value.v)) return;
    cells[key] = { ...value, q: sentence.text };
  };
  const scan = (key, test, read) => {
    for (const s of about) {
      if (cells[key]) return;
      if (test.test(s.text)) put(key, s, read(s.text, s));
    }
  };

  // Range on the battery alone. A hybrid's combined range is something else.
  const said = about.map((x) => x.text).join(' ');
  const HYBRID = /\b(?:EREVs?|extended-range|range[- ]extend(?:er|ed)|plug-in hybrid|PHEVs?|DM-i|EM-i|EM-P|EHD|C-DM|DM-p)\b/i;
  const hybrid = HYBRID.test(title) || said.split(new RegExp(HYBRID, 'gi')).length > 2
    || /\b\d\.\d[- ]?(?:T|L|liters?|litres?|TD)\b[^.]{0,60}\bengine|\bfuel tank\b/i.test(said);
  const kind = !hybrid ? 'electric' : /\b(?:EREV|extended-range|range[- ]extend(?:er|ed))\b/i.test(said) ? 'range extender' : 'plug-in hybrid';
  const pure = /\b(?:all-electric|pure[- ]electric|fully electric|BEVs?|battery[- ]electric|EV (?:version|variant)s?)(?! (?:range|driving|mode|cruising))\b/i.test(said);
  const ranges = [];
  for (const s of about) {
    const t = s.text;
    if (!/\brange|CLTC/i.test(t) || /\b(?:charg\w+ (?:for|in|adds?)|in (?:just )?\d+ minutes|NEDC|EPA|wading|km\/h.*range-topping)\b/i.test(t)) continue;
    const found = numbers(t, KM, 60, 1150).filter(({ at, end }) => {
      const clause = t.slice(Math.max(0, t.slice(0, at).search(/[^,;(]*$/) - 0), end + 45);
      const near = t.slice(Math.max(0, at - 70), end + 25);
      if (/km\/h|per 100|kilometers? per hour/i.test(t.slice(at, end + 10))) return false;
      if (/\b(?:combined|comprehensive|total|overall|full-tank|petrol|gasoline)\b/i.test(hybrid ? `${near} ${clause}` : '')) return false;
      return !hybrid || /\b(?:electric|battery|EV|pure|CLTC)\b/i.test(t);
    });
    if (found.length) ranges.push({ s, ...spread(found) });
  }
  // Each version of the car can have its own sentence, so take them together.
  const together = (key, items, most) => {
    if (!items.length) return;
    const low = items.reduce((a, b) => (b.v < a.v ? b : a));
    const high = items.reduce((a, b) => ((b.to ?? b.v) > (a.to ?? a.v) ? b : a));
    const top = high.to ?? high.v;
    if (top > low.v * most) return put(key, high.s, high.to ? { v: high.v, to: high.to } : { v: high.v });
    put(key, low.s, { v: low.v, ...(top > low.v && { to: top }), ...(high.s !== low.s && top > (low.to ?? low.v) && { more: [{ q: high.s.text }] }) });
  };
  together('range', ranges, hybrid && pure ? 8 : hybrid ? 3 : 2.2);
  together('battery', about.filter((s) => /\b(?:batter(?:y|ies)|packs?)\b/i.test(s.text) && /kWh/i.test(s.text))
    .map((s) => ({ s, found: numbers(s.text.replace(/kWh (?:per|\/) ?100|kWh\/100/gi, 'xx'), KWH, 8, 180) })).filter((x) => x.found.length)
    .map((x) => ({ s: x.s, ...spread(x.found) })), hybrid && pure ? 8 : hybrid ? 4 : 2.6);

  // Prices. "129,800 yuan ($19,340)" or "129,800 yuan (19,340 USD)".
  const pairs = (t) => [...t.matchAll(/([\d,]{5,9})(?:\s?[–-]\s?[\d,]{5,9})?\s*(?:yuan|RMB)\s*\((?:about |around |approximately )?(?:\$\s?([\d,]{4,8})|([\d,]{4,8})(?:\s?[–-]\s?[\d,]{4,8})?\s*USD)/gi)].map((m) => ({ yuan: num(m[1]), usd: num(m[2] ?? m[3]) })).filter((p) => p.yuan >= 25000 && p.yuan / p.usd > 5.5 && p.yuan / p.usd < 8);
  const every = list.flatMap((s) => pairs(s.text));
  const rate = every.length ? every[0].yuan / every[0].usd : null;
  const PROMO = /\b(?:limited-time|promotional|trade-in|replacement|introductory|discount\w*|limited time|incentives?|launch (?:offer|discount)|subsid\w+|early[- ]bird)\b/i;
  const notPrice = /\b(?:BaaS|battery[- ](?:rental|as-a-service|leas\w+)|deposit|worth|valued|voucher|package|options? (?:cost|price)|upgrade)\b/i;
  // "20,000 yuan lower" and "a subsidy of 10,000 yuan" are not prices.
  const bare = (t) => t.replace(/[\d,]+ (?:yuan|RMB)(?: \([^)]*\))? (?:lower|higher|less|more|below|above|cheaper|discount|subsid\w+|reduction|off|voucher|cash)\b/gi, '').replace(/\b(?:discount|reduction|subsid\w+|savings?|cut|lowered|increased?|reduced|down|up|rose|fell|worth|drop)\w*(?: \w+){0,3} (?:of|by) (?:up to |about )?[\d,]+ (?:yuan|RMB)(?: \([^)]*\))?/gi, '');
  const lowest = (full) => {
    const t = bare(full);
    const p = pairs(t).sort((a, b) => a.usd - b.usd)[0];
    // Another price in the sentence, given in yuan only, can be lower.
    const yuan = [...t.matchAll(/([\d,]{6,9}) (?:yuan|RMB)/g)].map((m) => num(m[1])).filter((y) => y >= 25000);
    const least = Math.min(...yuan);
    if (p && !(least < p.yuan)) return { v: p.usd };
    if (!rate || !yuan.length) return null;
    return { v: Math.round(least / rate), calc: `${least.toLocaleString('en-US')} yuan at the article's rate` };
  };
  const offer = (key, s, value) => { if (value && !(cells[key]?.v <= value.v)) cells[key] = { ...value, q: s.text }; };
  // The headline's price is the lowest one: far from it is another car's price.
  const headline = /(?:\$([\d,]{5,7})|([\d,]{5,7}) USD)/.exec(title);
  const lede = about.slice(1, 8).filter((s) => /\bpric|\bstart/i.test(s.text) && !notPrice.test(s.text)).map((s) => pairs(bare(s.text)).map((p) => p.usd)).find((l) => l.length);
  const entry = headline ? num(headline[1] ?? headline[2]) : lede ? Math.min(...lede) : null;
  const likely = (value, high, low = 0.88) => value && (!entry || (value.v > entry * low && value.v < entry * high));
  for (const s of about) {
    const t = s.text;
    if (s.title || !/\bpric|\bstart|\bcosts?\b|\bMSRP\b|yuan \(/i.test(t) || notPrice.test(t)) continue;
    const promo = PROMO.test(t);
    // "List prices from A, limited-time prices from B" holds both.
    const parts = promo ? t.split(/(?=\b(?:while |with |and )?(?:a |its |the )?(?:limited-time|promotional|trade-in)\b)/i) : [t];
    if (promo && parts.length === 2 && !PROMO.test(parts[0]) && lowest(parts[0]) && lowest(parts[1])) {
      if (likely(lowest(parts[0]), 1.4, 0.97)) offer('msrp', s, { ...lowest(parts[0]), from: true });
      if (likely(lowest(parts[1]), 1.1)) offer('promo', s, { ...lowest(parts[1]), from: true, ...(/trade-in|replacement/i.test(parts[1]) && { note: 'trade-in' }) });
    } else if (likely(lowest(t), promo ? 1.1 : 1.4, promo ? 0.88 : 0.97)) offer(promo ? 'promo' : 'msrp', s, { ...lowest(t), from: true, ...(promo && /trade-in|replacement/i.test(t) && { note: 'trade-in' }) });
  }
  // A discount this large is another car's price.
  if (cells.promo && cells.msrp && cells.promo.v < cells.msrp.v * 0.7) { delete cells.promo; delete cells.msrp; }
  if (cells.promo && cells.msrp && cells.promo.v >= cells.msrp.v) delete cells.promo;
  if (!cells.msrp && !cells.promo) {
    if (headline) put('msrp', list[0], { v: entry, from: true });
  }

  const outputs = [];
  for (const s of about) {
    const t = s.text;
    if (!/\bkW\b/.test(t) || !/\b(?:motors?|power|output|powertrain)\b/i.test(t) || /\b(?:charging|charger|discharge|V2L|vehicle-to-load|external|supercharg\w+)\b/i.test(t)) continue;
    const total = [...t.matchAll(/\b(?:combined|total|system(?:'s)? (?:combined )?(?:output|power))\b[^.]*?(\d[\d,]*(?:\.\d+)?)[ -]?kW\b/gi)].at(-1);
    const split = /\b(?:front|rear)\b(?!-wheel|-mounted| axle)/i.test(t);
    const engine = /\bengine\b|turbo|\b(?:generator|range extender)\b/i.test(t);
    if (total && (split || engine)) outputs.push({ s, sum: true, v: num(total[1]) });
    else if (!split && !engine) {
      const found = numbers(t, KW, 30, 1500);
      if (found.length) outputs.push({ s, sum: Boolean(total), ...spread(found) });
    }
  }
  const single = outputs.some((o) => o.sum) && !/\b(?:single-motor|rear-wheel-drive|RWD)\b/i.test(said);
  together('power', single ? outputs.filter((o) => o.sum) : outputs, 5);
  scan('accel', /\b0(?: km\/h)?(?: to |[-–])100[ -]?(?:km\/h|kph)/i, (t) => {
    const found = numbers(t, SECONDS, 1.5, 20);
    return found.length ? spread(found) : null;
  });
  scan('dcfast', /\d+%.*\d+%.*\bminutes?\b|\bminutes?\b.*\d+%.*\d+%/i, (t) => {
    const share = /(\d+)(?:%| percent)?\s?(?:to|[-–])\s?(\d+)(?:%| percent)/i.exec(t);
    const found = numbers(t, withUnit('minutes?|min'), 2, 90);
    if (!share || !found.length) return null;
    const { v, to } = spread(found);
    return { v: `${share[1]}–${share[2]}% in ${to ? `${v}–${to}` : v} min` };
  });
  scan('dcpeak', /\b(?:peak|maximum|max)\b[^.]*\bcharging (?:power|rate|speed)[^.]*\bkW\b|charging (?:power|rate) of [^.]*\bkW\b/i, (t) => {
    const m = /charging (?:power|rate|speed)[^.]*?(\d[\d,]*)[ -]?kW\b/i.exec(t);
    return m && num(m[1]) >= 40 ? { v: num(m[1]) } : null;
  });
  scan('energy', /kWh ?(?:per|\/) ?100/i, (t) => {
    const found = numbers(t, /(\d+(?:\.\d+)?)(?= ?(?:(?:and|to|or|-|–) ?\d+(?:\.\d+)? ?)?kWh ?(?:per|\/) ?100)/gi, 6, 35);
    return found.length ? spread(found) : null;
  });
  scan('curb', /\b(?:curb|kerb) weight\b|\bweighs\b/i, (t) => {
    const found = numbers(t, withUnit('kg|kilograms'), 600, 4000);
    return found.length ? spread(found) : null;
  });
  scan('size', /\bmm\b/, (t) => {
    const long = /([\d,]{5}) ?(?:mm|millimeters)? ?(?:in length|long)[^.]*?([\d,]{5}) ?(?:mm)? ?(?:in width|wide)[^.]*?([\d,]{5}) ?(?:mm)? ?(?:in height|tall|high)/i.exec(t)
      ?? /length[^.]*?([\d,]{5}) ?mm[^.]*?width[^.]*?([\d,]{5}) ?mm[^.]*?height[^.]*?([\d,]{5}) ?mm/i.exec(t)
      ?? /\b(\d,?\d{3}) ?(?:mm)? ?[\/x×*] ?(\d,?\d{3}) ?(?:mm)? ?[\/x×*] ?(\d,?\d{3})(?:-\d,?\d{3})? ?mm/i.exec(t);
    if (!long) return null;
    const [l, w, h] = long.slice(1).map(num);
    return l > 2400 && l < 6500 && w > 1400 && w < 2300 && h > 1100 && h < 2300 ? { v: [l, w, h].map((n) => n.toLocaleString('en-US')).join(' × ') } : null;
  });
  scan('wheelbase', /\bwheelbase\b/i, (t) => {
    const m = /wheelbase (?:of |is |measures |measuring |at |stretche[sd] to |reaches )?(?:up to )?(\d,?\d{3}) ?mm/i.exec(t) ?? /(\d,?\d{3}) ?mm wheelbase/i.exec(t);
    return m && num(m[1]) > 1500 && num(m[1]) < 3900 ? { v: num(m[1]) } : null;
  });
  const litres = (whole, place) => {
    const t = whole.replaceAll(modelKey, 'X');
    const m = new RegExp(`${LIST}[ -]?(?:liters?|litres?|L)\\b(?: of)?(?: [\\w-]+){0,2} (?:${place})`, 'i').exec(t) ?? new RegExp(`(?:${place})\\b[^,.;]{0,45}?${LIST}[ -]?(?:liters?|litres?|L)\\b`, 'i').exec(t);
    return m ? { v: num(m[1]) } : null;
  };
  scan('frunk', /\b(?:frunk|front trunk)\b/i, (t) => { const x = litres(t, 'frunk|front trunk'); return x && x.v >= 10 && x.v < 500 ? x : null; });
  scan('trunk', /\b(?:trunk|boot|cargo|luggage)\b/i, (t) => {
    if (/\bfold(?:ed|ing)\b|\bup to\b.*\bseats\b|expand/i.test(t)) return null;
    const x = litres(t.replace(/front trunk|frunk/gi, 'fr'), 'trunk|boot|cargo(?: space| capacity| volume)?|luggage(?: space| compartment| capacity)?');
    return x && x.v >= 80 && x.v <= 1000 ? x : null;
  });
  scan('trunkfold', /\bfold(?:ed|ing)\b|expand/i, (t) => {
    if (!/\b(?:trunk|boot|cargo|luggage|storage|seats?)\b/i.test(t)) return null;
    const found = numbers(t, LITRES, 600, 4000);
    return found.length ? { v: Math.max(...found.map((x) => x.n)) } : null;
  });

  for (const [key, find] of Object.entries(FEATURES)) {
    const said = about.filter((s) => find.test(s.text) && !/\b(?:without|no|not|lacks?|unavailable|future|upcoming|plans?|later)\b/i.test(s.text));
    if (!said.length) continue;
    const full = said.find((s) => FULLY.test(s.text) && !PARTLY.test(s.text));
    const part = said.find((s) => PARTLY.test(s.text));
    put(key, full ?? part ?? said[0], { v: full || !part ? 'Yes' : 'Some trims' });
  }
  scan('seats', /\bseats?\b/i, (t) => {
    const heat = /\bheat(?:ed|ing)\b/i.test(t);
    const air = /\bventilat(?:ed|ion|ing)\b/i.test(t);
    return heat || air ? { v: heat && air ? 'Heated, ventilated' : heat ? 'Heated' : 'Ventilated' } : null;
  });
  scan('adas', ADAS, (t) => ({ v: tidy(ADAS.exec(t)[0]).replace(/’/g, "'").replace(/^Huawei(?:'s)? /, '').replace(/^ADS/, 'Qiankun ADS') }));
  scan('level', /\b(?:Level [234]\b\+*|L[234]\b\+*)/, (t, s) => (/driv|autonom|ADAS|assist/i.test(t) && !s.title ? { v: tidy(/\b(?:Level [234]\+*|L[234]\+*)/.exec(t)[0].replace('Level ', 'L')) } : null));
  scan('other', /\b\d{3}[ -]?(?:V\b|volts?\b)/i, (t) => { const m = /\b([3-9]\d{2})[ -]?(?:V\b|volts?\b)/i.exec(t); return m ? { v: `${m[1]} V` } : null; });

  const useful = ['range', 'battery', 'msrp', 'promo', 'power', 'size', 'wheelbase', 'accel', 'dcfast'].filter((k) => cells[k]).length;
  if (useful < 4 || !cells.range && !cells.battery) return null;
  const year = new RegExp(`\\b(20(?:2[4-9]|3\\d))\\b(?= (?:model|version|${car.company.split(' ').at(-1).replace(/[^\w ]/g, '.')}|${modelKey.replace(/[^\w ]/g, '.')}))`).exec(`${title} ${car.model}`);
  const day = date.slice(0, 10);
  cells.year = year ? { v: year[1], q: list[0].text } : { v: day.slice(0, 4), q: list[0].text, calc: 'launch year' };
  cells.launch = { v: day, q: list[0].text, calc: 'article date' };
  return { version: 'Chinese', auto: true, ...car, trim: `All trims (${pure && hybrid ? `electric and ${kind}` : kind})`, ...cells };
}

// ---- one table from many articles ----

const carKey = (r) => `${r.company}|${r.model}`.toLowerCase().replace(/\s+/g, ' ');
const DAY = 864e5;

// Two articles may each cover other versions of the car.
function widen(row, b, key) {
  const a = row[key];
  if (!a || !b || a === b) return;
  const low = Math.min(a.v, b.v);
  const high = Math.max(a.to ?? a.v, b.to ?? b.v);
  if ((low < a.v * 0.99 || high > (a.to ?? a.v) * 1.01) && high < low * 3) row[key] = { ...a, v: low, to: high, more: [...(a.more ?? []), { q: b.q, s: b.s }] };
}

// Rows from [{ url, title, date, row }], one for each launch article read. Two articles about the same launch make one
// row; the one that says more leads and the other fills its gaps. A later
// launch in the same model year replaces the earlier row, unless it says little.
export function specTable(read) {
  const rows = [];
  for (const a of read) {
    if (!a.row) continue;
    const row = structuredClone(a.row);
    for (const c of Object.values(row)) if (c?.q) for (const x of [c, ...(c.more ?? [])]) x.s = a.url;
    rows.push({ row, time: Date.parse(a.date), size: Object.keys(row).length });
  }
  rows.sort((x, y) => y.time - x.time);
  const cars = new Map();
  for (const item of rows) {
    const key = carKey(item.row);
    const group = cars.get(key) ?? cars.set(key, []).get(key);
    const same = group.find((g) => Math.abs(g.time - item.time) < 21 * DAY);
    if (same) {
      const [lead, other] = item.size > same.size ? [item, same] : [same, item];
      const prices = lead.row.msrp || lead.row.promo;
      for (const [k, v] of Object.entries(other.row)) if (!lead.row[k] && !(prices && (k === 'msrp' || k === 'promo'))) lead.row[k] = v;
      for (const k of ['range', 'battery', 'power', 'accel']) widen(lead.row, other.row[k], k);
      group[group.indexOf(same)] = lead;
    } else {
      const i = group.findIndex((g) => g.row.year.v === item.row.year.v);
      if (i < 0) group.push(item);
      else if (group[i].size < item.size * 0.8) group[i] = item;
    }
  }
  return [...cars.values()].flat().sort((x, y) => y.time - x.time).map((x) => x.row);
}
