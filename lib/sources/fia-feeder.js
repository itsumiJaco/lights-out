// F2 and F3 schedules from the official fiaformula2.com / fiaformula3.com sites. Each round page carries
// schema.org SportsEvent data (JSON-LD, published for search engines) with every session's start and end in
// UTC. The season page /en/racing/YYYY links to each round. Both series call both races "Race": with two,
// the first is the Sprint Race and the second the Feature Race.
import { get, mapLimit } from '../http.js';
import { makeSession } from '../session.js';

const SITES = { f2: 'https://www.fiaformula2.com', f3: 'https://www.fiaformula3.com' };

export function roundLinks(html, year) {
  const re = new RegExp(`href="(/en/racing/${year}/[a-z0-9-]+)"`, 'g');
  return [...new Set([...html.matchAll(re)].map(m => m[1]))];
}

export function parseRoundPage(html, { series }) {
  const blocks = [...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  const event = blocks.map(b => { try { return JSON.parse(b); } catch { return null; } })
    .find(d => d && d['@type'] === 'SportsEvent' && Array.isArray(d.subEvent));
  if (!event) return [];
  const location = event.location?.name ?? null;
  const country = String(event.location?.address ?? '').split(',').pop().trim() || null;
  const subs = event.subEvent
    .filter(s => s.startDate && !/Cancelled/i.test(s.eventStatus || ''))
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
  const races = subs.filter(s => /^race/i.test(sessionType(s)));
  return subs.map(s => {
    const type = sessionType(s);
    let name = type, kind = 'other';
    if (/^practice/i.test(type)) kind = 'practice';
    else if (/^qualifying/i.test(type)) kind = 'qualifying';
    else if (/^race/i.test(type)) {
      const i = races.indexOf(s);
      if (races.length === 2) { name = i === 0 ? 'Sprint Race' : 'Feature Race'; kind = i === 0 ? 'sprint' : 'race'; }
      else { name = races.length > 1 ? `Race ${i + 1}` : 'Race'; kind = 'race'; }
    }
    return makeSession({ series, event: location || 'Round', location, country, name, kind, startsAt: s.startDate, endsAt: s.endDate });
  });
}

// "…/madrid#Practice" or "Practice - Spanish Grand Prix" → "Practice"
const sessionType = s => (String(s['@id'] || '').split('#')[1] || String(s.name || '').split(' - ')[0]).trim();

export const fiaFeeder = series => ({
  id: `${series}-official`,
  label: `${SITES[series].replace('https://www.', '')} (official)`,
  async fetch({ years }) {
    const site = SITES[series];
    const perYear = await Promise.allSettled(years.map(async year => {
      const links = roundLinks(await get(`${site}/en/racing/${year}`, { as: 'text' }), year);
      if (!links.length) throw new Error(`${series}: no rounds listed for ${year}`);
      const pages = await mapLimit(links, 3, p => get(site + p, { as: 'text' }).catch(() => null));
      if (pages.every(p => p == null)) throw new Error(`${series}: no round page loaded for ${year}`);
      const sessions = pages.flatMap(html => html ? parseRoundPage(html, { series }) : []);
      // Round numbers follow the calendar order.
      const firsts = [...new Set(sessions.map(s => s.event))]
        .map(ev => [ev, sessions.filter(s => s.event === ev).map(s => s.startsAt).sort()[0]])
        .sort((a, b) => a[1].localeCompare(b[1])).map(([ev]) => ev);
      for (const s of sessions) s.round = firsts.indexOf(s.event) + 1;
      return sessions;
    }));
    if (perYear.every(r => r.status === 'rejected')) throw perYear[0].reason;
    return perYear.flatMap(r => r.status === 'fulfilled' ? r.value : []);
  }
});
