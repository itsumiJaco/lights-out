// Live F1 running order from OpenF1 (https://openf1.org). Live data needs their paid tier, so this is off
// unless OPENF1_USERNAME and OPENF1_PASSWORD are set in the Vercel project's environment variables.
// Only /api/now calls this, only while the schedule says an F1 session is on, and Vercel's CDN caches the
// response for LIVE_REFRESH_SECONDS, so OpenF1 is asked at most about once per 10 seconds however many
// people are watching.
const BASE = 'https://api.openf1.org';

export const openF1Enabled = (env = process.env) => Boolean(env.OPENF1_USERNAME && env.OPENF1_PASSWORD);

let token = null, tokenExpires = 0;
let cached = null, cachedAt = 0;

async function getToken(env) {
  if (token && Date.now() < tokenExpires - 60e3) return token;
  const res = await fetch(`${BASE}/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ username: env.OPENF1_USERNAME, password: env.OPENF1_PASSWORD }),
    signal: AbortSignal.timeout(4000)
  });
  if (!res.ok) throw new Error(`OpenF1 sign-in failed (HTTP ${res.status})`);
  const json = await res.json();
  token = json.access_token;
  tokenExpires = Date.now() + (Number(json.expires_in) || 3600) * 1000;
  return token;
}

async function api(path, auth) {
  const res = await fetch(BASE + path, { headers: { Authorization: `Bearer ${auth}`, Accept: 'application/json' }, signal: AbortSignal.timeout(4000) });
  if (!res.ok) throw new Error(`OpenF1 HTTP ${res.status} for ${path.split('?')[0]}`);
  return res.json();
}

// Latest position per driver, joined with driver details and (in races) the latest gaps.
export function buildOrder({ positions, drivers, intervals = [] }) {
  const latest = (rows) => {
    const m = new Map();
    for (const r of rows) { const p = m.get(r.driver_number); if (!p || r.date > p.date) m.set(r.driver_number, r); }
    return m;
  };
  const pos = latest(positions), gaps = latest(intervals);
  const byNumber = new Map(drivers.map(d => [d.driver_number, d]));
  return [...pos.values()].sort((a, b) => a.position - b.position).map(p => {
    const d = byNumber.get(p.driver_number) || {};
    const g = gaps.get(p.driver_number) || {};
    return {
      position: p.position, number: p.driver_number, code: d.name_acronym ?? null,
      name: d.full_name ?? null, team: d.team_name ?? null,
      teamColour: d.team_colour ? `#${d.team_colour}` : null,
      gapToLeader: g.gap_to_leader ?? null, interval: g.interval ?? null
    };
  });
}

export async function fetchF1Live(env = process.env, now = new Date()) {
  if (!openF1Enabled(env)) return { available: false, reason: 'disabled' };
  if (cached && Date.now() - cachedAt < 8000) return cached;
  try {
    const auth = await getToken(env);
    const [session] = await api('/v1/sessions?session_key=latest', auth);
    const since = new Date(now.getTime() - 60e3).toISOString();
    const [positions, drivers, intervals] = await Promise.all([
      api('/v1/position?session_key=latest', auth),
      api('/v1/drivers?session_key=latest', auth),
      session?.session_type === 'Race' ? api(`/v1/intervals?session_key=latest&date%3E=${encodeURIComponent(since)}`, auth).catch(() => []) : []
    ]);
    cached = {
      available: true,
      session: session ? { key: session.session_key, name: session.session_name, type: session.session_type, location: session.location } : null,
      updatedAt: now.toISOString(),
      order: buildOrder({ positions, drivers, intervals })
    };
    cachedAt = Date.now();
    return cached;
  } catch (err) {
    return { available: false, reason: 'error', error: err.message };
  }
}
