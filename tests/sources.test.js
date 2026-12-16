import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseJolpica } from '../lib/sources/jolpica.js';
import { parseSportstimes } from '../lib/sources/sportstimes.js';
import { parseMotoGP } from '../lib/sources/motogp.js';
import { parseRoundPage, roundLinks } from '../lib/sources/fia-feeder.js';
import { parseCalendar, parseScheduleTables, sessionsFor, zonedToUtc, zoneFor } from '../lib/sources/formulae.js';
import { buildOrder } from '../lib/sources/openf1.js';
import { makeSession, titleCase } from '../lib/session.js';

const fixture = name => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

test('Jolpica: every session of a sprint weekend, in UTC, with estimated ends', () => {
  const out = parseJolpica(JSON.parse(fixture('jolpica.json')));
  assert.deepEqual(out.map(s => s.name), ['Practice 1', 'Sprint Qualifying', 'Sprint', 'Qualifying', 'Race']);
  const race = out.at(-1);
  assert.equal(race.event, 'Chinese Grand Prix');
  assert.equal(race.startsAt, '2026-03-15T07:00:00Z');
  assert.equal(race.endsAt, '2026-03-15T09:00:00Z');
  assert.equal(race.kind, 'race');
});

test('sportstimes: names, kinds and lengths from config', () => {
  const out = parseSportstimes(JSON.parse(fixture('sportstimes-f1.json')), { series: 'f1', lengths: { fp1: 60, gp: 120 } });
  assert.equal(out[0].event, 'Bahrain Grand Prix');
  assert.equal(out[0].name, 'Practice 1');
  assert.equal(out.at(-1).name, 'Race');
  assert.equal(out.at(-1).endsAt, '2027-03-14T17:00:00Z');
  const f2 = parseSportstimes({ races: [{ name: 'Abu Dhabi', round: 14, sessions: { sprint: '2026-12-05T12:15:00Z', feature: '2026-12-06T09:15:00Z' } }] }, { series: 'f2' });
  assert.deepEqual(f2.map(s => [s.name, s.kind]), [['Sprint', 'sprint'], ['Feature Race', 'race']]);
});

test('MotoGP: MotoGP class only, tests skipped, races given a length', () => {
  const out = parseMotoGP(JSON.parse(fixture('motogp-events.json')));
  assert.deepEqual(out.map(s => s.name), ['Practice 1', 'Sprint', 'Race']);
  assert.equal(out[0].event, 'Grand Prix of Thailand');
  assert.equal(out[0].startsAt, '2027-03-05T05:00:00Z');
  assert.equal(out[0].endsAt, '2027-03-05T05:45:00Z');
  const race = out.at(-1);
  assert.equal(race.startsAt, '2027-03-07T08:00:00Z');
  assert.equal(race.endsAt, '2027-03-07T08:50:00Z', 'start = end in the source, so a typical length is used');
});

test('F2/F3: round links and JSON-LD sessions, sprint then feature', () => {
  assert.deepEqual(roundLinks('<a href="/en/racing/2026/madrid">x</a><a href="/en/racing/2026/madrid">y</a><a href="/en/racing/2026/baku">', 2026),
    ['/en/racing/2026/madrid', '/en/racing/2026/baku']);
  const out = parseRoundPage(fixture('f2-round.html'), { series: 'f2' });
  assert.deepEqual(out.map(s => [s.name, s.kind]), [['Practice', 'practice'], ['Qualifying', 'qualifying'], ['Sprint Race', 'sprint'], ['Feature Race', 'race']]);
  assert.equal(out[0].event, 'Madrid');
  assert.equal(out[0].endsAt, '2026-09-11T09:50:00Z');
  assert.deepEqual(parseRoundPage('<html>no data</html>', { series: 'f2' }), []);
});

test('Formula E: season calendar from the schema.org list', () => {
  const rounds = parseCalendar(fixture('fe-calendar.html'));
  assert.deepEqual(rounds.map(r => [r.round, r.name, r.city, r.country]), [
    [1, 'Mexico City E-Prix', 'Mexico City', 'MX'], [8, 'Monaco E-Prix', 'Monaco', 'MC'], [9, 'Monaco E-Prix', 'Monaco', 'MC']
  ]);
  assert.throws(() => parseCalendar('<html></html>'), /no season calendar/);
});

