// Turns a carmaker's own specification table into the columns of the Dashboard.
// The tables are in Chinese: each line has a label and one value for each trim,
// where ● is standard, ○ is optional and - is not available.

const NUMBER = /\d+(?:\.\d+)?/;
const number = (v) => (NUMBER.test(v) ? Number(NUMBER.exec(String(v).replace(/(\d),(?=\d{3})/g, '$1'))[0]) : null);
const has = (v) => /^●/.test(v) || (/\d/.test(v) && !/^[○-]/.test(v)) || /^(?!.*(?:无|不))[\u4e00-\u9fff]/.test(v);
const optional = (v) => /^○/.test(v);
const absent = (v) => v === '-' || v === '无';

// A line that sells several things together says nothing about one of them.
const isPackage = (label) => /套装|套件|[^线]包$|包[（(：:]|升级包|礼包|选装/.test(label) || label.length > 34;

const inches = (text) => {
  const m = /(\d+(?:\.\d+)?)\s*(?:英寸|吋|寸)/.exec(text);
  return m ? Number(m[1]) : null;
};
const three = (n) => n.toLocaleString('en-US');
const list = (words) => words.join(', ');
const quote = (label, value) => `${label}: ${value}`.replace(/\s+/g, ' ').slice(0, 160);

// The first line that a pattern finds, with a value that counts.
function first(lines, patterns, read, [low, high] = [0, Infinity]) {
  for (const find of patterns) {
    for (const [, label, value] of lines) {
      if (!find.test(label) || absent(value) || value === '' || optional(value)) continue;
      const read1 = read(value, label);
      const v = Array.isArray(read1) ? read1.reduce((a, b) => a + b, 0) : read1;
      if (v != null && v >= low && v <= high) return { v, q: quote(label, value), ...(Array.isArray(read1) && { calc: read1.join(' + ') }) };
    }
  }
  return null;
}

// Equipment over several lines: which parts are standard, optional or missing.
function equipment(lines, find, part) {
  const [yes, maybe, no] = [new Map(), new Map(), []];
  for (const [group, label, value] of lines) {
    if (!find.test(label) || isPackage(label)) continue;
    if (has(value) || optional(value)) for (const p of part(label, value, group)) (optional(value) ? maybe : yes).set(p, yes.get(p) ?? quote(label, value));
    else if (absent(value)) no.push(quote(label, value));
  }
  return { yes: [...yes.keys()], maybe: [...maybe.keys()].filter((p) => !yes.has(p)), q: [...yes.values(), ...maybe.values()].filter((q, i, all) => all.indexOf(q) === i).slice(0, 3).join('; '), no };
}
function saying({ yes, maybe, q, no }, order) {
  const sorted = (l) => list(l.filter(Boolean).sort((a, b) => order.indexOf(a) - order.indexOf(b)));
  const about = (l) => (sorted(l) ? ` (${sorted(l)})` : '');
  if (yes.length) return { v: `Yes${about(yes)}`, q };
  if (maybe.length) return { v: `Optional${about(maybe)}`, q };
  return no.length ? { v: 'No', q: no.slice(0, 2).join('; ') } : null;
}

const SEATS = ['front', 'driver', 'passenger', 'rear', 'second row', 'third row'];
function seatOf(label) {
  if (/主\/?副驾|前排|一排/.test(label)) return 'front';
  if (/主驾/.test(label)) return 'driver';
  if (/副驾/.test(label)) return 'passenger';
  if (/[二中]排/.test(label)) return 'second row';
  if (/三排/.test(label)) return 'third row';
  if (/后排|VIP/.test(label)) return 'rear';
  return '';
}
// Driver and passenger together are the front; the more general word is enough.
const merged = (parts) => {
  const set = new Set(parts);
  if (set.has('driver') && set.has('passenger')) set.add('front');
  if (set.has('front')) { set.delete('driver'); set.delete('passenger'); }
  if (set.size > 1) set.delete('');
  return [...set];
};

function seats(all) {
  // "Front seat functions: heating, ventilation" is a line for each of them.
  const lines = all.flatMap(([g, label, value]) => (/座椅功能/.test(label) ? ['加热', '通风'].map((what) => [g, `${label}${what}`, new RegExp(`○\\s*${what}`).test(value) ? '○' : value.includes(what) ? '●' : '-']) : [[g, label, value]]));
  const find = (what) => new RegExp(`座[椅垫].*${what}|${what}.*座椅`);
  const part = (what) => (label, value, group) => (/加热|通风/.test(value) && !value.includes(what) ? [] : (/仅主驾/.test(value) ? ['driver'] : /[前后一二三]排/.test(value) ? value.split(/[+/、]/).map(seatOf).filter(Boolean) : [seatOf(label) || seatOf(group)]));
  const heat = equipment(lines, find('加热'), part('加热'));
  const air = equipment(lines, find('通风'), part('通风'));
  if (![heat, air].some((x) => x.yes.length || x.maybe.length || x.no.length)) return null;
  const words = [];
  for (const [state, extra] of [['yes', ''], ['maybe', 'optional ']]) {
    const [h, a] = [merged(heat[state]), merged(air[state])];
    const both = h.filter((p) => a.includes(p));
    const say = (l, word) => l.length && words.push(`${extra}${word}${list(l.filter(Boolean)) ? ` (${list(l.sort((x, y) => SEATS.indexOf(x) - SEATS.indexOf(y)))})` : ''}`);
    say(both, 'heated and ventilated');
    say(h.filter((p) => !both.includes(p)), 'heated');
    say(a.filter((p) => !both.includes(p)), 'ventilated');
  }
  const text = words.join('; ');
  return { v: text ? text[0].toUpperCase() + text.slice(1) : 'No', q: text ? [heat.q, air.q].filter((q, i, all) => q && all.indexOf(q) === i).join('; ') : [...heat.no, ...air.no].slice(0, 2).join('; ') };
}

function massage(lines) {
  const found = equipment(lines, /按摩/, (label, _, group) => [seatOf(label) || seatOf(group)]);
  return saying({ ...found, yes: merged(found.yes), maybe: merged(found.maybe).filter((p) => !merged(found.yes).includes(p)) }, SEATS);
}

function bodyOf(lines) {
  for (const [, label, value] of lines) {
    const type = /^(?:车身结构|车身形式|级别)$/.test(label) && [['SUV', /SUV/], ['MPV', /MPV/], ['Sedan', /三厢/], ['Hatchback', /两厢/]].find(([, find]) => find.test(value));
    if (type) return { v: type[0], q: quote(label, value) };
  }
  return null;
}

// Without load. A height that moves, or that hangs on the wheels, is a span.
function ground(lines) {
  for (const [, label, value] of lines) {
    if (!/离地(?:间隙|间距)/.test(label) || /电池包/.test(label) || absent(value)) continue;
    const empty = /(\d{3})\s*[（(]\s*空载|空载\s*(\d{3})/.exec(value);
    if (empty) return { v: Number(empty[1] ?? empty[2]), q: quote(label, value) };
    const all = (value.replace(/[（(]\s*满载[^）)]*[）)]/g, '').replace(/(\d{3})\s*\+\s*(\d{2})(?!\d)/, (_, a, b) => `空簧 ${a} ${Number(a) + Number(b)}`).match(/\d{3}/g) ?? []).map(Number).filter((n) => n >= 80 && n <= 400);
    if (!all.length) continue;
    const [low, high] = [Math.min(...all), Math.max(...all)];
    const why = /轮毂/.test(value) ? 'depends on the wheels' : 'depends on the suspension';
    return { v: low === high ? low : `${low}–${high} (${why})`, q: quote(label, value) };
  }
  return null;
}

// What the cells are made of. A Blade or Shenxing battery is always LFP.
const CHEMISTRIES = [['LFP', /磷酸铁/], ['NMC (ternary)', /三元/], ['Semi-solid-state', /半固态|固液/], ['Sodium-ion', /钠离子/]];
const LFP_NAMES = [["BYD's Blade battery is LFP", /刀片电池/], ["CATL's Shenxing battery is LFP", /神行/]];
// Who makes the battery: companies, not a carmaker's own name for its battery.
// The joint ventures come before the companies in them.
const CELL_MAKERS = [
  ['CATL–Geely joint venture', /时代吉利/], ['CATL–Changan joint venture', /时代长安/], ['SAIC–QingTao joint venture', /上汽清陶/], ['REPT–SAIC joint venture', /瑞浦赛克/],
  ['CATL', /宁德/], ['FinDreams (BYD)', /弗迪/], ['CALB', /中创新航/], ['Gotion', /国轩/], ['EVE Energy', /亿纬/], ['Sunwoda', /欣旺达/], ['SVOLT', /蜂巢/], ['REPT Battero', /瑞浦兰[均钧]/], ['QingTao', /清陶/],
  ['Greater Bay / Inpow (GAC)', /巨湾因湃/], ['Inpow (GAC)', /因湃/], ['Quzhou Jidian', /衢州极电/], ['Jiyao Tongxing (Geely)', /吉曜通行/], ['Deyi Energy', /得壹/],
];
const MAKER_NAMES = [['FinDreams (BYD)', "the Blade battery is made by BYD's FinDreams", /刀片电池/], ['CATL', 'Shenxing, Freevoy, Qilin and Choco-Swap are CATL batteries', /神行|骁遥|麒麟|巧克力换电/]];
const BATTERY_LINE = /^(?:动力)?电池(?:类型|种类|品牌|形式|技术|特有技术|系统|组)$|^电芯(?:品牌|厂家|类型)$/;
const BATTERY_ITEM = /刀片电池$|^宁德时代(?:巧克力换电)?(?:电池|电芯)$/;

function batteryPart(lines, kinds, names) {
  const read = (text) => {
    let left = text;
    const found = [];
    for (const [v, find] of kinds) if (find.test(left)) { found.push([left.search(find), v]); left = left.replace(find, (m) => ' '.repeat(m.length)); }
    return found.sort((a, b) => a[0] - b[0]).map(([, v]) => v);
  };
  let named = null;
  for (const [, label, value] of lines) {
    const item = BATTERY_ITEM.test(label) && label.length < 16 && /^●/.test(value);
    if (!item && (!BATTERY_LINE.test(label) || absent(value))) continue;
    const text = item ? label : value;
    // "● CALB ○ CATL" and "LFP, NMC with the optional 75.4 kWh".
    const [standard, ...options] = text.split(/○|[，,]?选装/);
    const [yes, maybe] = [read(standard), read(options.join(' '))].map((l, i, all) => (i ? l.filter((v) => !all[0].includes(v)) : l));
    if (yes.length || maybe.length) {
      const v = [yes.join(/锂\s*\+/.test(standard) ? ' and ' : ' or '), maybe.length && `optional ${maybe.join(' or ')}`].filter(Boolean).join('; ').replace(/^o/, 'O');
      return { v, q: quote(label, value) };
    }
    const known = names.find((n) => n.at(-1).test(text));
    if (known) named ??= { v: known.length > 2 ? known[0] : 'LFP', q: quote(label, value), calc: known.at(-2) };
  }
  return named;
}

// "131+200" or "前180/后245": the motors of one car.
function power(value, label) {
  // "front: 160 / rear: 227", "front: - / rear: 227", "front 123 rear 230".
  const sides = [...value.replace(/^●\s*/, '').matchAll(/[前后]\s*[：:]?\s*(\d+(?:\.\d+)?)/g)].map((m) => Number(m[1]));
  if (/^●?\s*[前后]/.test(value) && sides.length) return sides.length > 1 ? sides : sides[0];
  // Two numbers for the car do not say which one is meant.
  if (/^\d{3}\/\d{3}$/.test(value) && !/扭矩/.test(label)) return null;
  const n = /^●?前?\d+(?:\.\d+)?\s*[+/]\s*后?\d/.test(value) ? value.match(/\d+(?:\.\d+)?/g).slice(0, 2).map(Number) : null;
  return n && (value.includes('+') || value.includes('后')) ? n : number(value);
}

// One line for the front motor and one for the rear.
function motors(lines) {
  const found = ['前', '后'].map((side) => first(lines, [new RegExp(`^${side}电机(?:最大|峰值)功率`)], number, [30, 1000])).filter(Boolean);
  if (found.length < 2) return found[0] ?? null;
  return { v: found[0].v + found[1].v, q: found.map((c) => c.q).join('; '), calc: found.map((c) => c.v).join(' + ') };
}

function screen(lines, find) {
  for (const [, label, value] of lines) {
    if (!find.test(label) || absent(value) || optional(value) || isPackage(label) || /物理按键|支架|HUD|^(?!.*(?:中控|高清)娱乐屏).*娱乐|^(?!.*中控副驾).*副驾|后排|后舱|二排/.test(label)) continue;
    const v = inches(value) ?? inches(label) ?? (/英寸/.test(label) ? number(value) : null);
    if (v) return { v, q: quote(label, value) };
  }
  return null;
}

function hud(lines) {
  let no = null;
  let maybe = null;
  for (const [, label, value] of lines) {
    if (!/HUD|抬头显示/i.test(label) || isPackage(label)) continue;
    if (absent(value)) { no ??= { v: 'No', q: quote(label, value) }; continue; }
    const size = inches(value) ?? inches(label);
    const kind = /AR\s*[-−—–]*\s*HUD/i.test(label + value) ? 'AR-HUD' : /W\s*-?\s*HUD/i.test(label + value) ? 'W-HUD' : '';
    const text = [size && `${size} in`, kind].filter(Boolean).join(' ');
    if (optional(value)) maybe ??= { v: `Optional${text ? `, ${text}` : ''}`, q: quote(label, value) };
    else return { v: `Yes${text ? `, ${text}` : ''}`, q: quote(label, value) };
  }
  return maybe ?? no;
}

function wireless(lines) {
  let [no, maybe] = [null, null];
  for (const [, label, value] of lines) {
    if (!/无线(?:超?快|单)?充|无线(?:风冷)?快充/.test(label) || /灯|二排|后排|副驾/.test(label) || isPackage(label)) continue;
    if (absent(value)) { no ??= { v: 'No', q: quote(label, value) }; continue; }
    const watts = Number(/(\d+)\s*w/i.exec(`${label} ${value}`)?.[1]) || (/[（(]W[）)]/i.test(label) ? number(value) : null);
    if (optional(value)) maybe ??= { v: `Optional${watts ? `, ${watts} W` : ''}`, q: quote(label, value) };
    else return { v: watts ?? 'Yes', q: quote(label, value) };
  }
  return maybe ?? no;
}

function cameras(lines) {
  const found = countCameras(lines);
  // A lower number than the surround view alone needs is not the whole count.
  return found?.v < 4 && lines.some(([, label, value]) => /(?:360|540).*(?:影像|底盘)/.test(label) && has(value)) ? null : found;
}
function countCameras(lines) {
  // "Hardware: 1 LiDAR, 11 cameras, 3 radars" on one line.
  const kit = lines.find(([, label, value]) => /硬件.*\d+个摄像头/.test(label) && has(value));
  if (kit) return { v: Number(/(\d+)个摄像头/.exec(kit[1])[1]), q: quote(kit[1], kit[2]) };
  const parts = [];
  for (const [, label, value] of lines) {
    if (!/摄像头/.test(label) || /记录|娱乐|车内|座舱|二排|后排|驾驶员|乘员|DMS|OMS|流媒体|夜视|预瞄|监测|监控|手势|升降|雷达|清洗/.test(label) || !(has(value) || /^\d/.test(value))) continue;
    const inside = [...value.matchAll(/[x×*]\s*(\d+)|(\d+)\s*(?:个|颗)|^●?\s*(\d+)(?=$|\/○)/gi)].map((m) => Number(m[1] ?? m[2] ?? m[3]));
    const named = /[x×]\s*(\d+)$/i.exec(label);
    const n = inside.length ? inside : named ? [Number(named[1])] : [];
    if (n.length) parts.push({ n, q: quote(label, value) });
    if (/^(?:高清|智能|感知|高感知|高清智能|智能驾驶)?摄像头/.test(label) && n.length) return total([parts.at(-1)]);
  }
  return parts.length ? total(parts) : null;
}
function total(parts) {
  const all = parts.flatMap((p) => p.n);
  const v = all.reduce((a, b) => a + b, 0);
  return v >= 1 && v <= 20 ? { v, q: parts.map((p) => p.q).join('; '), ...(all.length > 1 && { calc: all.join(' + ') }) } : null;
}

const PARKING = ['automatic', 'remote', 'memory', 'tap to park', 'remote straight in and out'];
const parking = (lines) => {
  const found = parkingParts(lines);
  if (!/ \(remote straight in and out\)$/.test(found?.v)) return found && { ...found, v: found.v.replace(', remote straight in and out', '') };
  return { ...found, v: 'No (only straight in and out by remote)' };
};
const parkingParts = (lines) => saying(equipment(lines, /泊车|泊入|泊出/, (label) => [/[-—]直进直出$/.test(label) ? 'remote straight in and out' : /遥控|RPA/.test(label) ? 'remote' : /记忆|HPA|HZP/.test(label) ? 'memory' : /指尖|FTA|FTP|CPA/.test(label) ? 'tap to park' : 'automatic']), PARKING);
const CAN_PARK = /自动泊车|智能泊车|融合泊车|车内泊车|辅助泊车|泊车辅助|遥控泊车|记忆泊车|指尖泊车/;
const NOT_PARKING = /雷达|制动|代客|离车|漂移|自定义|循迹|全方位|直入直出|影像|视野/;

// Whether the car watches for a tired driver. Some makers only name the system
// that watches the driver, not what it warns about.
function fatigue(lines) {
  const about = (find) => equipment(lines, find, () => ['']);
  const tired = saying(about(/疲劳/), ['']);
  if (!tired) return saying(equipment(lines, /DMS|驾驶员(?:状态)?监测/, () => ['driver monitoring']), ['driver monitoring']);
  const distracted = saying(about(/驾驶员分心/), ['']);
  return tired.v === 'Yes' && distracted?.v === 'Yes' ? { v: 'Yes (fatigue and distraction)', q: `${tired.q}; ${distracted.q}` } : tired;
}

// "- Adaptive cruise (ACC) - Automatic braking (AEB) - ..." on one line, as the
// standard pack of a car: a line for each of them.
const unpacked = (lines) => lines.flatMap(([group, label, value]) => (/标准包/.test(group) && /^-.*-/.test(label) && has(value) ? label.split('-').filter(Boolean).map((part) => [group, part, value]) : [[group, label, value]]));

// Braking by itself. The makers list low-speed and reverse braking apart, so
// without the main system the table only says that the car has those.
const BRAKES = /AEB|(?:自动|主动式?)紧急(?:制动|刹车)|(?:自动|主动)(?:刹车|制动)|低速(?:自动|倒车)?紧急制动/;
const IN_REVERSE = /R(?:A)?EB|后向|后方|倒车/;
const LOW_SPEED = /低速|LAEB|MEB|PEB|泊车/;
function braking(lines) {
  const about = (test, part = '') => saying(equipment(lines.filter(([, label]) => !/通风|转向|避撞|路面自适应|异形|GAEB|双闪|横穿|FCTB|RCTB|交叉/.test(label) && test(label)), BRAKES, () => [part]), ['']);
  const main = about((l) => !IN_REVERSE.test(l) && !LOW_SPEED.test(l));
  const reverse = about((l) => IN_REVERSE.test(l), 'in reverse');
  const low = about((l) => LOW_SPEED.test(l) && !IN_REVERSE.test(l), 'low speed');
  const works = (c) => c && c.v !== 'No';
  if (works(main)) return main.v === 'Yes' && reverse?.v.startsWith('Yes') ? { v: 'Yes (also in reverse)', q: `${main.q}; ${reverse.q}` } : main;
  return [low, reverse].find((c) => c?.v.startsWith('Yes')) ?? [low, reverse].find(works) ?? main;
}
// Warnings about a car ahead or behind in the lane, not about crossing traffic.
const warning = (lines, find) => saying(equipment(lines.filter(([, label]) => !/^PCW|横|交叉|倒车|变道/.test(label)), find, () => ['']), ['']);

// The standard tire and the optional ones. A table that only describes the
// wheels gives their diameter.
const TIRE = /(\d{3})\s*[/ ]\s*(\d{2})\s*\/?\s*Z?R\s*(\d{2})/g;
function tires(lines) {
  const found = { size: { yes: [], maybe: [] }, wheel: { yes: [], maybe: [] } };
  const quotes = { size: [], wheel: [] };
  const sides = {};
  for (const [, label, value] of lines) {
    if (!/轮胎|轮毂|轮辋|轮圈/.test(label) || /备用|套装|套件|升级包|提醒|防刮/.test(label) || label.length > 60) continue;
    for (const part of value.split(/\n|<br\s*\/?>/).map((p) => p.trim()).filter(Boolean)) {
      if (absent(part)) continue;
      const own = [...part.matchAll(TIRE)];
      const sizes = (own.length ? own : [...label.matchAll(TIRE)]).map((m) => `${m[1]}/${m[2]} R${m[3]}`);
      const rim = inches(part) ?? inches(label);
      const kind = sizes.length ? 'size' : 'wheel';
      if (!sizes.length && !(rim >= 14 && rim <= 23)) continue;
      const side = /^[●○]?\s*前(?!\/?后)/.test(part) || /^前轮/.test(label) ? 'front' : /^[●○]?\s*后/.test(part) || /^后轮/.test(label) ? 'rear' : null;
      if (/前.*后/.test(part) && sizes.length === 2) sizes.splice(0, 2, `${sizes[0]} front, ${sizes[1]} rear`);
      if (side && sizes.length === 1 && !sizes[0].includes('front') && !optional(part)) sides[side] = sizes[0];
      else found[kind][optional(part) ? 'maybe' : 'yes'].push(...(sizes.length ? sizes : [`${rim} in wheels`]));
      quotes[kind].push(quote(label, part));
    }
  }
  if (sides.front && sides.rear) found.size.yes.push(sides.front === sides.rear ? sides.front : `${sides.front} front, ${sides.rear} rear`);
  const rims = (l) => [...new Set(l)];
  const kind = found.size.yes.length ? 'size' : found.wheel.yes.length ? 'wheel' : 'size';
  const yes = rims(found[kind].yes);
  const maybe = rims([...found.size.maybe, ...(found.size.maybe.length || kind === 'size' ? [] : found.wheel.maybe)]).filter((v) => !yes.includes(v));
  if (!yes.length && !maybe.length) return null;
  const q = rims([...quotes[kind], ...(maybe.length && kind === 'wheel' ? quotes.size : [])]).slice(0, 3).join('; ');
  return { v: [yes.join(' or '), maybe.length && `optional ${maybe.join(' or ')}`].filter(Boolean).join('; ').replace(/^o/, 'O'), q };
}

// The fast-charging window and its time in minutes.
function charge(lines) {
  for (const [, label, value] of lines) {
    if (!/快充|充电|补能/.test(label) || !/时间|时长|分钟|min/i.test(label) || /慢充|交流|预约/.test(label) || absent(value) || optional(value)) continue;
    const text = `${value} ${label}`;
    const window = /(\d+)\s*%?\s*[-~～至]\s*(\d+)\s*%/.exec(text);
    const clean = value.replace(/\d+\s*V/g, '').replace(/\d+\s*%?\s*[-~～至]\s*\d+\s*%/, '');
    let minutes = /(\d+)\s*min\s*(\d+)\s*s/i.exec(clean);
    minutes = minutes ? Number(minutes[1]) + Number(minutes[2]) / 60 : number(clean) ?? (/●/.test(value) ? Number(/(\d+)\s*min/.exec(label)?.[1]) || null : null);
    if (!minutes) continue;
    if (/[（(]h[）)]|小时/.test(label)) minutes *= 60;
    if (minutes < 2 || minutes > 120) continue;
    return { v: `${window ? `${window[1]}–${window[2]}% in ` : ''}${/[≤]/.test(clean) ? 'up to ' : ''}${Math.round(minutes * 10) / 10} min`, q: quote(label, value) };
  }
  return null;
}

function trunk(lines, folded) {
  for (const [, label, value] of lines) {
    if (!/后备箱|后备厢|行李[厢箱舱]|后尾箱/.test(label) || /前(?:备|行李|部行李)/.test(label) || !/容积|储物仓\(L\)/.test(label) || absent(value) || optional(value)) continue;
    const text = /\d/.test(value) ? value.replace(/（[^）]*）/g, '') : label;
    const n = [...text.matchAll(/\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));
    const down = /放倒/.test(label) && n.length === 1;
    const v = n.length > 1 ? n[folded ? 1 : 0] : down === folded ? n[0] : null;
    if (v && v >= 50 && v < 4000) return { v, q: quote(label, value) };
  }
  return null;
}

// The maker's name for its driver assistance.
function assistance(lines) {
  const said = lines.filter(([, label, value]) => /辅助驾驶|驾驶辅助|智驾|ADS|GSD|H\d方案/.test(label + value) && !absent(value) && !optional(value) && value !== '');
  for (const [name, find] of [
    ['Huawei Qiankun ADS', /(?:乾崑|ADS)[^\n]*?ADS\s*(\d(?:\.\d)?\s*(?:Pro|Max|Ultra|SE)?\+?)|ADS\s*(\d(?:\.\d)?\s*(?:Pro|Max|Ultra|SE)?\+?)|ADS\s*(SE|Pro|Max|Ultra)/i],
    ['G-ASD', /浩瀚[^\n]*?(H\d)/], ['GAC GSD', /GSD()/], ['Tianshu', /天枢()/], ['Huawei Qiankun', /乾崑()/], ['LEVC-Pilot', /LEVC-Pilot()/], ['Falcon', /猎鹰(\d{3}(?:PLUS)?)/i], ['Xpeng Turing VLA', /图灵第二代VLA(\s?Lite)?模型/], ['α-Pilot', /α-Pilot()/]]) {
    // Best plan first: a site lists H3, then H5, then H7.
    const hits = said.map(([, label, value]) => ({ m: find.exec(`${label} ${value}`), q: quote(label, value) })).filter((h) => h.m);
    if (hits.length) {
      const best = hits.reduce((a, b) => ((b.m[1] ?? b.m[2] ?? b.m[3] ?? '') > (a.m[1] ?? a.m[2] ?? a.m[3] ?? '') ? b : a));
      return { v: `${name} ${best.m[1] ?? best.m[2] ?? best.m[3] ?? ''}`.trim(), q: best.q };
    }
  }
  const eye = said.map(([, label, value]) => ({ m: /天神之眼[”"]?([ABC])/.exec(`${label} ${value}`.replace(/\s/g, '').replace(/^“天神之眼”[^天]*/, '')), q: quote(label, value) })).filter((h) => h.m).sort((a, b) => a.m[1].localeCompare(b.m[1]))[0];
  if (eye) return { v: `God's Eye ${eye.m[1]}`, q: eye.q };
  const none = lines.find(([, label, value]) => /浩瀚.*辅助驾驶|浩瀚.*方案/.test(label) && absent(value));
  return none ? { v: 'None', q: quote(none[1], none[2]) } : null;
}

function lidar(lines) {
  const kit = lines.find(([, label, value]) => /硬件.*个激光雷达.*摄像头/.test(label) && has(value));
  if (kit) return { v: 'Yes', q: quote(kit[1], kit[2]) };
  let [no, maybe] = [null, null];
  for (const [, label, value] of lines) {
    if (!/激光雷?达|激光版/.test(label) || isPackage(label) || /小蓝|摄像头/.test(label)) continue;
    if (absent(value) || value === '0') no ??= { v: 'No', q: quote(label, value) };
    else if (optional(value)) maybe ??= { v: 'Optional', q: quote(label, value) };
    else {
      const n = [...value.matchAll(/(\d+)\s*(?:个|颗)|[x×]\s*(\d+)|^●?(\d)$/g)].reduce((sum, m) => sum + Number(m[1] ?? m[2] ?? m[3]), 0);
      return { v: n > 1 ? `Yes, ${n} units` : 'Yes', q: quote(label, value) };
    }
  }
  return maybe ?? no;
}

const DRIVES = [['tri-motor all-wheel drive', /三电机/], ['all-wheel drive', /四驱|双电机/], ['rear-wheel drive', /后驱|后轮|后置/], ['front-wheel drive', /前驱|前轮|前置/], ['two-wheel drive', /两驱/]];
function other(lines) {
  const words = [];
  const quotes = [];
  const drive = lines.find(([, label, value]) => /^驱动(?:形式|型式|方式|系统)$/.test(label) && DRIVES.some(([, f]) => f.test(value)));
  if (drive) { words.push(DRIVES.find(([, f]) => f.test(drive[2]))[0]); quotes.push(quote(drive[1], drive[2])); }
  const seat = first(lines, [/^(?:座位数|承载人数)/], number, [2, 9]);
  if (seat) { words.push(`${seat.v} seats`); quotes.push(seat.q); }
  const v2l = first(lines, [/对外放电功/], (v, label) => (/^●$/.test(v) ? number(label.replace(/V2L/, '')) : number(v)), [1, 30]);
  if (v2l) { words.push(`V2L ${v2l.v} kW power output`); quotes.push(v2l.q); }
  return words.length ? { v: list(words), q: quotes.join('; ') } : null;
}

const size = (v) => {
  const m = /(\d{4})\D+(\d{4})\D+(\d{4})/.exec(v);
  return m ? m.slice(1).map((n) => three(Number(n))).join(' × ') : null;
};

// Length, width and height on three lines.
function sides(lines) {
  const found = ['长', '宽', '高'].map((side) => lines.find(([, label, value]) => new RegExp(`^车?${side}度?(?:[（(]mm[）)])?$`).test(label) && /^\d{4}/.test(value)));
  return found.every(Boolean) ? ['', '长/宽/高（mm）', found.map(([, , value]) => value.slice(0, 4)).join('/')] : null;
}

// "System language (Chinese/English)": what the menus speak, not the voice assistant.
const LANGUAGES = [['Chinese', /中文|汉语|简体|Chinese/i], ['English', /英文|英语|English/i], ['Arabic', /阿拉伯/], ['Russian', /俄文|俄语/], ['French', /法文|法语/], ['Spanish', /西班牙/], ['German', /德文|德语/], ['Thai', /泰文|泰语/], ['Portuguese', /葡萄牙/]];
function languages(lines) {
  const line = lines.find(([, label, value]) => /系统语言|界面语言|语言设置/.test(label) && !/语音/.test(label) && has(value) && LANGUAGES.some(([, find]) => find.test(label + value)));
  return line ? { v: list(LANGUAGES.filter(([, find]) => find.test(line[1] + line[2])).map(([name]) => name)), q: quote(line[1], line[2]) } : null;
}

// The columns for one trim. lines = [[group, label, value]].
export function officialCells(all) {
  const lines = all.map(([g, l, v]) => [g, l.replace(/\s+/g, ''), v.trim()]);
  const text = lines.find(([, label, value]) => /^长.宽.高|^长（mm）.宽（mm）.高|^长宽高|^车身尺寸|^长度（mm）$/.test(label) && size(value)) ?? sides(lines);
  const cells = {
    range: first(lines, [/^(?!.*(?:WLTC|综合|醇量)).*纯电(?:综合工况)?续航/, /^(?!.*WLTC).*纯电(?:工况)?续[航驶]/, /^CLTC.*电池续航/, /^(?!.*(?:WLTC|综合续航|醇量|纯电|增程|充电)).*续航(?:里程)?/], number, [40, 1200]) ?? first(lines, [/^纯电续航里程WLTC\/CLTC/], (v) => number(v.split('/')[1]), [40, 1200]),
    battery: first(lines, [/^(?!.*(?:包|选装)).*(?:电池能量|电池电量|电池(?:总|可用)?容量|电量（kWh）|电池(?:总电量|额定能量))/, /^额定能量（kWh）|无热蔓延高能电池\s*[（(]kWh|^动力电池（kWh）/], (v, label) => (/^●$/.test(v) ? Number(/(\d+(?:\.\d+)?)\s*kWh/i.exec(label)?.[1]) || null : number(v)), [5, 200]),
    chem: batteryPart(lines, CHEMISTRIES, LFP_NAMES),
    cellmaker: batteryPart(lines, CELL_MAKERS, MAKER_NAMES),
    // "5-door 5-seat SUV", "4-door 5-seat three-box car".
    body: bodyOf(lines),
    power: first(lines, [/^系统综合最大功率/, /^(?!.*(?:发动机|增程器)).*(?:系统(?:综合)?最大(?:输出)?功率|最大输出总功率|最大总功率|总功率)/, /^系统综合功率/, /^(?!.*(?:发动机|增程器|[前后]置?电机|充电|快充|放电|慢充)).*(?:电机|电动机).*功率/, /^最大功率/, /^峰值功率|^驱动电机最大功率/], power, [18, 1500]) ?? motors(lines),
    topspeed: first(lines, [/最[高大]车速/], number, [90, 400]),
    accel: first(lines, [/^(?!.*制动).*(?:0\s*[-—~～]\s*100\s*km|百公里加速|零百)/], number, [1.5, 20]),
    dcfast: charge(lines),
    dcpeak: first(lines, [/^(?!.*(?:时间|慢充|交流|放电|无线)).*(?:快充功率|充电功率|充电峰值功率|直流(?:充电|快充)最大功率)/], number, [20, 1600]),
    energy: first(lines, [/^(?!.*(?:油耗|WLTC)).*(?:电耗|耗电量)/], number, [6, 40]),
    curb: first(lines, [/整备质量/], (v) => (/\d{4}\s*[-~～–]\s*\d{4}/.test(v) ? null : number(v)), [600, 4500]),
    size: text && size(text[2]) ? { v: size(text[2]), q: quote(text[1], text[2]) } : null,
    wheelbase: first(lines, [/^轴距/], number, [1800, 4000]) ?? first(lines, [/^车身尺寸/], (v) => Number(/轴距[：:]?\s*(\d{4})/.exec(v)?.[1]) || null, [1800, 4000]),
    ground: ground(lines),
    tires: tires(lines),
    frunk: first(lines, [/^(?!.*(?:灯|开启|解锁|后备)).*前(?:备|行李)[箱厢]/], (v, label) => (/^●$/.test(v) ? Number(/(\d+)\s*L/.exec(label)?.[1]) || null : number(v)), [10, 400]),
    trunk: trunk(lines, false),
    trunkfold: trunk(lines, true),
    driverscreen: screen(lines, /仪表(?!台|板)|主驾.*驾舱屏|全景星环屏|全液晶触控屏/),
    centerscreen: screen(lines, /中控|向日葵屏|天际屏|无界智慧屏|薄屏|灵动智屏|悬浮Pad|高清Pad|智慧生态屏|巨幕屏/) ?? screen(lines, /多媒体屏|触控大屏|高清娱乐屏|智慧双联屏|一体(?:式)?大屏|真曲面屏|广色域大屏|智慧液晶大屏/),
    // "System language (Chinese/English)", not what the voice assistant speaks.
    languages: languages(lines),
    hud: hud(lines),
    wireless: wireless(lines),
    massage: massage(lines),
    seats: seats(lines),
    tpms: saying(equipment(lines, /胎压/, () => ['']), ['']),
    sentry: saying(equipment(lines, /哨兵/, () => ['']), ['']),
    fatigue: fatigue(lines),
    aeb: braking(unpacked(lines)),
    fcw: warning(unpacked(lines), /FCW|前(?:方|向)?碰撞(?:预警|提醒)/),
    rcw: warning(unpacked(lines), /RCW|REW|后(?:方|向)?(?:碰撞?|追尾)(?:预警|提醒)/),
    cameras: cameras(lines),
    parking: parking(lines.filter(([, label]) => CAN_PARK.test(label) && !NOT_PARKING.test(label))),
    valet: saying(equipment(lines, /代客|离车.{0,4}泊入/, (label) => [/代客/.test(label) ? '' : 'exit the car and it parks']), ['']),
    lidar: lidar(lines),
    fridge: saying(equipment(lines, /冰箱/, (label) => [/(\d+(?:\.\d+)?)\s*L/.exec(label)?.[0] ?? '']), ['']),
    adas: assistance(lines),
    level: first(lines, [/辅助等级/], (v) => (/L[2-4]/.test(v) ? 2 : null)),
    other: other(lines),
  };
  if (cells.level) cells.level.v = 'L2';
  if (cells.fridge) cells.fridge.v = cells.fridge.v.replace(/ \((.*?)L\)$/, (_, n) => `, ${n.trim()} L`);
  return Object.fromEntries(Object.entries(cells).filter(([, c]) => c));
}

// What drives the car. The makers call a range extender 增程 and a plug-in
// hybrid 插电混动; a table without an engine is that of an electric car.
export function powertrain(all) {
  const lines = all.filter(([, , value]) => value !== '' && !absent(value)).map(([, l, v]) => [l.replace(/\s+/g, ''), v.trim()]);
  const cell = (v, [label, value], calc) => ({ v, q: quote(label, value), ...(calc && { calc }) });
  const type = lines.find(([label, value]) => /^(?:能源|动力)(?:类型|形式)$/.test(label) && /增程|混|电/.test(value));
  if (type) return cell(/增程/.test(type[1]) ? 'REEV' : /混/.test(type[1]) ? 'PHEV' : 'EV', type);
  // Not "driving mode: range extender", which plug-in hybrids have too.
  const extender = lines.find(([label]) => /^增程(?:器|系统|发电系统)|超级增程|增程系统/.test(label));
  if (extender) return cell('REEV', extender);
  const engine = lines.find(([label, value]) => /油箱容|燃油标号|[亏馈]电油耗|(?:发动机|增程器).*(?:功率|排量)/.test(label) && /\d/.test(value));
  if (engine) return cell('PHEV', engine, 'has an engine');
  const range = lines.find(([label, value]) => /续航|电池(?:能量|电量|容量|总容量)/.test(label) && /\d/.test(value)) ?? lines.find(([label]) => /电池|电机/.test(label));
  return range ? cell('EV', range, 'no engine in the table') : null;
}

// ---- trim names ----

// Technical words in English and edition names in pinyin, as launch articles do.
const WORDS = [
  ['四激光', '4 LiDAR'], ['三激光雷达', '3 LiDAR'], ['三激光', '3 LiDAR'], ['电7座', 'electric 7-seat'], ['电七座', 'electric 7-seat'], ['线乾崑', '-line LiDAR Qiankun'],
  ['三电机四驱', 'tri-motor AWD'], ['三电机', 'tri-motor'], ['双电机后驱', 'dual-motor RWD'], ['双电机', 'dual-motor'], ['两驱', '2WD'], ['四驱', 'AWD'], ['后驱', 'RWD'], ['超级增程', 'range extender'], ['增程', 'range extender'], ['纯电', 'electric'],
  ['激光雷达', 'LiDAR'], ['激光', 'LiDAR'], ['华为乾崑', 'Huawei Qiankun'], ['乾崑', 'Qiankun'], ['天枢', 'Tianshu'], ['宁德', 'CATL'], ['超长续航', 'extra long range'], ['长续航', 'long range'], ['空悬', 'air suspension'], ['高定', 'Gaoding'],
  ['BaaS方案', 'price without battery'], ['（电池租用）', ' price without battery '], ['（整车购买）', ' with battery '], ['换电', 'battery swap'], ['全球经典', 'Global Classic'], ['出行', 'ride-hailing'], ['公务', 'business'], ['行政', 'executive'], ['标准', 'standard'], ['旗舰', 'Flagship'], ['豪华', 'Luxury'], ['运动', 'Sport'], ['先锋', 'Pioneer'], ['黑金', 'Black Gold'], ['耀夜套装', 'Yaoye kit'],
  ['远航家航海', 'Yuanhangjia Hanghai'], ['远航家远洋', 'Yuanhangjia Yuanyang'], ['远航家星河', 'Yuanhangjia Xinghe'], ['智充', 'fast-charge'], ['醇净', 'methanol'], ['猎装骑士', 'Liezhuang Qishi'], ['暗夜骑士', 'Anye Qishi'], ['皇家剧院', 'Royal Theater'], ['陆地方舟', 'Ludi Fangzhou'], ['金晖典藏', 'Jinhui Diancang'],
  ['智享', 'Zhixiang'], ['智豪', 'Zhihao'], ['智尊', 'Zhizun'], ['畅行', 'Changxing'], ['驾趣', 'Jiaqu'], ['追风', 'Zhuifeng'], ['智臻', 'Zhizhen'], ['智行', 'Zhixing'], ['舒享', 'Shuxiang'], ['尊享', 'Zunxiang'], ['耀享', 'Yaoxiang'], ['远航', 'Yuanhang'], ['启航', 'Qihang'], ['领航', 'Linghang'], ['智航', 'Zhihang'], ['探索', 'Tansuo'], ['星舰', 'Xingjian'], ['星耀', 'Xingyao'], ['悦享', 'Yuexiang'], ['臻享', 'Zhenxiang'], ['卓越', 'Zhuoyue'], ['非凡', 'Feifan'], ['典藏', 'Diancang'], ['智曜', 'Zhiyao'], ['尊贵', 'Zungui'], ['驭峰', 'Yufeng'], ['顶峰', 'Dingfeng'], ['自在', 'Zizai'], ['向往', 'Xiangwang'], ['乘风', 'Chengfeng'], ['优享', 'Youxiang'], ['乐享', 'Lexiang'], ['畅享', 'Changxiang'], ['极智', 'Jizhi'], ['越享', 'Yuexiang'], ['理享', 'Lixiang'], ['超享', 'Chaoxiang'], ['精英', 'Jingying'], ['活力', 'Vitality'], ['自由', 'Freedom'], ['飞翔', 'Flying'], ['智趣', 'Smart'], ['领先', 'Leading'], ['超越', 'Beyond'], ['大唐盛世', 'Datang Shengshi'], ['尊荣', 'Zunrong'], ['舒适', 'Shushi'], ['进取', 'Jinqu'], ['时尚', 'Shishang'], ['骑士', 'Qishi'], ['海浪', 'Hailang'], ['热浪', 'Relang'], ['闪充', 'flash charging'], ['选装包', 'option pack'], ['5座', '5-seat'], ['6座', '6-seat'], ['7座', '7-seat'], ['五座', '5-seat'], ['六座', '6-seat'], ['七座', '7-seat'], ['版', ''], ['型', ''], ['全新深蓝G318', ''],
  // The editions of the makers read in December 2026.
  ['智能进阶', 'Zhineng Jinjie'], ['灵犀互联', 'Lingxi Hulian'], ['元境睿行', 'Yuanjing Ruixing'], ['元境神行', 'Yuanjing Shenxing'], ['元境', 'Yuanjing'], ['神行', 'Shenxing'], ['睿享', 'Ruixiang'], ['发现', 'Faxian'], ['征服', 'Zhengfu'], ['穿越', 'Chuanyue'], ['原野', 'Yuanye'], ['林野', 'Linye'], ['山野', 'Shanye'], ['天神智驾', 'Tianshen driver assistance'], ['智驾', 'driver assistance'], ['云辇', 'Yunnian'], ['智勇', 'Zhiyong'], ['无人机', 'drone'], ['夜影', 'Yeying'], ['致享', 'Zhixiang'], ['智安', 'Zhian'], ['单北斗', 'BeiDou only'], ['超能超', 'Chaonengchao'], ['潮电', 'Chaodian'], ['长城猛龙PLUS力魂', 'Lihun'], ['星野套装', 'Xingye kit'], ['大观', 'Daguan'], ['星辉', 'Xinghui'], ['超强性能', 'max performance'], ['性能', 'performance'], ['欧', 'Euro'], ['特别', 'special'], ['线控', 'steer-by-wire'], ['碳纤维尾翼', 'carbon rear wing'], ['帕尔马紫调', 'Parma Purple'], ['兆瓦', 'megawatt'], ['飞驰', 'Feichi'], ['竞速', 'Racing'], ['随心', 'Suixin'], ['从容', 'Congrong'], ['周年限量', 'anniversary limited'], ['半固态安芯', 'semi-solid battery Anxin'], ['半固态', 'semi-solid battery'], ['混动', 'hybrid'], ['插混', 'plug-in hybrid'], ['经典', 'Classic'], ['鸿蒙座舱', 'HarmonyOS'], ['鸿蒙', 'HarmonyOS'], ['高功率', 'high power'], ['轻享', 'Qingxiang'], ['灵犀', 'Lingxi'], ['智能', 'Zhineng'], ['进阶', 'Jinjie'], ['青春', 'Qingchun'], ['极致', 'Jizhi'], ['极境', 'Jijing'], ['巅峰', 'Dianfeng'], ['登峰', 'Dengfeng'], ['全球', 'Global'], ['超充', 'supercharge'], ['鲲鹏', 'Kunpeng'], ['岚图梦想家', ''], ['岚图泰山', 'Taishan'], ['冠军', 'Champion'], ['礼尊', 'Lizun'], ['黑武士', 'Black Warrior'], ['环游', 'Huanyou'], ['定制', 'custom'], ['家庭', 'family'], ['加长', 'long wheelbase'], ['高山福祉', 'Gaoshan accessible'], ['高山', 'Gaoshan'], ['智慧', 'Zhihui'], ['鹏翼', 'Pengyi'], ['科技', 'Tech'], ['荣耀', 'Honor'], ['荣誉', 'Honor'], ['限定', 'limited'], ['甜趣', 'Tianqu'], ['英伦', 'British'], ['女王', 'Queen'], ['热爱', 'Reai'], ['分享', 'Fenxiang'], ['摩登', 'Modern'], ['喜爱', 'Xiai'], ['真爱', 'Zhenai'], ['寰球', 'Huanqiu'], ['26款', ''], ['款', ''],
];
export function trimInLatin(name) {
  let out = name.replace(/20\d\d款\s*/, '').replace(/＋/g, '+').replace(/\s+/g, ' ').trim();
  const chinese = /[\u4e00-\u9fff]/.test(out) ? out : null;
  for (const [zh, latin] of WORDS) out = out.replaceAll(zh, ` ${latin} `);
  out = out.replace(/（([^）]*)）/g, ' $1 ').replace(/(\d) -line/, '$1-line').replace(/(\d)\s*km/i, '$1 km').replace(/\s+\+/g, '+').replace(/\s+/g, ' ').trim();
  return chinese ? `${out} (${chinese})` : out;
}

// ---- together with the rows read from launch articles ----

const near = (a, b, part) => Math.abs(a - b) <= part * Math.max(a, b);
const unnamed = (row) => /^(?:Trim at|Entry trim|Top trim|Only trim)/.test(row.trim);
const COMPARED = { range: 0.02, battery: 0.02, power: 0.03, topspeed: 0.02, accel: 0.03, wheelbase: 0.01, curb: 0.02 };

// Which article row is which official trim: by the order of the prices when both
// name the same number of trims for a range, or by one equal price.
function pairs(mine, theirs) {
  const found = new Map();
  const left = () => mine.filter((o) => !found.has(o));
  const free = () => theirs.filter((t) => ![...found.values()].includes(t));
  const price = (r) => (r.msrp ?? r.promo)?.v ?? 0;
  const said = (r) => Number(/\d{2,4}/.exec(r.trim)?.[0] ?? 0);
  const ordered = (list) => [...list].sort((x, y) => price(x) - price(y) || said(x) - said(y));
  const inOrder = (a, b) => {
    if (!a.length || a.length !== b.length) return;
    const [x, y] = [ordered(a), ordered(b)];
    // Two list prices must be equal, and an offer is not above the list price.
    if (x.some((o, i) => y[i].yuan && (o.msrp ? o.msrp.yuan !== y[i].yuan : y[i].yuan < o.promo.yuan))) return;
    x.forEach((o, i) => found.set(o, y[i]));
  };
  for (const range of new Set(mine.map((o) => o.range?.v))) if (range) inOrder(left().filter((o) => o.range?.v === range), free().filter((t) => t.range?.v === range));
  inOrder(left(), free());
  const fits = (o, a) => a.yuan && a.yuan === (o.msrp ?? o.promo).yuan && (o.range?.v == null || a.range?.v == null || near(o.range.v, a.range.v, 0.05));
  for (const o of left()) {
    const hits = free().filter((a) => fits(o, a));
    const rivals = left().filter((x) => x !== o && fits(x, hits[0] ?? {}));
    if (hits.length === 1 && (!rivals.length || (!unnamed(hits[0]) && o.trim.startsWith(`${hits[0].trim} `)))) found.set(o, hits[0]);
  }
  // The same name and about the same price.
  const name = (r) => r.trim.replace(/ \([^)]*[\u4e00-\u9fff][^]*$/, '').replace(/^(?:EV|EREV|PHEV) /, '').toLowerCase();
  for (const a of free()) {
    const hits = left().filter((o) => name(o) === name(a) && near(price(o), price(a), 0.04));
    if (hits.length === 1) found.set(hits[0], a);
  }
  return found;
}

// The makers' own rows first. They replace the article rows of the same car and
// model year; what only the article says fills their gaps, and a number that
// differs is shown next to the maker's.
export function withOfficial(official, automatic) {
  const id = (r, year) => `${r.company}|${r.model}|${year}`.toLowerCase();
  const rows = official.rows.map((r) => structuredClone(r));
  const gone = new Set();
  const groups = new Map();
  for (const row of rows) {
    const key = id(row, row.was ?? row.year?.v);
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  for (const [key, mine] of groups) {
    const theirs = automatic.filter((a) => id(a, a.year?.v) === key && a.launch.v <= official.checked);
    if (!theirs.length) continue;
    const found = pairs(mine, theirs);
    for (const a of theirs) if (unnamed(a) || [...found.values()].includes(a)) gone.add(a);
    // Two trims at one price can't be told apart, but the maker has them both.
    const samePrice = (yuan) => mine.filter((o) => !found.has(o) && (o.msrp?.yuan === yuan || o.promo?.yuan === yuan)).length;
    for (const a of theirs) if (a.yuan && !gone.has(a) && samePrice(a.yuan) >= theirs.filter((b) => !gone.has(b) && b.yuan === a.yuan).length) gone.add(a);
    const missing = {}; // Columns that the site leaves out for all trims.
    for (const [o, a] of found) {
      for (const [column, cell] of Object.entries(a)) {
        if (!cell?.s || ['year', 'launch'].includes(column) || cell.differs) continue;
        if (column === 'msrp' && a.yuan && o.promo) {
          // The list price of an offer on the site.
          if (!o.msrp && a.yuan > o.promo.yuan) o.msrp = { ...cell, v: Math.round(a.yuan / official.rate.yuan), calc: `${a.yuan.toLocaleString('en-US')} yuan at ${official.rate.yuan} yuan per dollar, the rate in CnEVPost on ${official.rate.date}` };
        } else if (column === 'msrp' || column === 'promo') {
          // The same without yuan, or a recent launch offer.
          const wanted = column === 'msrp' ? cell.v > (o.promo?.v ?? 0) : cell.v < (o.msrp?.v ?? 0) && Date.parse(official.checked) - Date.parse(a.launch.v) < 120 * 864e5;
          if (!o[column] && wanted) o[column] = { ...cell };
        } else if (!mine.some((m) => m[column])) (missing[column] ??= []).push([o, cell]);
        else if (o[column] && COMPARED[column] != null && typeof cell.v === 'number' && typeof o[column].v === 'number' && !mine.some((m) => near(cell.v, m[column]?.v ?? 0, COMPARED[column]))) o[column].also = { v: cell.v, s: cell.s, q: cell.q };
      }
    }
    for (const [column, gaps] of Object.entries(missing)) for (const [o, cell] of gaps) o[column] = { ...cell };
  }
  for (const row of rows) {
    delete row.was;
    for (const k of ['msrp', 'promo']) if (row[k]) delete row[k].yuan;
  }
  return [...rows, ...automatic.filter((a) => !gone.has(a))];
}
