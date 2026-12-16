import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseJolpica } from '../lib/sources/jolpica.js';
import { parseSportstimes } from '../lib/sources/sportstimes.js';
import { parseMotoGP } from '../lib/sources/motogp.js';
import { parseRoundPage, roundLinks } from '../lib/sources/fia-feeder.js';
import { parseFormulaESessions, localToUtc } from '../lib/sources/formulae.js';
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

test('Formula E: local times with GMT offsets become UTC', () => {
  assert.equal(localToUtc('2025-12-06', '14:05', '-03:00').toISOString(), '2025-12-06T17:05:00.000Z');
  assert.equal(localToUtc('2026-05-16', '15:00:00', '+02:00').toISOString(), '2026-05-16T13:00:00.000Z');
  assert.equal(localToUtc('2026-01-10', '14:05', '-6').toISOString(), '2026-01-10T20:05:00.000Z');
  assert.equal(localToUtc('2026-01-10', null, '-6'), null);
  const race = { id: 'x', name: 'SAO PAULO E-PRIX', sequence: 1, city: 'São Paulo', country: 'BR', date: '2025-12-06' };
  const out = parseFormulaESessions(race, { sessions: [
    { sessionName: 'Free Practice 1', sessionDate: '2025-12-05', startTime: '16:00', finishTime: '16:30', offsetGMT: '-03:00' },
    { sessionName: 'Qualifying', sessionDate: '2025-12-06', startTime: '10:40', finishTime: '11:55', offsetGMT: '-03:00' },
    { sessionName: 'Race', sessionDate: '2025-12-06', startTime: '14:05', finishTime: '15:05', offsetGMT: '-03:00' }
  ] });
  assert.deepEqual(out.map(s => [s.name, s.kind, s.startsAt]), [
    ['Free Practice 1', 'practice', '2025-12-05T19:00:00Z'], ['Qualifying', 'qualifying', '2025-12-06T13:40:00Z'], ['Race', 'race', '2025-12-06T17:05:00Z']
  ]);
  assert.equal(out[0].event, 'Sao Paulo E-Prix');
  assert.throws(() => parseFormulaESessions(race, { sessions: [{ sessionName: 'Race' }] }), /cannot read session time/);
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
