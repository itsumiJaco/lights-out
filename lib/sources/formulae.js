// Formula E schedule from the official fiaformulae.com site.
//
// - /en/calendar carries the season as schema.org data (an ItemList of SportsEvents): round number, name,
//   dates, city and country code for every round.
// - Each venue has a page (/en/mexicocity, /en/monaco…) with a "Schedule" table per round: a caption
//   "Round 8, 01 May 2027", then one row per session with its day ("Fri 15 Jan") and its local track time
//   ("16:15 – 17:00"). Track times are converted to UTC with the venue's time zone (TIME_ZONES below), so
//   daylight saving is handled by Intl.
//
// Unknown venue pages fall back to a generic page that shows another round's table, so a table is only
// used when its round number belongs to that venue in the calendar. Rounds whose page is not up yet are
// simply not listed until it is.
//
// (The site's old JSON API, api.formula-e.pulselive.com, no longer resolves: the site moved platform.)
import { get, mapLimit } from '../http.js';
import { makeSession } from '../session.js';

const SITE = 'https://www.fiaformulae.com';

// Venue pages whose address is not the city name run together ("Mexico City" → mexicocity) or hyphenated.
const SLUGS = { London: ['great-britain', 'london'] };

// Venue → IANA time zone. Single-zone countries are covered by COUNTRY_ZONES; cities in countries with
// several zones (US, Brazil, Mexico…) must be listed here, or that venue's rounds are skipped with an error
// in the import log.
const TIME_ZONES = {
  'Mexico City': 'America/Mexico_City', Austin: 'America/Chicago', Miami: 'America/New_York',
  Portland: 'America/Los_Angeles', 'São Paulo': 'America/Sao_Paulo', 'Sao Paulo': 'America/Sao_Paulo',
  Sanya: 'Asia/Shanghai', Shanghai: 'Asia/Shanghai', Jakarta: 'Asia/Jakarta'
};
const COUNTRY_ZONES = {
  GB: 'Europe/London', DE: 'Europe/Berlin', NL: 'Europe/Amsterdam', ES: 'Europe/Madrid', MC: 'Europe/Monaco',
  IT: 'Europe/Rome', FR: 'Europe/Paris', PT: 'Europe/Lisbon', CH: 'Europe/Zurich', AT: 'Europe/Vienna',
  SA: 'Asia/Riyadh', AE: 'Asia/Dubai', QA: 'Asia/Qatar', BH: 'Asia/Bahrain', JP: 'Asia/Tokyo', CN: 'Asia/Shanghai',
  KR: 'Asia/Seoul', IN: 'Asia/Kolkata', ZA: 'Africa/Johannesburg', MA: 'Africa/Casablanca', CL: 'America/Santiago'
};

const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
const decode = s => String(s).replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#x27;|&#39;/g, "'").replace(/\s+/g, ' ').trim();

export const zoneFor = (city, country) => TIME_ZONES[city] || COUNTRY_ZONES[country] || null;

// Offset of `zone` from UTC (in ms) at instant `ms`.
function offsetAt(ms, zone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric'
  }).formatToParts(new Date(ms)).map(p => [p.type, p.value]));
  return Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second) - ms;
}

// A wall-clock time in `zone` → Date (UTC).
export function zonedToUtc(year, month, day, hour, minute, zone) {
  const wall = Date.UTC(year, month, day, hour, minute);
  let ms = wall - offsetAt(wall, zone);
  ms = wall - offsetAt(ms, zone);          // second pass settles days when the clocks change
  return new Date(ms);
}

// The season from the calendar page's schema.org ItemList.
export function parseCalendar(html) {
  for (const block of html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
    let d; try { d = JSON.parse(block[1]); } catch { continue; }
    if (d?.['@type'] !== 'ItemList' || !Array.isArray(d.itemListElement)) continue;
    return d.itemListElement.map(li => {
      const e = li.item || {};
      const address = e.location?.address || {};
      return {
        round: Number(li.position) || Number(String(e.name).match(/^R(\d+)/)?.[1]) || null,
        name: String(e.name || '').replace(/^R\d+\s+/, '').trim(),
        city: address.addressLocality || e.location?.name || null,
        country: address.addressCountry || null,
        startDate: e.startDate, endDate: e.endDate,
        cancelled: /Cancelled|Postponed/i.test(e.eventStatus || '')
      };
    });
  }
  throw new Error('Formula E: no season calendar found on the calendar page');
}

