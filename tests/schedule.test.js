// Checks the committed data/schedule.json, which the hourly import rewrites. A bad import fails here before
// it is committed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SERIES } from '../lib/series.js';
import { KINDS } from '../lib/session.js';

const schedule = JSON.parse(readFileSync(new URL('../data/schedule.json', import.meta.url), 'utf8'));

test('every series has an entry', () => {
  for (const s of SERIES) {
    const e = schedule.series[s.id];
    assert.ok(e, `missing ${s.id}`);
    assert.ok(['ok', 'fallback', 'stale'].includes(e.status), `${s.id} status ${e.status}`);
    assert.ok(Array.isArray(e.sessions));
  }
});

test('sessions are well formed, sorted and unique', () => {
  const isoUtc = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/;
  const ids = new Set();
  for (const [id, e] of Object.entries(schedule.series)) {
    let last = '';
    for (const s of e.sessions) {
      assert.equal(s.series, id);
      assert.match(s.startsAt, isoUtc, s.id);
      assert.match(s.endsAt, isoUtc, s.id);
      assert.ok(s.endsAt > s.startsAt, `${s.id} ends after it starts`);
      assert.ok(s.startsAt >= last, `${id} sorted`);
      assert.ok(KINDS.includes(s.kind), `${s.id} kind ${s.kind}`);
      assert.ok(s.event && s.name, `${s.id} named`);
      assert.ok(!ids.has(s.id), `duplicate ${s.id}`);
      ids.add(s.id);
      last = s.startsAt;
    }
  }
});

test('every series colour is set and distinct', () => {
  const colours = SERIES.map(s => s.colour.toLowerCase());
  assert.equal(new Set(colours).size, colours.length);
});
