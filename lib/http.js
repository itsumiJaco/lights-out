// One fetch helper for every source: a timeout, a plain user agent, one retry on a network error or 5xx.
const UA = 'LightsOut/1.0 (personal non-commercial schedule display)';

export async function get(url, { timeout = 15000, headers = {}, retries = 1, as = 'json' } = {}) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': UA, Accept: as === 'json' ? 'application/json' : 'text/html,*/*', ...headers },
        signal: AbortSignal.timeout(timeout)
      });
      if (res.status >= 500 && attempt < retries) { lastError = new Error(`HTTP ${res.status} from ${url}`); continue; }
      if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status} from ${url}`), { status: res.status });
      return as === 'json' ? await res.json() : await res.text();
    } catch (err) {
      lastError = err;
      if (err.status) throw err;          // a clear 4xx: retrying will not help
    }
    await new Promise(r => setTimeout(r, 1000));
  }
  throw lastError;
}

// Run async jobs with at most `limit` in flight, so a source with many pages is fetched politely.
export async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); } };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}
