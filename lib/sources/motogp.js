// MotoGP schedule from the official motogp.com backend (api.motogp.pulselive.com). No key needed.
// /events?seasonYear=YYYY returns every event with its `broadcasts`: one entry per session per class, with
// start and end times. We keep the MotoGP class (acronym MGP) and skip tests.
import { get } from '../http.js';
import { makeSession, titleCase } from '../session.js';

const BASE = 'https://api.motogp.pulselive.com/motogp/v1';

// Session short name → our name, kind and typical minutes (used when the end time equals the start time,
// as it does for races).
const SESSIONS = {
  FP1: ['Practice 1', 'practice', 45], FP2: ['Practice 2', 'practice', 45], FP3: ['Practice 3', 'practice', 30],
  FP: ['Practice', 'practice', 60], PR: ['Practice', 'practice', 60], WUP: ['Warm Up', 'practice', 10],
  Q1: ['Qualifying 1', 'qualifying', 15], Q2: ['Qualifying 2', 'qualifying', 15], SPQ: ['Sprint Qualifying', 'qualifying', 15],
  SPR: ['Sprint', 'sprint', 30], RAC: ['Race', 'race', 50]
};
const KIND_FALLBACK = { PRACTICE: 'practice', QUALIFYING: 'qualifying', RACE: 'race' };

export function parseMotoGP(events) {
  if (!Array.isArray(events)) throw new Error('MotoGP: unexpected response shape');
  const out = [];
  for (const e of events) {
    if (e.test || e.kind === 'TEST' || String(e.status).toUpperCase() === 'CANCELLED') continue;
    const event = titleCase(e.name);
    for (const b of e.broadcasts || []) {
      if (b.type !== 'SESSION' || b.category?.acronym !== 'MGP') continue;
      const known = SESSIONS[b.shortname];
      const [name, kind, minutes] = known || [titleCase(b.name), KIND_FALLBACK[b.kind] || 'other', 45];
      out.push(makeSession({
        series: 'motogp', event, round: e.sequence ?? null,
        location: e.circuit?.city ?? null, country: e.circuit?.country ?? null,
        circuit: e.circuit?.name ?? null, timeZone: e.time_zone ?? null,
        name, kind, minutes, startsAt: b.date_start, endsAt: b.date_end
      }));
    }
  }
  return out;
}

export const motogp = () => ({
  id: 'motogp-official',
  label: 'motogp.com (official)',
  async fetch({ years }) {
    const results = await Promise.allSettled(years.map(y => get(`${BASE}/events?seasonYear=${y}`, { timeout: 30000 })));
    if (results.every(r => r.status === 'rejected')) throw results[0].reason;
    return results.flatMap(r => r.status === 'fulfilled' ? parseMotoGP(r.value) : []);
  }
});
