#!/usr/bin/env node
// Fetches every series' schedule and writes data/schedule.json, which /api/now reads.
//
// Runs hourly in GitHub Actions (.github/workflows/import-schedule.yml) and can be run by hand:
//   node scripts/import-schedule.js            update data/schedule.json
//   node scripts/import-schedule.js --dry-run  fetch and report, write nothing
//   node scripts/import-schedule.js --debug    also print raw samples from sources that need checking
//
// Rules:
// - Each series tries its sources in order and uses the first that returns sessions still to come; if none
//   has any, the first that answered at all (an off-season is not an error).
// - One broken source never breaks another series, and a series whose sources all fail keeps its last good
//   schedule, marked "stale" with the error, so the page still works.
// - The file only changes when a schedule really changes (no run timestamps), so the hourly job commits,
//   and Vercel redeploys, only when there is something new.
import { readFile, writeFile } from 'node:fs/promises';
import { SERIES } from '../lib/series.js';
import { tidy } from '../lib/session.js';
import { withVenue } from '../lib/venues.js';

const FILE = new URL('../data/schedule.json', import.meta.url);
const args = new Set(process.argv.slice(2));
const debug = args.has('--debug'), dryRun = args.has('--dry-run');

const now = new Date();
const years = [now.getUTCFullYear(), now.getUTCFullYear() + 1];
// Keep sessions from the start of the current month on: enough for anything live, and the cut-off only
// moves once a month, so it does not cause a commit every hour.
const cutoff = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();

const previous = await readFile(FILE, 'utf8').then(JSON.parse).catch(() => ({ series: {} }));

async function importSeries(series) {
  const errors = [];
  const answered = [];
  for (const source of series.sources) {
    try {
      const sessions = tidy(await source.fetch({ series: series.id, years, debug })).filter(s => s.endsAt >= cutoff).map(withVenue);
      answered.push({ source, sessions });
      if (sessions.some(s => s.endsAt > now.toISOString())) break;
    } catch (err) {
      errors.push(`${source.label}: ${err.message}`);
      if (debug) console.error(err);
    }
  }
  const pick = answered.find(a => a.sessions.some(s => s.endsAt > now.toISOString())) || answered[0];
  const prev = previous.series?.[series.id];
  if (!pick) {
    // Every source failed: keep what we had.
    return {
      ...(prev || { sessions: [] }),
      status: 'stale',
      error: errors.join(' | '),
      failingSince: prev?.failingSince || now.toISOString()
    };
  }
  return {
    source: pick.source.id,
    sourceLabel: pick.source.label,
    status: pick.source === series.sources[0] ? 'ok' : 'fallback',
    error: pick.source === series.sources[0] ? null : (errors.join(' | ') || 'primary source had no upcoming sessions'),
    failingSince: null,
    sessions: pick.sessions
  };
}

const results = await Promise.all(SERIES.map(async s => [s.id, await importSeries(s)]));

const strip = entry => { const { updatedAt, ...rest } = entry || {}; return JSON.stringify(rest); };
const next = { schema: 1, series: {} };
for (const [id, entry] of results) {
  const prev = previous.series?.[id];
  // updatedAt marks when this series' schedule last changed, not when the job last ran.
  const updatedAt = prev && strip(prev) === strip(entry) ? prev.updatedAt : now.toISOString();
  next.series[id] = { ...entry, updatedAt };
}

for (const [id, e] of Object.entries(next.series)) {
  const upcoming = e.sessions.filter(s => s.endsAt > now.toISOString());
  const line = `${id.padEnd(7)} ${e.status.padEnd(8)} ${String(e.sourceLabel || '-').padEnd(34)} ${String(e.sessions.length).padStart(4)} sessions, ${String(upcoming.length).padStart(4)} to come` +
    (upcoming[0] ? `, next ${upcoming[0].startsAt} ${upcoming[0].event} ${upcoming[0].name}` : '');
  console.log(line);
  if (e.error) console.log(`        note: ${e.error}`);
}

const noZone = [...new Set(Object.values(next.series).flatMap(e => e.sessions).filter(s => !s.timeZone).map(s => `${s.series}: ${s.location}`))];
if (noZone.length) console.log(`No venue time zone (add to lib/venues.js): ${noZone.join(', ')}`);

const text = JSON.stringify(next, null, 1) + '\n';
const before = JSON.stringify(previous, null, 1) + '\n';
if (dryRun) console.log('Dry run: nothing written.');
else if (text === before) console.log('No schedule changes.');
else { await writeFile(FILE, text); console.log('Wrote data/schedule.json'); }
