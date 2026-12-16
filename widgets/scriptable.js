// Lights Out · 消灯 home-screen widget for Scriptable (https://scriptable.app, free, iOS).
//
// Setup: in Scriptable tap +, paste this file, set FEED below to your Vercel address, save. Then add a
// Scriptable widget to the home screen (small or medium), long-press it → Edit Widget → Script: this one.
// iOS decides how often widgets refresh (usually every 5–15 minutes), so the widget shows the start time and
// lets iOS count down live with a timer text, rather than showing a countdown that would go stale.
const FEED = 'https://YOUR-PROJECT.vercel.app/api/now';

const RED = new Color('#ff3b30'), BG = new Color('#0c0c10'), TEXT = new Color('#f4f1ea'), MUTED = new Color('#a6a3ad');

async function main() {
  const w = new ListWidget();
  w.backgroundColor = BG;
  w.setPadding(14, 14, 14, 14);
  let data;
  try {
    data = await new Request(FEED).loadJSON();
  } catch (e) {
    const t = w.addText('消灯 · feed unreachable'); t.textColor = MUTED; t.font = Font.mediumSystemFont(12);
    return w;
  }
  const live = data.state === 'live' ? data.live[0] : null;
  const s = live || data.next;

  const head = w.addText(live ? '今 NOW' : '次 NEXT');
  head.font = Font.boldSystemFont(11); head.textColor = live ? RED : MUTED;
  w.addSpacer(6);
  if (!s) { const t = w.addText('Nothing scheduled'); t.textColor = TEXT; return w; }

  const series = w.addText(s.seriesShort);
  series.font = Font.boldSystemFont(12); series.textColor = new Color(s.colour || '#888');
  const ev = w.addText(s.event); ev.font = Font.boldSystemFont(15); ev.textColor = TEXT; ev.minimumScaleFactor = 0.7; ev.lineLimit = 2;
  const name = w.addText(s.name); name.font = Font.mediumSystemFont(12); name.textColor = MUTED;
  w.addSpacer();

  if (live) {
    const t = w.addText('Live now'); t.font = Font.boldSystemFont(18); t.textColor = RED;
  } else {
    const start = new Date(s.startsAt);
    const timer = w.addDate(start); timer.applyTimerStyle(); timer.font = Font.boldMonospacedSystemFont(20); timer.textColor = TEXT;
    const f = new DateFormatter(); f.dateFormat = 'EEE d MMM, HH:mm'; f.locale = 'en_GB';
    // DateFormatter shows the phone's own time zone.
    const when = w.addText(f.string(start)); when.font = Font.mediumSystemFont(11); when.textColor = MUTED;
  }
  w.refreshAfterDate = new Date(Date.now() + Math.max(60, data.refreshAfter || 300) * 1000);
  w.url = FEED.replace(/\/api\/now.*$/, '/');
  return w;
}

const widget = await main();
if (config.runsInWidget) Script.setWidget(widget); else await widget.presentMedium();
Script.complete();
