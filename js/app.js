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
// Race weekends listed in the quiet state.
const SCHEDULE_COUNT = 8;

// ---------- State ----------
let data = null;
// Preview: the preview moment minus device time, so the clock runs on from the preview moment.
let clockOffset = AT == null ? 0 : AT - Date.now();
let refreshTimer = 0, failures = 0, lastLoad = 0;

// ---------- Utilities ----------
const $ = s => document.querySelector(s);
const esc = x => String(x ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const now = () => Date.now() + clockOffset;
// A preview asks the feed about the preview clock's current moment, so states change as they would live.
const feedUrl = () => AT == null ? '/api/now' : '/api/now?at=' + encodeURIComponent(new Date(now()).toISOString());
const fmt = (opts) => new Intl.DateTimeFormat('en-GB', { timeZone: TIME_ZONE, ...opts });
const fTime = fmt({ hour: '2-digit', minute: '2-digit' });
const fDay = fmt({ weekday: 'short', day: 'numeric', month: 'short' });
const fZone = fmt({ timeZoneName: 'short' });
const zoneName = d => (fZone.formatToParts(d).find(p => p.type === 'timeZoneName') || {}).value || '';
const dayKey = d => fmt({ year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const time = iso => fTime.format(new Date(iso));
const day = iso => fDay.format(new Date(iso));
// "Today", "Tomorrow" or "Sat 14 Mar", in the display time zone.
function dayWord(iso) {
  const d = new Date(iso), today = dayKey(new Date(now())), tomorrow = dayKey(new Date(now() + 864e5));
  return dayKey(d) === today ? 'Today' : dayKey(d) === tomorrow ? 'Tomorrow' : day(iso);
}
const when = iso => `${dayWord(iso)}, ${time(iso)} ${zoneName(new Date(iso))}`;
const fDM = fmt({ day: 'numeric', month: 'short' }), fD = fmt({ day: 'numeric' }), fM = fmt({ month: 'short' });
function range(a, b) {
  const x = new Date(a), y = new Date(b);
  if (dayKey(x) === dayKey(y)) return fDM.format(x);
  return fM.format(x) === fM.format(y) ? `${fD.format(x)}–${fDM.format(y)}` : `${fDM.format(x)} – ${fDM.format(y)}`;
}
const pad = n => String(n).padStart(2, '0');
const chip = (s) => `<span class="chip" style="--c:${esc(s.colour)}">${esc(s.seriesShort || s.short)}</span>`;

// Countdown as display parts: "3d 04:12:09", or "79 days" when far away.
function countdown(ms) {
  const t = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(t / 86400), h = Math.floor(t % 86400 / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
  if (d >= 7) return { far: true, html: `${d}<span class="unit">days</span>` };
  const u = x => `<span class="unit">${x}</span>`;
  return { far: false, html: (d ? `${d}${u('d')}` : '') + `${pad(h)}${u('h')}${pad(m)}${u('m')}${pad(s)}${u('s')}` };
}
// Short relative time for rows: "in 2d 4h", "in 3h 20m", "in 12m".
function relative(iso) {
  const t = Math.max(0, Math.round((Date.parse(iso) - now()) / 60000));
  const d = Math.floor(t / 1440), h = Math.floor(t % 1440 / 60), m = t % 60;
  if (d >= 7) return `in ${d} days`;
  if (d) return `in ${d}d ${h}h`;
  if (h) return `in ${h}h ${m}m`;
  return `in ${m}m`;
}

// ---------- Rendering ----------
function render() {
  if (!data) return;
  renderLights();
  renderHero();
  renderOrder();
  renderSchedule();
  renderSeries();
  renderFooter();
}

function renderLights() {
  const lights = document.querySelectorAll('#lights i');
  let on = 0;
  if (data.state !== 'live' && data.next) {
    const left = (Date.parse(data.next.startsAt) - now()) / 1000;
    on = LIGHT_STEPS.filter(step => left <= step).length;
  }
  lights.forEach((l, i) => l.classList.toggle('on', i < on));
}

function renderHero() {
  const hero = $('#hero');
  const preview = data.preview ? `<p class="preview-note">Preview: the clock is set to ${esc(when(new Date(now()).toISOString()))}</p>` : '';
  if (data.state === 'live') {
    const [main, ...others] = data.live;
    const start = Date.parse(main.startsAt), end = Date.parse(main.endsAt);
    const pct = Math.min(100, Math.max(0, (now() - start) / (end - start) * 100));
    hero.innerHTML = `
      <div class="hero-head"><span class="label live"><span class="pulse"></span><span class="jp">今</span> Now</span>${chip(main)}</div>
      <h1>${esc(main.event)}</h1>
      <p class="session">${esc(main.name)}</p>
      <p class="when">Started ${esc(time(main.startsAt))} · scheduled to end about ${esc(time(main.endsAt))} ${esc(zoneName(new Date(main.endsAt)))}</p>
      <div class="progress" aria-hidden="true"><span style="width:${pct.toFixed(1)}%"></span></div>
      ${others.length ? `<div class="also">${others.map(s => `<div class="also-row">${chip(s)}<span>${esc(s.event)} · ${esc(s.name)}</span></div>`).join('')}</div>` : ''}
      ${preview}`;
    return;
  }
  const next = data.next;
  if (!next) {
    hero.innerHTML = `<span class="label"><span class="jp">次</span> Next</span><p class="empty">No sessions scheduled yet. Calendars appear here as soon as the series publish them.</p>${preview}`;
    return;
  }
  const cd = countdown(Date.parse(next.startsAt) - now());
  hero.innerHTML = `
    <div class="hero-head"><span class="label"><span class="jp">次</span> Next</span>${chip(next)}</div>
    <h1>${esc(next.event)}</h1>
    <p class="session">${esc(next.name)}</p>
    <p class="countdown${cd.far ? ' far' : ''}" id="countdown">${cd.html}</p>
    <p class="when">${esc(when(next.startsAt))}</p>
    ${preview}`;
}

// Live F1 order, while an F1 session is on.
function renderOrder() {
  const el = $('#order');
  const f1On = data.state === 'live' && data.live.some(s => s.series === 'f1');
  if (!f1On) { el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
  const live = data.f1Live || {};
  if (!live.available || !live.order || !live.order.length) {
    const why = live.reason === 'disabled' ? 'Live order is off (OpenF1 is not set up).'
      : live.reason === 'preview' ? 'Live order is not shown in previews.'
      : 'Live order is unavailable right now.';
    el.innerHTML = `<span class="label">F1 order</span><p class="note">${why}</p>`;
    return;
  }
  const gap = r => r.position === 1 ? '' : r.gapToLeader == null ? '' : typeof r.gapToLeader === 'number' ? '+' + r.gapToLeader.toFixed(3) : String(r.gapToLeader);
  el.innerHTML = `<span class="label">F1 order · ${esc(live.session?.name || '')}</span>
    <div class="order">${live.order.map(r => `
      <span class="pos">${r.position}</span><span class="bar" style="--c:${esc(r.teamColour || '#555')}"></span>
      <span class="code">${esc(r.code || r.number)}</span><span class="name">${esc(r.team || '')}</span><span class="gap">${esc(gap(r))}</span>`).join('')}
    </div>`;
}

// Quiet: the next race weekends across every series.
function renderSchedule() {
  const el = $('#schedule');
  if (data.state !== 'quiet' || !data.events?.length) { el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
  el.innerHTML = `<span class="label"><span class="jp">予定</span> Coming up</span>
    <div class="rows">${data.events.slice(0, SCHEDULE_COUNT).map(e => row({
      s: e, meta: range(e.startsAt, e.endsAt), title: e.event, sub: `${e.main.name} ${dayWord(e.main.startsAt)} ${time(e.main.startsAt)}`,
      rel: relative(e.startsAt)
    })).join('')}
    </div>`;
}

// One list row: chip and date on top, then the event and session; the time to go on the right.
const row = ({ s, meta = '', title, sub = '', rel = '', relSub = '', live = false, off = false }) => `
  <div class="row${off ? ' off' : ''}">
    <div class="what"><div class="meta">${chip(s)}<span class="sub">${esc(meta)}</span></div>
      <div class="event">${esc(title)}</div>${sub ? `<div class="sub">${sub.startsWith('<') ? sub : esc(sub)}</div>` : ''}</div>
    <div class="right"><div class="rel${live ? ' live' : ''}">${esc(rel)}</div><div class="sub">${esc(relSub)}</div></div>
  </div>`;

// Every series, with its live or next session.
function renderSeries() {
  $('#series').innerHTML = `<span class="label">By series</span><div class="rows">${data.series.map(s => {
    const st = { ...s, seriesShort: s.short };
    const meta = s.status === 'stale' ? 'may be out of date' : '';
    if (s.live) return row({ s: st, meta, title: s.live.event, sub: s.live.name, rel: 'Live', relSub: `until ~${time(s.live.endsAt)}`, live: true });
    if (s.next) return row({ s: st, meta, title: s.next.event, sub: s.next.name, rel: relative(s.next.startsAt), relSub: `${dayWord(s.next.startsAt)} ${time(s.next.startsAt)}` });
    return row({ s: st, meta, title: 'No session times published yet', off: true });
  }).join('')}</div>`;
}

function renderFooter() {
  const zone = zoneName(new Date(now()));
  $('#footer').innerHTML = `Times in ${esc(TIME_ZONE.replace(/_/g, ' '))} (${esc(zone)}). Session ends are estimates from the published schedule.
    ${failures ? '<br><span class="stale">Offline: showing the last update.</span>' : ''}
    <br>Unofficial fan project, not affiliated with any series, team or the FIA.`;
}

// Once a second: just the moving parts. A full refresh happens when the countdown reaches zero.
function tick() {
  if (!data) return;
  // At most one early refresh every 5 s, in case a cache briefly still has the previous answer.
  const due = Date.now() - lastLoad > 5000;
  if (due && data.state !== 'live' && data.next && Date.parse(data.next.startsAt) <= now()) { load(); return; }
  if (due && data.state === 'live' && data.live.some(s => Date.parse(s.endsAt) <= now())) { load(); return; }
  const cd = $('#countdown');
  if (cd && data.next) {
    const c = countdown(Date.parse(data.next.startsAt) - now());
    cd.innerHTML = c.html;
    cd.classList.toggle('far', c.far);
  }
  const bar = document.querySelector('.progress span');
  if (bar && data.live[0]) {
    const s = Date.parse(data.live[0].startsAt), e = Date.parse(data.live[0].endsAt);
    bar.style.width = Math.min(100, (now() - s) / (e - s) * 100).toFixed(1) + '%';
  }
  renderLights();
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

document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
setInterval(tick, 1000);
load();
})();
