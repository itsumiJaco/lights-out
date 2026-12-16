// Community calendars from sportstimes/f1 (https://github.com/sportstimes/f1, MIT licence), the data behind
// f1calendar.com and its sister sites. Hand-maintained JSON on GitHub, one file per series per year, with a
// config.json per series that gives each session's typical length. Used as the fallback for every series.
import { get } from '../http.js';
import { makeSession } from '../session.js';

const BASE = 'https://raw.githubusercontent.com/sportstimes/f1/main/_db';

// sportstimes session key → our name and kind. Keys not listed fall back to a tidied version of the key.
const NAMES = {
  fp1: ['Practice 1', 'practice'], fp2: ['Practice 2', 'practice'], fp3: ['Practice 3', 'practice'],
  practice: ['Practice', 'practice'], practice1: ['Practice 1', 'practice'], practice2: ['Practice 2', 'practice'],
  practice3: ['Practice 3', 'practice'], warmup: ['Warm Up', 'practice'],
  qualifying: ['Qualifying', 'qualifying'], qualifying1: ['Qualifying 1', 'qualifying'], qualifying2: ['Qualifying 2', 'qualifying'],
  sprintQualifying: ['Sprint Qualifying', 'qualifying'],
  sprint: ['Sprint', 'sprint'], feature: ['Feature Race', 'race'], gp: ['Race', 'race'], race: ['Race', 'race']
};
// Their F1 files name rounds by country adjective ("Bahrain"); the other series already have full names.
const EVENT_SUFFIX = { f1: ' Grand Prix' };
// Their folder names, where they differ from our series ids.
const FOLDER = {};

export function parseSportstimes(json, { series, lengths = {} }) {
  if (!Array.isArray(json?.races)) throw new Error('sportstimes: unexpected response shape');
  const out = [];
  for (const r of json.races) {
    if (r.tbc || r.canceled || r.cancelled) continue;
    let event = String(r.name || '').trim();
    const suffix = EVENT_SUFFIX[series];
    if (suffix && !event.toLowerCase().endsWith(suffix.trim().toLowerCase())) event += suffix;
    for (const [key, time] of Object.entries(r.sessions || {})) {
      const [name, kind] = NAMES[key] || [key.replace(/([a-z])([A-Z0-9])/g, '$1 $2').replace(/^./, c => c.toUpperCase()), 'other'];
      out.push(makeSession({ series, event, round: r.round, location: r.location ?? null, name, kind, startsAt: time, minutes: lengths[key] }));
    }
  }
  return out;
}

export const sportstimes = folder => ({
  id: 'sportstimes',
  label: 'sportstimes/f1 community calendars',
  async fetch({ series, years }) {
    const dir = folder || FOLDER[series] || series;
    const config = await get(`${BASE}/${dir}/config.json`).catch(() => ({}));
    const results = await Promise.allSettled(years.map(y => get(`${BASE}/${dir}/${y}.json`)));
    if (results.every(r => r.status === 'rejected')) throw results[0].reason;
    return results.flatMap(r => r.status === 'fulfilled' ? parseSportstimes(r.value, { series, lengths: config.sessionLengths || {} }) : []);
  }
});
