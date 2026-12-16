import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNow, NEXT_WINDOW_HOURS, LIVE_REFRESH_SECONDS, IDLE_REFRESH_SECONDS } from '../lib/now.js';
import { makeSession } from '../lib/session.js';

const series = [
  { id: 'f1', name: 'Formula 1', short: 'F1', colour: '#f00' },
  { id: 'motogp', name: 'MotoGP', short: 'MotoGP', colour: '#fa0' }
];
const s = (seriesId, event, name, kind, startsAt, minutes) => makeSession({ series: seriesId, event, name, kind, startsAt, minutes });
const schedule = { series: {
  f1: { status: 'ok', sourceLabel: 'test', sessions: [
    s('f1', 'Bahrain Grand Prix', 'Qualifying', 'qualifying', '2027-03-13T16:00:00Z', 60),
    s('f1', 'Bahrain Grand Prix', 'Race', 'race', '2027-03-14T15:00:00Z', 120)
  ] },
  motogp: { status: 'stale', sourceLabel: 'test', sessions: [
    s('motogp', 'Grand Prix of Qatar', 'Race', 'race', '2027-03-14T16:00:00Z', 50)
  ] }
} };
const at = iso => buildNow({ schedule, series, now: new Date(iso) });

test('quiet when nothing starts within the window', () => {
  const r = at('2027-01-01T00:00:00Z');
  assert.equal(r.state, 'quiet');
  assert.equal(r.next.name, 'Qualifying');
  assert.equal(r.refreshAfter, IDLE_REFRESH_SECONDS);
  assert.equal(r.events.length, 2);
  assert.equal(r.events[0].main.name, 'Race', 'the race is the headline session of a weekend');
});

test('next inside the window, with the refresh landing on the next change', () => {
  const r = at('2027-03-13T15:58:00Z');
  assert.equal(r.state, 'next');
  assert.equal(r.next.event, 'Bahrain Grand Prix');
  assert.equal(r.refreshAfter, 120, 'refreshes exactly when qualifying starts');
  assert.ok(NEXT_WINDOW_HOURS >= 24);
});

test('the window edge is a state change too', () => {
  const r = at(new Date(Date.parse('2027-03-13T16:00:00Z') - NEXT_WINDOW_HOURS * 3600e3 - 100e3).toISOString());
  assert.equal(r.state, 'quiet');
  assert.equal(r.refreshAfter, 100);
});

test('live, including two series at once', () => {
  const r = at('2027-03-14T16:10:00Z');
  assert.equal(r.state, 'live');
  assert.deepEqual(r.live.map(x => x.series), ['f1', 'motogp']);
  assert.equal(r.refreshAfter, LIVE_REFRESH_SECONDS);
  assert.equal(r.series.find(x => x.id === 'f1').live.name, 'Race');
  assert.equal(r.series.find(x => x.id === 'motogp').status, 'stale');
  assert.equal(r.live[0].colour, '#f00', 'sessions carry their series colour for simple clients');
});

test('a session is over at its end time', () => {
  const r = at('2027-03-14T17:00:00Z');
  assert.equal(r.live.length, 0);
  assert.equal(r.state, 'quiet');
  assert.equal(r.next, null);
});

test('a series with no schedule is reported, not fatal', () => {
  const r = buildNow({ schedule: { series: {} }, series, now: new Date('2027-01-01T00:00:00Z') });
  assert.equal(r.state, 'quiet');
  assert.ok(r.series.every(x => x.status === 'missing'));
});
