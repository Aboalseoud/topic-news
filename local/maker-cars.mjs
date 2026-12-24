// The cars whose tables were read on 2026-12-23 from the carmakers' own sites:
// 'maker-id' (the name of the saved file): company, English model, page, and
// what the site says about the model year. "drop" cuts the car's own name off
// the name of the trim, and "split" gives some trims a model of their own.
export const READ_ON = '2026-12-23';

const cars = {};
const add = (maker, company, page, models) => {
  for (const [id, about] of Object.entries(models)) {
    const more = typeof about === 'string' ? { model: about } : about;
    cars[`${maker}-${id}`] = { company, checked: READ_ON, url: more.url ?? page(id), ...more };
  }
};

add('xpeng', 'Xpeng', (id) => `https://www.xiaopeng.com/${id}/configuration.html`, {
  g6_2026: { model: 'G6', said: '2026款' }, g7_2026: { model: 'G7', said: '2026款' }, g9_2026: { model: 'G9', said: '2026款' }, g9l: 'G9L', gx: 'GX', l03: 'Mona L03', l05: 'Mona L05',
  m03_2026: { model: 'Mona M03' }, p7_plus_2026: { model: 'P7+', said: '2026款' }, p7n: 'P7', x9_2026: { model: 'X9', said: '2026款' },
});
add('aito', 'Aito', (id) => `https://aito.auto/model/${id}/configuration/`, {
  'm5-new': { model: 'M5 Ultra', drop: /^.*?M5\s*/ }, m6: { model: 'M6', drop: /^.*?M6\s*/ }, 'm7-new': { model: 'M7', drop: /^.*?M7\s*/ }, m8: { model: 'M8', drop: /^.*?M8\s*/ }, 'm9-new': { model: 'M9', drop: /^.*?M9\s*/, said: '2026款' },
});
const hima = (id) => `https://hima.auto/${id.replace('_', '/')}/configuration/`;
add('hima', 'Luxeed', hima, { zhijie_r7: { model: 'R7', drop: /^.*?R7\s*/ }, zhijie_rx: { model: 'RX', drop: /^.*?RX\s*/ }, zhijie_s7: { model: 'S7', drop: /^.*?S7\s*/ }, zhijie_v9: { model: 'V9', drop: /^.*?V9\s*/ } });
add('hima', 'Stelato', hima, { xiangjie_g9: 'G9', xiangjie_s9: { model: 'S9', drop: /^.*?S9\s*/ }, xiangjie_s9t: { model: 'S9T', drop: /^.*?S9T\s*/ }, xiangjie_v8: { model: 'V8', drop: /^.*?V8\s*/ } });
add('hima', 'Maextro', hima, { zunjie_s800: 'S800', 'zunjie_s800-grand-design': { model: 'S800 Grand Design', drop: /^S800\s*/ }, zunjie_v800: 'V800' });
add('hima', 'Shangjie', hima, { shangjie_h5: { model: 'H5', drop: /^.*?H5\s*/ }, 'shangjie_z7-z7t': { model: 'Z7', drop: /^.*?Z7T?\s*/, split: [/Z7T/, 'Z7T'] } });
add('haval', 'GWM Haval', (id) => `https://www.haval.com.cn/configure/${id}/`, { h10: 'H10', dgpch: 'Dargo Plus PHEV', menglong: { model: 'Raptor', said: '2026款' }, mlplusphev: 'Raptor Plus' });
add('wey', 'GWM Wey', (id) => `https://www.wey.com/${id}Configuration.html`, { V8X: 'V8X', V9X: 'V9X', lanshan: 'Lanshan', gaoshan: 'Gaoshan', 'gaoshan-intelligence': 'Gaoshan Smart Edition' });
add('tank', 'GWM Tank', (id) => `https://www.tanksuv.com/carparam-${id}.html`, { '300-new': { model: '300', drop: /^.*?坦克300\s*/ }, 400: '400', 500: { model: '500', drop: /^坦克500\s*/ }, 700: '700' });
add('ora', 'GWM Ora', (id) => `https://www.oraev.com/configure/${id}/`, { 'EC24-26': { model: 'Ora 7', drop: /^.*?ORA 7\s*(?:旅行版)?\s*/, split: [/旅行版/, 'Ora 7 Wagon'] }, haomao: { model: 'Good Cat', said: '2027款' }, EC15GT: 'Ora 5 GT', EC15: 'Ora 5 Sport', EC15S: 'Ora 5', ES13: 'Ballet Cat' });
const arcfox = (id) => `https://www.arcfox.com.cn/${/^(?:T1|T6)$/.test(id) ? 'configura-' : /^(?:S6|V9|kaolaS)$/.test(id) ? 'deployment-' : 'deployment-ARCFOX'}${id}.html`;
add('arcfox', 'Arcfox', arcfox, { NewS5: { model: 'Alpha S5', said: '27款' }, S5: 'Alpha S5 (previous)', S3: 'Beta S3', S6: 'Alpha S6', T1: 'Beta T1', T5: 'Alpha T5', T6: 'Alpha T6', T7: 'Alpha T7', V9: 'Wendao V9', kaolaS: 'Kaola S' });
add('lynk', 'Lynk & Co', (id) => `https://www.lynkco.com.cn/cars/${id}/${{ '07gt': '07gtconfigurator', '900dwz': '900-configurator', '07': '07empconfigurator', '10ev': '10-configurator', '10jia': '10-configurator' }[id] ?? `${id}-configurator`}`, {
  '07': '07 EM-P', '07gt': '07 GT', '08': { model: '08 EM-P', said: '2027款' }, 10: '10 EM-P', '10ev': '10', '10jia': '10+', 20: '20', '2509emp': { model: '09 EM-P' }, '900dwz': '900', '900l': '900L',
});
add('jetour', 'Jetour', (id) => `https://www.jetour.com.cn/vehicles/${id}/`, {
  'globetrotter-1': 'Globetrotter EV', shanhaiT1siqu: 'Shanhai T1 AWD', shanhail7beyond: 'Shanhai L7 Beyond', shanhail7plus: 'Shanhai L7 Plus (1st gen)', shanhail9: 'Shanhai L9', shanhait2: 'Shanhai T2', travelercdm: 'Traveller C-DM', travelerpluscdm2026: 'Traveller Plus C-DM', x70cdm: 'X70 C-DM', xinshanhaiL7Plus: 'Shanhai L7 Plus', xintraveler7cdm: 'Traveller 7 C-DM',
});
add('mg', 'SAIC MG', (id) => `https://www.saicmg.com/configure.html?vehicle=${id}`, { mg07: '07', mg4x: '4X', '2026mg4': { model: 'MG4', said: '2026款' } });
add('im', 'IM Motors', (id) => `https://www.immotors.com/website/vehicle_config/${id.toUpperCase()}`, { l6: { model: 'L6', drop: /^L6\s*/ }, l7: { model: 'L7', drop: /^L7\s*/ }, ls6: { model: 'LS6', drop: /^LS6\s*/ }, ls7: { model: 'LS7', drop: /^LS7\s*/ }, ls8: 'LS8', ls9: { model: 'LS9', drop: /^LS9\s*/ } });
add('exeed', 'Exeed', (id) => `https://www.exeedcars.com/${id === 'es_reev' ? 'xjy' : 'xt'}/${id}/config/`, { EX7: 'EX7', enjoyTime5: 'ET5', es_reev: 'Sterra ES', lanyue_c_dm: 'Lanyue C-DM', yaoguang_c_dm: 'Yaoguang C-DM' });
add('fulwin', 'Chery', (id) => `https://fulwin.chery.cn/vehicles/${id}/config/`, { a9: 'Fulwin A9', a9l: 'Fulwin A9L', t7: 'Fulwin T7', t9: 'Fulwin T9', t9l: 'Fulwin T9L', t9longrange: 'Fulwin T9 Long Range', t11: { model: 'Fulwin T11', said: '2027款' } });
add('cheryqq', 'Chery', (id) => `https://qq.chery.cn/vehicles/${id}/config/`, { newqq3: 'QQ3', qq3modern: 'QQ3 Modern Edition', bingqilin: { model: 'QQ Ice Cream', said: '26款' }, xiaomayi: 'eQ1 (Little Ant)', duomi: 'QQ Domi' });
add('fcb', 'Fang Cheng Bao', (id) => `https://www.fangchengbao.com/disposition-${id}.html`, { bao5: 'Bao 5', bao8: 'Bao 8', tai3: 'Tai 3', tai7: 'Tai 7' });
const voyah = { h37a: 'courage', h37b: 'newCourage', h37b1: 'courage27', h47a: 'passion_s', h56d: 'newDreamer26', h56d3: 'newDreamer26', h56d4: 'dreamer-champion', h56e: 'dreamer9', h67a: 'titan_X8', h77a: 'titan', h77a1: 'titan_blackedition', h77b: 'titan27', h97d: 'free', h97e: 'free+' };
add('voyah', 'Voyah', (id) => `https://www.voyah.com.cn/${voyah[id]}.html`, {
  h37a: 'Zhiyin (1st version)', h37b: 'Zhiyin', h37b1: { model: 'Zhiyin', said: '2027款' }, h47a: 'Passion S', h56d: { model: 'Dream', said: '26款' }, h56d3: { model: 'Dream', said: '26款' }, h56d4: { model: 'Dream Champion Edition', drop: /^岚图梦想家\s*/ }, h56e: 'Dream 9', h67a: 'Taishan X8', h77a: 'Taishan', h77a1: { model: 'Taishan', drop: /^岚图泰山\s*/ }, h77b: { model: 'Taishan', said: '2027款', drop: /^2027款岚图泰山/ }, h97d: 'Free 318', h97e: 'Free+',
});
const wuling = (id) => `https://www.sgmw.com.cn/${/^宝骏/.test(id) ? 'baojun' : id === '华境S' ? 'huajing' : 'wulingSilverBadge'}`;
add('sgmw', 'Wuling', wuling, {
  星光L: 'Starlight L', 星光730: 'Starlight 730', 星光560: 'Starlight 560', '五菱星光S 2025款': { model: 'Starlight S', said: '2025款' }, 五菱星光2025款: { model: 'Starlight', said: '2025款' }, 缤果Pro: 'Bingo Pro', 缤果S: 'Bingo S', '2025款五菱缤果': { model: 'Bingo', said: '2025款' }, 五菱缤果PLUS五座版: 'Bingo Plus', 第五代宏光MINIEV: 'Mini EV (5th gen)', '宏光MINIEV 四门版': 'Mini EV 4-door', 第三代宏光MINIEV: 'Mini EV (3rd gen)',
});
add('sgmw', 'Baojun', wuling, { 宝骏云海: { model: 'Yunhai', said: '2026款' }, 宝骏悦也Plus: 'Yep Plus' });
add('sgmw', 'Huajing', wuling, { 华境S: 'S' });

export default cars;