// Every round table on a venue page: [{ round, date: 'YYYY-MM-DD', rows: [{ name, day, month, from, to }] }]
export function parseScheduleTables(html) {
  const out = [];
  for (const t of html.matchAll(/<table[^>]*>([\s\S]*?)<\/table>/g)) {
    const caption = decode(t[1].match(/<caption[^>]*>([\s\S]*?)<\/caption>/)?.[1] || '');
    const cap = caption.match(/^Round (\d+), (\d{1,2}) ([A-Za-z]+) (\d{4})$/);
    if (!cap) continue;
    const rows = [];
    for (const r of t[1].matchAll(/<tr[^>]*>\s*<th[^>]*scope="row"[^>]*>([\s\S]*?)<\/th>\s*<td[^>]*>([\s\S]*?)<\/td>\s*<td[^>]*>([\s\S]*?)<\/td>/g)) {
      const day = decode(r[2]).match(/(\d{1,2}) ([A-Za-z]{3})/);
      const time = decode(r[3]).match(/(\d{1,2}):(\d{2})\s*[–-]\s*(\d{1,2}):(\d{2})/);
      if (!day || !time) continue;
      rows.push({ name: decode(r[1]), day: +day[1], month: MONTHS[day[2].toLowerCase()], from: [+time[1], +time[2]], to: [+time[3], +time[4]] });
    }
    out.push({ round: +cap[1], year: +cap[4], month: MONTHS[cap[3].slice(0, 3).toLowerCase()], rows });
  }
  return out;
}

const SESSION_NAMES = { 'e prix': ['Race', 'race'], 'e-prix': ['Race', 'race'], race: ['Race', 'race'] };
const kindOf = name => /practice|shakedown/i.test(name) ? 'practice' : /qualif/i.test(name) ? 'qualifying' : /race|prix/i.test(name) ? 'race' : 'other';

export function sessionsFor(round, table, zone) {
  return table.rows.map(row => {
    // The caption's year is the race day's; a December practice before a January race is the year before.
    const year = row.month === 11 && table.month === 0 ? table.year - 1 : table.year;
    const start = zonedToUtc(year, row.month, row.day, row.from[0], row.from[1], zone);
    let end = zonedToUtc(year, row.month, row.day, row.to[0], row.to[1], zone);
    if (end <= start) end = new Date(end.getTime() + 864e5);      // runs past midnight
    const [name, kind] = SESSION_NAMES[row.name.toLowerCase()] || [row.name, kindOf(row.name)];
    return makeSession({ series: 'fe', event: round.name, round: round.round, location: round.city, country: round.country, timeZone: zone, name, kind, startsAt: start, endsAt: end });
  });
}

const slugsFor = city => SLUGS[city] || [...new Set([
  city.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ''),
  city.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
])];

export const formulaE = () => ({
  id: 'fe-official',
  label: 'fiaformulae.com (official)',
  async fetch({ debug }) {
    const rounds = parseCalendar(await get(`${SITE}/en/calendar`, { as: 'text' })).filter(r => !r.cancelled && r.city);
    const venues = [...new Set(rounds.map(r => r.city))];
    const problems = [];
    const perVenue = await mapLimit(venues, 3, async city => {
      const mine = rounds.filter(r => r.city === city);
      const zone = zoneFor(city, mine[0].country);
      if (!zone) { problems.push(`no time zone for ${city}`); return []; }
      for (const slug of slugsFor(city)) {
        const html = await get(`${SITE}/en/${slug}`, { as: 'text', retries: 0 }).catch(() => null);
        if (!html) continue;
        const tables = parseScheduleTables(html).filter(t => mine.some(r => r.round === t.round));
        if (debug) console.log(`[fe] ${city} /en/${slug}: rounds ${tables.map(t => t.round).join(', ') || 'none'}`);
        if (tables.length) return tables.flatMap(t => sessionsFor(mine.find(r => r.round === t.round), t, zone));
      }
      return [];
    });
    if (problems.length) console.warn('[fe] ' + problems.join('; '));
    return perVenue.flat();
  }
});