test('Formula E: venue tables, track time to UTC, double-headers kept apart', () => {
  const tables = parseScheduleTables(fixture('fe-venue.html'));
  assert.deepEqual(tables.map(t => [t.round, t.rows.length]), [[8, 3], [9, 2]], "the page does not list round 9's race yet");
  const rounds = parseCalendar(fixture('fe-calendar.html'));
  const zone = zoneFor('Monaco', 'MC');
  assert.equal(zone, 'Europe/Monaco');
  const r8 = sessionsFor(rounds.find(r => r.round === 8), tables[0], zone);
  assert.deepEqual(r8.map(s => [s.name, s.kind, s.startsAt, s.endsAt]), [
    ['Practice 1', 'practice', '2027-05-01T05:30:00Z', '2027-05-01T06:15:00Z'],
    ['Qualifying', 'qualifying', '2027-05-01T08:00:00Z', '2027-05-01T09:10:00Z'],
    ['Race', 'race', '2027-05-01T13:00:00Z', '2027-05-01T14:00:00Z']
  ], 'Monaco in May is UTC+2');
  const r9 = sessionsFor(rounds.find(r => r.round === 9), tables[1], zone);
  assert.equal(r9[0].round, 9);
  assert.notEqual(r8[0].id, r9[0].id);
});

test('Formula E: time zones and clock changes', () => {
  assert.equal(zonedToUtc(2027, 0, 16, 15, 5, 'America/Mexico_City').toISOString(), '2027-01-16T21:05:00.000Z');
  assert.equal(zonedToUtc(2027, 4, 29, 15, 0, 'Europe/London').toISOString(), '2027-05-29T14:00:00.000Z');
  assert.equal(zonedToUtc(2027, 0, 16, 15, 0, 'Europe/London').toISOString(), '2027-01-16T15:00:00.000Z');
  assert.equal(zoneFor('Austin', 'US'), 'America/Chicago');
  assert.equal(zoneFor('Somewhere', 'US'), null, 'multi-zone countries need the city listed');
  // A December session before a January race belongs to the year before.
  const t = { round: 1, year: 2027, month: 0, rows: [{ name: 'Practice 1', day: 31, month: 11, from: [10, 0], to: [11, 0] }] };
  assert.equal(sessionsFor({ name: 'X', round: 1 }, t, 'Europe/London')[0].startsAt, '2026-12-31T10:00:00Z');
});

test('OpenF1: latest position per driver, joined with drivers and gaps', () => {
  const order = buildOrder({
    positions: [
      { driver_number: 1, position: 1, date: '2026-12-06T13:01:00Z' }, { driver_number: 4, position: 2, date: '2026-12-06T13:01:00Z' },
      { driver_number: 1, position: 2, date: '2026-12-06T13:20:00Z' }, { driver_number: 4, position: 1, date: '2026-12-06T13:20:00Z' }
    ],
    drivers: [{ driver_number: 1, name_acronym: 'NOR', team_name: 'McLaren', team_colour: 'F47600' }, { driver_number: 4, name_acronym: 'PIA', team_name: 'McLaren' }],
    intervals: [{ driver_number: 1, gap_to_leader: 1.234, interval: 1.234, date: '2026-12-06T13:20:00Z' }]
  });
  assert.deepEqual(order.map(r => r.code), ['PIA', 'NOR']);
  assert.equal(order[1].gapToLeader, 1.234);
  assert.equal(order[1].teamColour, '#F47600');
});

test('session helpers', () => {
  assert.equal(titleCase('GRAND PRIX OF SAN MARINO AND THE RIMINI RIVIERA'), 'Grand Prix of San Marino and the Rimini Riviera');
  assert.equal(makeSession({ series: 'f1', event: 'X', name: 'Race', kind: 'race', startsAt: 'not a date' }), null);
  const odd = makeSession({ series: 'f1', event: 'X', name: 'Y', kind: 'weird', startsAt: '2027-01-01T10:00:00Z', endsAt: '2027-01-01T09:00:00Z' });
  assert.equal(odd.kind, 'other');
  assert.equal(odd.endsAt, '2027-01-01T11:00:00Z', 'an end before the start is replaced by an estimate');
});
