// How many charge cycles a battery is rated for. No carmaker gives it in its
// table of specifications, but some say it of a battery by its name. Each source
// is in facts.json.
const RATED = [
  { find: /刀片电池|\bblade\b/i, not: /svolt|蜂巢|short[- ]blade|ultra-short/i, v: 5000, s: 'cycblade', q: 'Over 5,000 charging cycles', calc: 'more than 5,000; BYD says this of its Blade Battery in general, not of this car' },
  { find: /犀牛|\brhino\b/i, v: 5000, s: 'cycrhino', q: '犀牛电池直接把电池循环寿命做到了5000次', calc: 'said of the Rhino battery in general, not of this car' },
  { find: /神盾短刀|\bAegis Short Blade\b/i, v: 3500, s: 'cycaegis', q: 'a cycle life of up to 3,500', calc: 'up to 3,500; Geely says this of its Aegis Short Blade Battery, not of this car' },
  { find: /神盾金砖/, fuel: 'PHEV', v: 4500, s: 'cycgold', q: '神盾金砖混动电池的循环寿命高达4500圈', calc: 'up to 4,500; Geely says this of its Golden Brick hybrid battery, not of this car' },
];
export function ratedCycles(text, fuel) {
  const hit = RATED.find((r) => r.find.test(text) && !r.not?.test(text) && (!r.fuel || r.fuel === fuel));
  return hit && { v: hit.v, s: hit.s, q: hit.q, calc: hit.calc };
}

// The batteries that a maker's table names as standard equipment.
export const batteryNames = (lines) => lines.filter(([, label, value]) => /电池|电芯/.test(label) && value !== '' && !/^[-○无]/.test(value)).map(([, label, value]) => `${label} ${value}`).join('\n');
