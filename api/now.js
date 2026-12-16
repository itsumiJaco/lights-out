// GET /api/now: the one feed every Lights Out client reads (web page, phone widget, bar display).
//
// It never fetches schedules: those are read from data/schedule.json, which the hourly GitHub Action keeps
// up to date. The only upstream call is the optional live F1 order (OpenF1), made only while an F1 session
// is on. Vercel's CDN caches each response (Vercel-CDN-Cache-Control) for 10 seconds while something is live
// and up to 5 minutes otherwise, so most visits never even run this function.
import { readFileSync } from 'node:fs';
import { SERIES, seriesInfo } from '../lib/series.js';
import { buildNow } from '../lib/now.js';
import { fetchF1Live, openF1Enabled } from '../lib/sources/openf1.js';

const schedule = JSON.parse(readFileSync(new URL('../data/schedule.json', import.meta.url), 'utf8'));
const series = SERIES.map(seriesInfo);

// ?at=2027-03-14T15:30:00Z answers as if it were that moment: for designing the live and next states against
// the real calendar at any time. Previews use the stored schedule only and never call OpenF1.
export function previewTime(url) {
  const at = new URL(url, 'http://x').searchParams.get('at');
  if (!at) return null;
  const d = new Date(at);
  return Number.isNaN(d.getTime()) ? null : d;
}

export async function respond({ now = new Date(), env = process.env, preview = false } = {}) {
  let body = buildNow({ schedule, series, now, preview });
  if (preview) { body.f1Live = { available: false, reason: 'preview' }; return body; }
  if (body.live.some(s => s.series === 'f1')) {
    body.f1Live = await fetchF1Live(env, now);
  } else if (!openF1Enabled(env)) {
    body.f1Live = { available: false, reason: 'disabled' };
  }
  return body;
}

export default async function handler(req, res) {
  try {
    const at = previewTime(req.url || '/');
    const body = await respond(at ? { now: at, preview: true } : {});
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Access-Control-Allow-Origin', '*');
    // Browsers always ask again; Vercel's CDN shares one answer between everyone until it changes.
    res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
    res.setHeader('Vercel-CDN-Cache-Control', `public, max-age=${body.refreshAfter}, stale-while-revalidate=${Math.min(30, body.refreshAfter)}`);
    res.end(JSON.stringify(body));
  } catch (err) {
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify({ error: 'internal', message: err.message }));
  }
}
