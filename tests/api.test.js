import { test } from 'node:test';
import assert from 'node:assert/strict';
import handler, { respond, previewTime } from '../api/now.js';

// A minimal stand-in for Node's response object, as Vercel passes it.
function call(url) {
  return new Promise(resolve => {
    const headers = {};
    const res = { statusCode: 0, setHeader: (k, v) => { headers[k.toLowerCase()] = v; }, end: body => resolve({ status: res.statusCode, headers, body: JSON.parse(body) }) };
    handler({ url, headers: {} }, res);
  });
}

test('GET /api/now answers with a state and CDN caching', async () => {
  const r = await call('/api/now');
  assert.equal(r.status, 200);
  assert.ok(['live', 'next', 'quiet'].includes(r.body.state));
  assert.equal(r.body.series.length, 5);
  assert.match(r.headers['vercel-cdn-cache-control'], /max-age=\d+/);
  assert.equal(r.headers['access-control-allow-origin'], '*');
  assert.equal(r.body.preview, false);
});

test('?at= previews a moment without calling OpenF1', async () => {
  assert.equal(previewTime('/api/now?at=2027-03-14T15:30:00Z').toISOString(), '2027-03-14T15:30:00.000Z');
  assert.equal(previewTime('/api/now?at=nonsense'), null);
  assert.equal(previewTime('/api/now'), null);
  const r = await call('/api/now?at=2027-03-14T15:30:00Z');
  assert.equal(r.body.preview, true);
  assert.equal(r.body.generatedAt, '2027-03-14T15:30:00.000Z');
  assert.equal(r.body.f1Live.reason, 'preview');
});

test('live F1 order is off without OpenF1 credentials', async () => {
  const body = await respond({ env: {} });
  assert.equal(body.f1Live.available, false);
});
