// The one session shape every source produces, and every client reads.
//
//   { id, series, event, round, location, country, circuit, timeZone, name, kind, startsAt, endsAt }
//
// kind is one of: practice, qualifying, sprint, race, other (lets the design treat races differently).
// startsAt / endsAt are ISO 8601 UTC strings. When a source gives no end time, the end is estimated from
// a typical duration for that kind of session (see DEFAULT_MINUTES). circuit and timeZone (the track's IANA
// zone) come from the source or from lib/venues.js, and may be null.

export const KINDS = ['practice', 'qualifying', 'sprint', 'race', 'other'];

const DEFAULT_MINUTES = { practice: 60, qualifying: 60, sprint: 45, race: 120, other: 60 };

export const slug = s => String(s ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const SMALL_WORDS = new Set(['of', 'the', 'and', 'de', 'di', 'del', 'la']);
export const titleCase = s => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
  .split(' ').map((w, i) => (i > 0 && SMALL_WORDS.has(w)) ? w : w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

// 'ASIA/BANGKOK' → 'Asia/Bangkok'; unknown zones → null.
export function canonicalZone(zone) {
  if (!zone) return null;
  try { return new Intl.DateTimeFormat('en', { timeZone: zone }).resolvedOptions().timeZone; } catch { return null; }
}

const iso = d => new Date(d).toISOString().replace('.000Z', 'Z');

export function makeSession({ series, event, round = null, location = null, country = null, circuit = null, timeZone = null, name, kind, startsAt, endsAt = null, minutes = null }) {
  const start = new Date(startsAt);
  if (!name || Number.isNaN(start.getTime())) return null;
  if (!KINDS.includes(kind)) kind = 'other';
  let end = endsAt ? new Date(endsAt) : null;
  if (!end || Number.isNaN(end.getTime()) || end <= start) end = new Date(start.getTime() + (minutes || DEFAULT_MINUTES[kind]) * 60000);
  return {
    id: `${series}-${iso(start).slice(0, 10)}-${slug(event)}-${slug(name)}`,
    series, event, round: round == null ? null : Number(round), location, country, circuit, timeZone: canonicalZone(timeZone),
    name, kind, startsAt: iso(start), endsAt: iso(end)
  };
}

// Sort by start time, drop duplicates (same id), keep only valid sessions.
export function tidy(sessions) {
  const seen = new Map();
  for (const s of sessions) if (s && !seen.has(s.id)) seen.set(s.id, s);
  return [...seen.values()].sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.id.localeCompare(b.id));
}
