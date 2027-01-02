/* What browsers from about 2020 on don't have yet, and this page uses. */
const addTo = (place, name, value) => { if (!place[name]) Object.defineProperty(place, name, { value, writable: true, configurable: true }); };
addTo(AbortSignal, 'timeout', (ms) => {
  const stop = new AbortController();
  setTimeout(() => stop.abort(), ms);
  return stop.signal;
});
for (const type of [Array, String]) addTo(type.prototype, 'at', function at(i) { return this[i < 0 ? this.length + i : i]; });
addTo(Array.prototype, 'findLast', function findLast(fits) {
  for (let i = this.length - 1; i >= 0; i--) if (fits(this[i], i, this)) return this[i];
  return undefined;
});
addTo(window, 'structuredClone', (value) => JSON.parse(JSON.stringify(value)));
addTo(Object, 'groupBy', (list, keyOf) => {
  const groups = {};
  [...list].forEach((x, i) => { (groups[keyOf(x, i)] ??= []).push(x); });
  return groups;
});
