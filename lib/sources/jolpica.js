// F1 schedule from Jolpica (https://github.com/jolpica/jolpica-f1), the community successor of the Ergast API.
// One request per season returns every round with its session start times in UTC.
import { get } from '../http.js';
import { makeSession } from '../session.js';

const BASE = 'https://api.jolpi.ca/ergast/f1';

// Jolpica key → our name, kind and a typical duration in minutes (Jolpica gives no end times).
const SESSIONS = [
  ['FirstPractice', 'Practice 1', 'practice', 60],
  ['SecondPractice', 'Practice 2', 'practice', 60],
  ['ThirdPractice', 'Practice 3', 'practice', 60],
  ['SprintQualifying', 'Sprint Qualifying', 'qualifying', 45],
  ['SprintShootout', 'Sprint Qualifying', 'qualifying', 45],
  ['Sprint', 'Sprint', 'sprint', 45],
  ['Qualifying', 'Qualifying', 'qualifying', 60]
];

const at = (d, t) => d ? `${d}T${t || '00:00:00Z'}` : null;

export function parseJolpica(json) {
  const races = json?.MRData?.RaceTable?.Races;
  if (!Array.isArray(races)) throw new Error('Jolpica: unexpected response shape');
  const out = [];
  for (const r of races) {
    const base = {
      series: 'f1', event: r.raceName, round: r.round,
      location: r.Circuit?.Location?.locality ?? null, country: r.Circuit?.Location?.country ?? null
    };
    for (const [key, name, kind, minutes] of SESSIONS) {
      if (r[key]?.date && r[key]?.time) out.push(makeSession({ ...base, name, kind, minutes, startsAt: at(r[key].date, r[key].time) }));
    }
    if (r.date && r.time) out.push(makeSession({ ...base, name: 'Race', kind: 'race', minutes: 120, startsAt: at(r.date, r.time) }));
  }
  return out;
}

export const jolpica = () => ({
  id: 'jolpica',
  label: 'Jolpica F1 API',
  async fetch({ years }) {
    const results = await Promise.allSettled(years.map(y => get(`${BASE}/${y}.json?limit=100`)));
    if (results.every(r => r.status === 'rejected')) throw results[0].reason;
    return results.flatMap(r => r.status === 'fulfilled' ? parseJolpica(r.value) : []);
  }
});
