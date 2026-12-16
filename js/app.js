(() => {
'use strict';

// ---------- Configuration ----------
const params = new URLSearchParams(location.search);
// Times are stored in UTC and shown in this zone. ?tz=Asia/Tokyo shows another; the default is fixed (not the
// device's zone) so a kiosk with its clock on UTC still shows UK times.
const TIME_ZONE = params.get('tz') || 'Europe/London';
// ?at=2027-03-14T15:30:00Z previews any moment against the real calendar (see README, "Designing").
const AT = params.get('at') && !Number.isNaN(Date.parse(params.get('at'))) ? Date.parse(params.get('at')) : null;
// The five start lights come on one by one as the next session nears (seconds before its start).
const LIGHT_STEPS = [72 * 3600, 24 * 3600, 6 * 3600, 3600, 300];
// Cards in the "Live & upcoming" row.
const UPCOMING_CARDS = 12;
// Series the viewer has switched off with the filter chips (kept on this device).
const HIDDEN_KEY = 'lightsout.hidden';

// ---------- State ----------
let data = null;
// Preview: the preview moment minus device time, so the clock runs on from the preview moment.
let clockOffset = AT == null ? 0 : AT - Date.now();
let refreshTimer = 0, failures = 0, lastLoad = 0;
let hidden = new Set(JSON.parse(localStorage.getItem(HIDDEN_KEY) || '[]'));

// ---------- Utilities ----------
const $ = s => document.querySelector(s);
const esc = x => String(x ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const now = () => Date.now() + clockOffset;
// A preview asks the feed about the preview clock's current moment, so states change as they would live.
const feedUrl = () => AT == null ? '/api/now' : '/api/now?at=' + encodeURIComponent(new Date(now()).toISOString());
const ms = iso => Date.parse(iso);

const formatters = new Map();
const fmt = (opts, zone = TIME_ZONE) => {
  const key = zone + JSON.stringify(opts);
  if (!formatters.has(key)) formatters.set(key, new Intl.DateTimeFormat('en-GB', { timeZone: zone, ...opts }));
  return formatters.get(key);
};
const time = (iso, zone) => fmt({ hour: '2-digit', minute: '2-digit' }, zone).format(new Date(iso));
const day = (iso, zone) => fmt({ weekday: 'short', day: 'numeric', month: 'short' }, zone).format(new Date(iso));
// Zone abbreviation: "GMT"/"BST" for the display zone; track zones in US English, which knows the most
// abbreviations ("CST"), falling back to "GMT+7".
const zoneName = (iso, zone = TIME_ZONE) => (new Intl.DateTimeFormat(zone === TIME_ZONE ? 'en-GB' : 'en-US', { timeZone: zone, timeZoneName: 'short' })
  .formatToParts(new Date(iso)).find(p => p.type === 'timeZoneName') || {}).value || '';
const dayKey = (d, zone) => fmt({ year: 'numeric', month: '2-digit', day: '2-digit' }, zone).format(d);
const daysAway = iso => {
  const k = dayKey(new Date(iso));
  for (let i = 0; i < 7; i++) if (dayKey(new Date(now() + i * 864e5)) === k) return i;
  return null;
};
// "Today", "Tomorrow" or "Sat 14 Mar", in the display time zone.
const dayWord = iso => ({ 0: 'Today', 1: 'Tomorrow' })[daysAway(iso)] || day(iso);
function range(a, b) {
  const x = new Date(a), y = new Date(b);
  const dm = d => fmt({ day: 'numeric', month: 'short' }).format(d), d1 = d => fmt({ day: 'numeric' }).format(d), m = d => fmt({ month: 'short' }).format(d);
  const yr = fmt({ year: 'numeric' }).format(y);
  if (dayKey(x) === dayKey(y)) return `${fmt({ weekday: 'short' }).format(x)} ${dm(x)} ${yr}`;
  return (m(x) === m(y) ? `${d1(x)}–${dm(y)}` : `${dm(x)} – ${dm(y)}`) + ` ${yr}`;
}
const pad = n => String(n).padStart(2, '0');
// Event names in the wide display face: keep "E-Prix" together (non-breaking hyphen).
const title = s => esc(s).replace(/-/g, '\u2011');

const info = id => data.series.find(s => s.id === id) || {};
const visible = s => !hidden.has(s.series ?? s.id);
const logo = (id, cls = '') => `<img class="logo ${cls}" src="/assets/series/${esc(id)}.svg" alt="${esc(info(id).name || id)}">`;
const venue = s => [s.circuit, s.circuit ? s.country : [s.location, s.country].filter(Boolean).join(', ')].filter(Boolean).join(' · ');

// Countdown parts: "31 days", or "1d 04:12:09".
function countdown(msLeft) {
  const t = Math.max(0, Math.floor(msLeft / 1000));
  const d = Math.floor(t / 86400), h = Math.floor(t % 86400 / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
  const u = x => `<span class="unit">${x}</span>`;
  if (d >= 2) return `${d}${u('days')}`;
  return (d ? `${d}${u('d')}` : '') + `${pad(h)}${u('h')}${pad(m)}${u('m')}${pad(s)}${u('s')}`;
}
// Badge for a card: LIVE, TODAY, TOMORROW, IN 3 DAYS, or the date.
function badge(startsAt, endsAt) {
  const t = now();
  if (ms(startsAt) <= t && t < ms(endsAt)) return `<span class="badge live"><span class="pulse" style="background:#fff"></span>Live</span>`;
  const d = daysAway(startsAt);
  if (d === 0) return `<span class="badge soon">Today</span>`;
  if (d === 1) return `<span class="badge soon">Tomorrow</span>`;
  if (d != null) return `<span class="badge">In ${d} days</span>`;
  return `<span class="badge">${esc(day(startsAt))}</span>`;
}

// ---------- What to show (after the series filter) ----------
function view() {
  const t = now();
  const live = data.live.filter(visible).filter(s => ms(s.endsAt) > t);
  const nexts = data.series.filter(visible).map(s => s.next).filter(s => s && ms(s.startsAt) > t)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const next = nexts[0] || null;
  const state = live.length ? 'live' : next && ms(next.startsAt) - t <= data.nextWindowHours * 3600e3 ? 'next' : 'quiet';
  const hero = live[0] || next;
  const weekend = hero ? (info(hero.series).events || []).find(e => e.sessions.some(x => x.id === hero.id)) : null;
  return { live, next, state, hero, weekend };
}

// ---------- Rendering ----------
function render() {
  if (!data) return;
  const v = view();
  renderFilters();
  renderLights(v);
  renderHero(v);
  renderOrder(v);
  renderRows(v);
  renderFooter();
  renderClock();
}

function renderFilters() {
  const liveCount = data.live.length;
  $('#filters').innerHTML = `
    <button class="chip-btn" data-all aria-pressed="${hidden.size === 0}">All series${liveCount ? ` <span class="count">● ${liveCount} live</span>` : ''}</button>
    ${data.series.map(s => `<button class="chip-btn" data-series="${esc(s.id)}" style="--c:${esc(s.colour)}" aria-pressed="${!hidden.has(s.id)}" title="${esc(s.name)}">${logo(s.id)}<span class="visually-hidden">${esc(s.name)}</span></button>`).join('')}`;
}

function renderLights(v) {
  let on = 0;
  if (v.state !== 'live' && v.next) {
    const left = (ms(v.next.startsAt) - now()) / 1000;
    on = LIGHT_STEPS.filter(step => left <= step).length;
  }
  document.querySelectorAll('#lights i').forEach((l, i) => l.classList.toggle('on', i < on));
}

function renderHero(v) {
  const el = $('#hero');
  const preview = data.preview ? `<p class="preview-note">Preview · clock set to ${esc(dayWord(new Date(now()).toISOString()))} ${esc(time(new Date(now()).toISOString()))}</p>` : '';
  const s = v.hero;
  if (!s) {
    el.className = 'hero';
    el.innerHTML = `<p class="empty">No sessions scheduled for the series shown. Calendars appear here as soon as they are published.</p>`;
    return;
  }
  const isLive = v.state === 'live';
  el.className = 'hero' + (isLive ? ' live' : '');
  el.style.setProperty('--c', s.colour);
  const w = v.weekend;
  const round = s.round ? ` <span class="sep">·</span> Round ${esc(s.round)}` : '';
  const eyebrow = isLive
    ? `<span class="eyebrow live"><span class="pulse"></span><span class="jp">今</span> Live now${round}</span>`
    : `<span class="eyebrow"><span class="jp">次</span> Next${round}</span>`;
  const track = s.timeZone && s.timeZone !== TIME_ZONE ? `<p class="track-time">Track time ${esc(time(s.startsAt, s.timeZone))} ${esc(zoneName(s.startsAt, s.timeZone))}</p>` : '';
  let timeSide;
  if (isLive) {
    const pct = Math.min(100, Math.max(0, (now() - ms(s.startsAt)) / (ms(s.endsAt) - ms(s.startsAt)) * 100));
    const after = w ? w.sessions.find(x => ms(x.startsAt) >= ms(s.endsAt)) : null;
    timeSide = `
      <span class="mono-label">On now</span>
      <p class="session-name">${esc(s.name)}</p>
      <div class="progress" aria-hidden="true"><span id="progress" style="width:${pct.toFixed(1)}%"></span></div>
      <p class="my-time">${esc(time(s.startsAt))} – ~${esc(time(s.endsAt))} ${esc(zoneName(s.endsAt))}</p>
      ${track}
      ${after ? `<span class="mono-label" style="margin-top:12px">Next</span><p class="my-time">${esc(after.name)} · ${esc(dayWord(after.startsAt))} ${esc(time(after.startsAt))}</p>` : ''}
      ${v.live.length > 1 ? `<p class="track-time">Also live: ${v.live.slice(1).map(x => esc(`${x.seriesShort} ${x.name}`)).join(', ')}</p>` : ''}`;
  } else {
    timeSide = `
      <span class="mono-label">My time</span>
      <p class="countdown display" id="countdown">${countdown(ms(s.startsAt) - now())}</p>
      <p class="session-name">${esc(s.name)}</p>
      <p class="my-time">${esc(dayWord(s.startsAt))} · ${esc(time(s.startsAt))} ${esc(zoneName(s.startsAt))}</p>
      ${track}`;
  }
  el.innerHTML = `
    <div class="hero-main">
      ${logo(s.series)}
      ${eyebrow}
      <h1 class="display">${title(s.event)}</h1>
      ${venue(s) ? `<p class="venue">${esc(venue(s))}</p>` : ''}
      ${w ? `<p class="dates">${esc(range(w.startsAt, w.endsAt))}</p>` : ''}
      ${preview}
    </div>
    <div class="hero-time">${timeSide}</div>
    ${w && w.sessions.length > 1 ? weekendStrip(w, s) : ''}`;
  // On narrow screens the strip scrolls: bring the session on now (or next) into view.
  const strip = el.querySelector('.weekend'), current = el.querySelector('.wk.live, .wk.next');
  if (strip && current) strip.scrollLeft = Math.max(0, current.offsetLeft - strip.clientWidth / 3);
}

// Every session of the hero's weekend, marked done / on now / next / later.
function weekendStrip(w, hero) {
  const t = now();
  let nextMarked = false;
  return `<div class="weekend">${w.sessions.map(x => {
    let cls = 'later', label = 'Later';
    if (ms(x.endsAt) <= t) { cls = 'done'; label = 'Done'; }
    else if (ms(x.startsAt) <= t) { cls = 'live'; label = '● On now'; }
    else if (!nextMarked) { cls = 'next'; label = 'Next'; nextMarked = true; }
    return `<div class="wk ${cls} ${esc(x.kind)}"><span class="wk-state">${label}</span><span class="wk-name">${esc(x.name)}</span><span class="wk-when">${esc(day(x.startsAt))} · ${esc(time(x.startsAt))}</span></div>`;
  }).join('')}</div>`;
}

// Live F1 order, while an F1 session is on.
function renderOrder(v) {
  const el = $('#order');
  if (!(v.state === 'live' && v.live.some(s => s.series === 'f1'))) { el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
  const live = data.f1Live || {};
  if (!live.available || !live.order || !live.order.length) {
    const why = live.reason === 'disabled' ? 'Live order is off (OpenF1 is not set up).'
      : live.reason === 'preview' ? 'Live order is not shown in previews.'
      : 'Live order is unavailable right now.';
    el.innerHTML = `<span class="eyebrow">F1 order</span><p class="note">${why}</p>`;
    return;
  }
  const gap = r => r.position === 1 ? '' : r.gapToLeader == null ? '' : typeof r.gapToLeader === 'number' ? '+' + r.gapToLeader.toFixed(3) : String(r.gapToLeader);
  el.innerHTML = `<span class="eyebrow">F1 order · ${esc(live.session?.name || '')}</span>
    <div class="order">${live.order.map(r => `
      <span class="pos">${r.position}</span><span class="bar" style="--c:${esc(r.teamColour || '#555')}"></span>
      <span class="code">${esc(r.code || r.number)}</span><span class="name">${esc(r.team || '')}</span><span class="gap">${esc(gap(r))}</span>`).join('')}
    </div>`;
}

// One session: series, round and badge on top, event and session, then my time and track time.
const sessionCard = s => `
  <article class="card${ms(s.startsAt) <= now() && now() < ms(s.endsAt) ? ' live' : ''}" style="--c:${esc(s.colour)}">
    <div class="card-head"><span class="who">${logo(s.series)}${s.round ? `R${esc(s.round)}` : ''}</span>${badge(s.startsAt, s.endsAt)}</div>
    <div class="card-body"><p class="ev display">${title(s.event)}</p><p class="what ${esc(s.kind)}">${esc(s.name)}</p></div>
    <div class="card-foot"><span class="when">${esc(dayWord(s.startsAt))} ${esc(time(s.startsAt))}</span>${s.timeZone ? `<span class="tag">Track ${esc(time(s.startsAt, s.timeZone))}</span>` : ''}</div>
  </article>`;

// One race weekend: dates, venue, and its main session.
const weekendCard = e => `
  <article class="card${e.sessions.some(x => ms(x.startsAt) <= now() && now() < ms(x.endsAt)) ? ' live' : ''}" style="--c:${esc(e.colour)}">
    <div class="card-head"><span class="who">${e.round ? `Round ${esc(e.round)}` : esc(e.seriesShort)}</span>${badge(e.startsAt, e.endsAt)}</div>
    <div class="card-body"><p class="ev display">${title(e.event)}</p><p class="what">${esc(venue(e) || '')}</p></div>
    <div class="card-foot"><span class="when">${esc(range(e.startsAt, e.endsAt))}</span><span class="tag">${esc(e.main.name)} ${esc(time(e.main.startsAt))}</span></div>
  </article>`;

function renderRows(v) {
  const t = now();
  const upcoming = [...v.live, ...data.upcoming.filter(visible).filter(s => ms(s.startsAt) > t)].slice(0, UPCOMING_CARDS);
  const rows = [`
    <section aria-label="Live and upcoming">
      <div class="row-head"><h2 class="row-title"><span class="dot"></span>Live &amp; upcoming</h2><span class="row-meta">Everything shown, soonest first</span></div>
      <div class="track">${upcoming.map(sessionCard).join('') || `<div class="card empty">Nothing scheduled yet.</div>`}</div>
    </section>`];
  for (const s of data.series.filter(visible)) {
    const events = (s.events || []).map(e => ({ ...e, colour: s.colour }));
    const meta = s.status === 'stale' ? 'May be out of date' : events.length ? `${s.eventsAhead} ${s.eventsAhead === 1 ? 'round' : 'rounds'} ahead` : '';
    rows.push(`
    <section aria-label="${esc(s.name)}">
      <div class="row-head"><h2 class="row-title">${logo(s.id)}<span>${esc(s.name)}</span></h2><span class="row-meta">${esc(meta)}</span></div>
      <div class="track">${events.map(weekendCard).join('') || `<div class="card empty" style="--c:${esc(s.colour)}">Next calendar not published yet.</div>`}</div>
    </section>`);
  }
  $('#rows').innerHTML = rows.join('');
}

function renderFooter() {
  $('#footer').innerHTML = `Times in ${esc(TIME_ZONE.replace(/_/g, ' '))} (${esc(zoneName(new Date(now()).toISOString()))}); track times in the circuit's own zone. Session ends are estimates from the published schedule.
    ${failures ? '<br><span style="color:#ffb020">Offline: showing the last update.</span>' : ''}
    <br>Unofficial fan project, not affiliated with any series, team or the FIA. Series names and logos belong to their owners.`;
}

function renderClock() {
  const iso = new Date(now()).toISOString();
  $('#clock').textContent = `${time(iso)} ${zoneName(iso)}`;
}

// Once a second: just the moving parts. A full refresh happens when a state changes.
function tick() {
  if (!data) return;
  const v = view();
  // At most one early refresh every 5 s, in case a cache briefly still has the previous answer.
  const due = Date.now() - lastLoad > 5000;
  if (due && v.state !== 'live' && v.next && ms(v.next.startsAt) <= now()) { load(); return; }
  if (due && data.live.some(s => ms(s.endsAt) <= now())) { load(); return; }
  const cd = $('#countdown');
  if (cd && v.hero && v.state !== 'live') cd.innerHTML = countdown(ms(v.hero.startsAt) - now());
  const bar = $('#progress');
  if (bar && v.live[0]) bar.style.width = Math.min(100, (now() - ms(v.live[0].startsAt)) / (ms(v.live[0].endsAt) - ms(v.live[0].startsAt)) * 100).toFixed(1) + '%';
  renderLights(v);
  renderClock();
}

// ---------- Data ----------
async function load() {
  clearTimeout(refreshTimer);
  lastLoad = Date.now();
  let wait = 30;
  try {
    const res = await fetch(feedUrl(), { cache: 'no-cache' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    data = await res.json();
    failures = 0;
    wait = Math.max(5, Number(data.refreshAfter) || 60);
  } catch (err) {
    failures++;
    if (!data) $('#hero').innerHTML = `<p class="empty">Can't reach the feed right now. Retrying…</p>`;
  }
  render();
  refreshTimer = setTimeout(load, wait * 1000);
}

// Filter chips: tap a series to hide or show it; "All series" shows everything.
$('#filters').addEventListener('click', e => {
  const btn = e.target.closest('button');
  if (!btn || !data) return;
  if (btn.hasAttribute('data-all')) hidden.clear();
  else {
    const id = btn.dataset.series;
    if (hidden.has(id)) hidden.delete(id);
    else if (hidden.size < data.series.length - 1) hidden.add(id);   // always keep at least one
  }
  localStorage.setItem(HIDDEN_KEY, JSON.stringify([...hidden]));
  render();
});

document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
setInterval(tick, 1000);
load();
})();
