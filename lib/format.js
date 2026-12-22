const timeZone = process.env.APP_TIMEZONE || 'Africa/Cairo';
const day = new Intl.DateTimeFormat('en-GB', { timeZone, day: 'numeric', month: 'short', year: 'numeric' });
const time = new Intl.DateTimeFormat('en-GB', { timeZone, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });

export const formatDay = (d) => (d ? day.format(new Date(d)) : 'No date');
export const formatTime = (d) => time.format(new Date(d));
export const host = (url) => new URL(url).hostname.replace(/^www\./, '');
export const cleanTerm = (t) => t.replace(/^["“”]|["“”]$/g, '');
export const uniqueTerms = (terms) => terms.map(cleanTerm).filter((t, i, all) => all.findIndex((o) => o.toLowerCase() === t.toLowerCase()) === i);
