// Formula E schedule from the official fiaformulae.com backend (api.formula-e.pulselive.com). No key needed.
// Formula E calls a season a "championship": /championships lists them with a status (Past, Present/Live,
// Future); /races?championshipId= lists its rounds; /races/{id}/sessions lists one round's sessions with a
// local date, local start and finish times and the GMT offset.
//
// This host could not be reached from the sandbox the app was built in, so the session parser is written
// defensively and was checked against the live API in GitHub Actions. If it cannot read a session it throws,
// and the importer falls back to the sportstimes calendar.
import { get, mapLimit } from '../http.js';
import { makeSession, titleCase } from '../session.js';

const BASE = 'https://api.formula-e.pulselive.com/formula-e/v1';

const kindOf = name => {
  const n = name.toLowerCase();
  if (/practice|fp\d|shakedown/.test(n)) return 'practice';
  if (/qualif|duel|group|final|semi|quarter/.test(n)) return 'qualifying';
  if (/race/.test(n)) return 'race';
  return 'other';
};

// "2025-12-06" + "16:03" + "-03:00" → Date. Accepts "HH:MM" or "HH:MM:SS" times and offsets like "-03:00",
// "-3", "+0530" or "GMT-3".
export function localToUtc(date, time, offset) {
  if (!date || !time) return null;
  const m = String(offset ?? '0').replace(/^(GMT|UTC)/i, '').match(/^([+-])?(\d{1,2}):?(\d{2})?$/);
  if (!m) return null;
  const sign = m[1] === '-' ? '-' : '+';
  const off = `${sign}${m[2].padStart(2, '0')}:${m[3] || '00'}`;
  const t = String(time).length === 5 ? `${time}:00` : String(time);
  const d = new Date(`${date}T${t}${off}`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function parseFormulaESessions(race, json) {
  const list = Array.isArray(json) ? json : json?.sessions;
  if (!Array.isArray(list)) throw new Error('Formula E: unexpected sessions shape ' + JSON.stringify(json).slice(0, 300));
  const event = titleCase(race.name || race.city || 'E-Prix').replace(/E-?prix/i, 'E-Prix');
  const out = [];
  for (const s of list) {
    const name = String(s.sessionName ?? s.name ?? '').trim();
    if (!name || s.cancelled === true) continue;
    const date = s.sessionDate ?? s.date ?? race.date;
    const offset = s.offsetGMT ?? s.offset ?? race.offsetGMT;
    const start = s.startTimeUtc ?? s.startTimeUTC ?? localToUtc(date, s.startTime, offset);
    const end = s.finishTimeUtc ?? s.finishTimeUTC ?? localToUtc(date, s.finishTime ?? s.endTime, offset);
    if (!start) throw new Error('Formula E: cannot read session time ' + JSON.stringify(s).slice(0, 300));
    out.push(makeSession({
      series: 'fe', event, round: race.sequence ?? null, location: race.city ?? null, country: race.country ?? null,
      name: titleCase(name), kind: kindOf(name), startsAt: start, endsAt: end
    }));
  }
  return out;
}

export const formulaE = () => ({
  id: 'fe-official',
  label: 'fiaformulae.com (official)',
  async fetch({ debug }) {
    const champs = await get(`${BASE}/championships`);
    const list = (champs.championships || champs || []).filter(c => !/past/i.test(c.status || ''));
    if (!list.length) throw new Error('Formula E: no current or future championship listed');
    const out = [];
    for (const c of list) {
      const races = (await get(`${BASE}/races?championshipId=${c.id}&pageSize=50`)).races || [];
      const sessions = await mapLimit(races, 3, async race => {
        const json = await get(`${BASE}/races/${race.id}/sessions?groupQualifyings=true&onlyActualEvents=true`);
        if (debug) console.log('[fe] sample', JSON.stringify(json).slice(0, 600));
        return parseFormulaESessions(race, json);
      });
      out.push(...sessions.flat());
    }
    return out;
  }
});
