// Works out what Lights Out shows at a given moment, from the stored schedule. A pure function (no fetching,
// no clock of its own), so it can be tested at any instant and runs the same in /api/now and the tests.
//
// States:
//   live   a session is on now (by the published schedule: start ≤ now < end)
//   next   nothing live, and the next session starts within NEXT_WINDOW_HOURS
//   quiet  nothing on soon: clients show the upcoming schedule
export const NEXT_WINDOW_HOURS = 72;
export const LIVE_REFRESH_SECONDS = 10;
export const IDLE_REFRESH_SECONDS = 300;
const UPCOMING_COUNT = 20;
const EVENT_COUNT = 12;
const SERIES_EVENT_COUNT = 8;

// Race weekends still to come (or under way): sessions grouped by series and event, in start order.
function groupEvents(sessions) {
  const map = new Map();
  for (const s of sessions) {
    const key = `${s.series}|${s.round ?? ''}|${s.event}`;
    if (!map.has(key)) map.set(key, { series: s.series, seriesName: s.seriesName, seriesShort: s.seriesShort, colour: s.colour, event: s.event, round: s.round, location: s.location, country: s.country, circuit: s.circuit ?? null, timeZone: s.timeZone ?? null, startsAt: s.startsAt, endsAt: s.endsAt, main: null, sessions: [] });
    const e = map.get(key);
    e.sessions.push({ id: s.id, name: s.name, kind: s.kind, startsAt: s.startsAt, endsAt: s.endsAt });
    if (s.endsAt > e.endsAt) e.endsAt = s.endsAt;
  }
  return [...map.values()].map(e => {
    // The headline session: the last race of the weekend, else its last session.
    const races = e.sessions.filter(x => x.kind === 'race');
    e.main = (races.length ? races : e.sessions).at(-1);
    return e;
  }).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}

export function buildNow({ schedule, series, now = new Date(), f1Live = null, preview = false }) {
  const t = now.getTime();
  const info = Object.fromEntries(series.map(s => [s.id, s]));
  const decorate = s => ({ ...s, seriesName: info[s.series]?.name ?? s.series, seriesShort: info[s.series]?.short ?? s.series, colour: info[s.series]?.colour ?? null });

  const all = series.flatMap(s => schedule.series?.[s.id]?.sessions ?? []).map(decorate)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const start = s => Date.parse(s.startsAt), end = s => Date.parse(s.endsAt);
  const live = all.filter(s => start(s) <= t && t < end(s));
  const upcoming = all.filter(s => start(s) > t);
  const next = upcoming[0] ?? null;
  const windowMs = NEXT_WINDOW_HOURS * 3600e3;
  const state = live.length ? 'live' : next && start(next) - t <= windowMs ? 'next' : 'quiet';

  // When does the answer change? The next session start, a live session's end, or the next session entering
  // the "next" window. Caches and clients refresh then, or every IDLE_REFRESH_SECONDS, whichever is sooner.
  const changes = [...live.map(end), ...(next ? [start(next), start(next) - windowMs] : [])].filter(x => x > t);
  const untilChange = changes.length ? Math.ceil((Math.min(...changes) - t) / 1000) : IDLE_REFRESH_SECONDS;
  const refreshAfter = state === 'live' ? LIVE_REFRESH_SECONDS : Math.max(5, Math.min(IDLE_REFRESH_SECONDS, untilChange));

  return {
    version: 1,
    generatedAt: now.toISOString(),
    preview,
    state,
    refreshAfter,
    nextWindowHours: NEXT_WINDOW_HOURS,
    live,
    next,
    series: series.map(s => {
      const entry = schedule.series?.[s.id];
      // Whole weekends (finished sessions included, for the weekend strip) that are not over yet.
      const weekends = groupEvents(all.filter(x => x.series === s.id)).filter(e => Date.parse(e.endsAt) > t);
      return {
        id: s.id, name: s.name, short: s.short, colour: s.colour,
        status: entry ? entry.status : 'missing',
        source: entry?.sourceLabel ?? null,
        updatedAt: entry?.updatedAt ?? null,
        live: live.find(x => x.series === s.id) ?? null,
        next: upcoming.find(x => x.series === s.id) ?? null,
        eventsAhead: weekends.length,
        events: weekends.slice(0, SERIES_EVENT_COUNT)
      };
    }),
    upcoming: upcoming.slice(0, UPCOMING_COUNT),
    events: groupEvents(all).filter(e => Date.parse(e.endsAt) > t).slice(0, EVENT_COUNT),
    f1Live
  };
}
