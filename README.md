# Lights Out · 消灯

**Live: https://lights-out-eta.vercel.app** · feed: https://lights-out-eta.vercel.app/api/now

A personal, one-screen motorsport "now & next". No tabs and no archive: only what's on now and what's coming next, across Formula 1, Formula 2, Formula 3, Formula E and MotoGP.

消灯 (*shōtō*) means "lights out".

The screen has three states:

| State | When | Shows |
| --- | --- | --- |
| **今 NOW** | a session is on (by the published schedule) | series, event, session, time left; for F1, the live order when OpenF1 is set up |
| **次 NEXT** | the next session starts within 72 hours | a live countdown to the next session across every series |
| **Quiet** | nothing starts within 72 hours | the next session, plus **予定 Coming up**: the next race weekends across every series |

The main card shows the event (series logo, name, circuit, dates) on the left and the time on the right: the countdown in **my time** with the **track time** below it, or, while live, the session on now with a progress bar. A strip under it lists every session of that weekend as done, on now, next or later.

Below come horizontally scrolling rows of cards: **Live & upcoming** (every session, soonest first), then one row per series with its next race weekends and how many rounds are left. Filter chips with the series logos switch series off and on; the choice is kept on the device. The five start lights in the header come on one by one as the next session nears (at 72 h, 24 h, 6 h, 1 h and 5 minutes out) and all go out when it starts.

The only images are the five official series logos (`assets/series/`).

## Architecture

```
 sources ──hourly──▶ GitHub Action ──commit──▶ data/schedule.json ──deploy──▶ Vercel
 (Jolpica, motogp.com,  scripts/import-schedule.js   (only when a schedule changes)      │
  fiaformula2/3.com,                                                                    ▼
  fiaformulae.com,                                              /api/now  (works out live / next / quiet)
  sportstimes/f1)                                                 │   cached by Vercel's CDN: 10 s while
                                                                  │   live, up to 5 min otherwise
                                OpenF1 (optional, F1 live only) ◀─┘
                                                                  ▼
                                    web page · phone widget · Raspberry Pi bar display
```

- **Plain JavaScript, no build step, no dependencies**, like Formula Haiku: page markup in `index.html`, styles in `css/site.css`, the app in `js/app.js`.
- **Schedules are fetched by GitHub Actions, never by visitors.** `scripts/import-schedule.js` runs every hour, writes `data/schedule.json`, and commits only when a schedule actually changes. The commit triggers a Vercel deploy, so a schedule change reaches the site a minute or two after the import that finds it.
- **`/api/now` (`api/now.js`) is one small Vercel function** that reads the stored schedule and works out the current state (`lib/now.js`). It makes no upstream request, except to OpenF1 while an F1 session is on, and only if OpenF1 is set up.
- **Vercel's CDN caches `/api/now`**: for 10 s while anything is live, otherwise until the next state change (at most 5 minutes). However many clients poll, the function runs at most once per cache period per Vercel region.
- **Clients** read only `/api/now`. They count down locally between refreshes and refresh when the feed's `refreshAfter` says the answer will change.

### Staying inside the free tiers

- GitHub Actions minutes are free and unlimited for public repositories. The import takes about 30 seconds an hour.
- Vercel Hobby allows 100 deployments a day. Deploys happen only when a schedule changes, typically a few a week.
- Function invocations: at most one every 5 minutes per region when nothing is live, and one every 10 s per region during live sessions. That's a few thousand a month, far inside Hobby's allowance.
- Personal and non-commercial only. Vercel's Hobby plan does not allow commercial use, and the data sources are used under their public, non-commercial terms. Ads or payments would need Vercel Pro and proper data licences.

## The feed: `GET /api/now`

```jsonc
{
  "version": 1,
  "generatedAt": "2026-12-16T17:36:03.381Z",
  "preview": false,              // true when answering a ?at= preview
  "state": "quiet",              // "live" | "next" | "quiet"
  "refreshAfter": 300,           // seconds until the answer may change: poll again then
  "nextWindowHours": 72,
  "live": [ Session… ],          // everything on right now (can be more than one series)
  "next": Session | null,        // the next session to start, across every series
  "series": [ { "id": "f1", "name": "Formula 1", "short": "F1", "colour": "#ff3b30",
                "status": "ok",  // ok | fallback | stale | missing
                "source": "Jolpica F1 API", "updatedAt": "…",
                "live": Session | null, "next": Session | null } … ],
  "upcoming": [ Session… ],      // next 20 sessions
  // each series entry also has "logo" ("/assets/series/f1.svg"), "eventsAhead" (weekends left) and
  // "events": its next 8 weekends, each with every session of the weekend (finished ones included)
  "events": [ { "series", "event", "startsAt", "endsAt", "main": {…race…}, "sessions": [ … ] } … ],  // next 12 weekends
  "f1Live": { "available": false, "reason": "disabled" }   // or the live order, see below
}
```

A **Session** looks like this:

```json
{ "id": "f1-2027-03-14-bahrain-grand-prix-race", "series": "f1", "seriesName": "Formula 1", "seriesShort": "F1",
  "colour": "#e10600", "event": "Bahrain Grand Prix", "round": 1, "location": "Sakhir", "country": "Bahrain",
  "circuit": "Bahrain International Circuit", "timeZone": "Asia/Bahrain",
  "name": "Race", "kind": "race", "startsAt": "2027-03-14T15:00:00Z", "endsAt": "2027-03-14T17:00:00Z" }
```

- `kind` is one of `practice`, `qualifying`, `sprint`, `race`, `other`.
- All times are UTC. Clients show them in UK time, plus the track time using `timeZone` (the circuit's IANA zone).
- `circuit` and `timeZone` come from the source where it gives them (MotoGP, Formula E's zone), otherwise from the venue table `lib/venues.js`, keyed by location. A new venue needs a line there; the import log lists sessions without a time zone. `circuit` can be null.
- `endsAt` comes from the source where it gives one (MotoGP, F2, F3, Formula E). Otherwise it's a typical length for that kind of session, so the 今 NOW state follows the published schedule, not the actual flag. Red flags and delays aren't reflected until live timing is used.

When OpenF1 is set up and an F1 session is on, `f1Live` carries the running order:

```json
{ "available": true, "session": { "key": 11436, "name": "Race", "type": "Race", "location": "Yas Marina" },
  "updatedAt": "…", "order": [ { "position": 1, "number": 4, "code": "PIA", "name": "Oscar PIASTRI",
  "team": "McLaren", "teamColour": "#F47600", "gapToLeader": null, "interval": null } … ] }
```

The feed sends `Access-Control-Allow-Origin: *`, so any client can read it.

## Data sources

There's no single free API for all five series, so each series has an ordered list of sources (`lib/series.js`). The importer uses the first source that has sessions still to come; if none does (an off-season), it uses the first that answered. **One broken source never breaks another series.** If every source for a series fails, that series keeps its last good schedule, marked `stale` with the error and the time it started failing, and the page shows "may be out of date".

| Series | Primary | Fallback | Notes |
| --- | --- | --- | --- |
| F1 | [Jolpica F1 API](https://github.com/jolpica/jolpica-f1) (Ergast-compatible), one request per season | sportstimes | Jolpica adds a season once F1 publishes the session times. Until then, the community calendar fills in. |
| F2 | fiaformula2.com round pages | sportstimes | Each round page publishes its sessions as schema.org `SportsEvent` data (JSON-LD) with start and end times in UTC. Both races are listed as "Race": the first is the Sprint Race, the second the Feature Race. |
| F3 | fiaformula3.com round pages | sportstimes | Same format as F2. |
| Formula E | fiaformulae.com: the calendar page's schema.org list of rounds, then each venue page's schedule table | sportstimes | Venue tables give local "track time"; converted to UTC with the venue's time zone (`TIME_ZONES` in `lib/sources/formulae.js`). A venue's rounds appear once Formula E puts the schedule on its page. A new venue in a country with several time zones (US, Brazil, Mexico) needs a line in `TIME_ZONES`; the import log says so. |
| MotoGP | motogp.com's API (`api.motogp.pulselive.com`), `/events?seasonYear=` | sportstimes | MotoGP class only, tests skipped. Session times appear a few weeks before each event; until then the event is not listed. |

[sportstimes/f1](https://github.com/sportstimes/f1) (MIT) is the hand-maintained JSON behind f1calendar.com and its sister sites. It covers every series here, plus IndyCar and F1 Academy.

motogp.com's API is undocumented (it's the site's own backend), and the F2, F3 and Formula E pages are read for their published schedules. All of them are used gently (one import an hour, a few requests at a time), but they can change without notice. That's why every series has a fallback and every parser has a test with a real sample (`tests/fixtures/`).

### Running the import

```sh
node scripts/import-schedule.js            # update data/schedule.json
node scripts/import-schedule.js --dry-run  # report only
node scripts/import-schedule.js --debug    # also print raw samples and full errors
```

It prints one line per series: status, source, session count and the next session. In GitHub: Actions → Import schedules → Run workflow (tick "debug" for raw samples).

## Adding a series

Add one entry to `SERIES` in `lib/series.js`. For a series that sportstimes covers, that's the whole change:

```js
{ id: 'indycar', name: 'IndyCar', short: 'INDY', colour: '#e7e7e7', sources: [sportstimes()] },
```

For a new source, add `lib/sources/<name>.js` exporting a factory that returns `{ id, label, fetch({ series, years }) }`, where `fetch` resolves to sessions made with `makeSession` from `lib/session.js`. Add a parser test with a real sample. Then run the import and commit `data/schedule.json`.

## Live F1 (optional)

Live timing from [OpenF1](https://openf1.org) needs their paid tier during sessions, so it's **off by default**. To turn it on, add two environment variables to the Vercel project (Settings → Environment Variables, Production): `OPENF1_USERNAME` and `OPENF1_PASSWORD`. Then redeploy. While an F1 session is on, `/api/now` signs in, reads the latest positions, drivers and (in races) gaps, and caches the result. Vercel's CDN keeps OpenF1 calls to about one per 10 seconds per region, however many people are watching. If OpenF1 fails, the page shows the session without the order.

## Setup (things you do once)

1. **Import the repo into Vercel**: vercel.com → Add New → Project → import `itsumiJaco/lights-out`.
   - Framework preset: **Other**.
   - Leave the build command, output directory and install command empty or at their defaults; there's nothing to build.
   - No environment variables are needed; see Live F1 for the optional ones.
   - Deploy. Every push to `main` redeploys.
2. **Check GitHub Actions can commit**: the import workflow asks for `contents: write`. If the first run of Actions → Import schedules fails at "Commit", set repo Settings → Actions → General → Workflow permissions to "Read and write permissions".
3. **Optional, add to your home screen**: open the site in Safari → Share → Add to Home Screen. It opens full screen with the 消灯 icon. Chrome and Android offer "Install app".
4. **Optional, phone widget**: see below.

## Clients

- **Web page**: `/`. Installable (`manifest.webmanifest`). It refreshes when the feed says the answer will change, and when you come back to the tab.
- **Phone widget**: `widgets/scriptable.js` for [Scriptable](https://scriptable.app) on iOS (free). Paste it into a new script, then add a Scriptable widget and pick the script. It shows 今 NOW or 次 NEXT with a timer that iOS keeps counting.
- **Bar display (later)**: the page has a first layout for very wide screens (aspect ratio 3:1 or wider, such as the Waveshare 8.8" 1920×480): main card on the left, series on the right, nothing to scroll. On a Raspberry Pi Zero 2 W run Chromium in kiosk mode, for example `chromium-browser --kiosk --noerrdialogs --disable-infobars https://lights-out-eta.vercel.app/`. The page uses UK time whatever the Pi's own clock zone.

## Designing against real data

- `?at=2027-03-14T15:30:00Z` shows the page as it would look at any moment, using the real stored calendar, and keeps the clock running from there. Use it to design the 今 NOW and 次 NEXT states during an off-season. `/api/now?at=…` does the same for the feed. Previews never call OpenF1.
- `?tz=Asia/Tokyo` shows another time zone (default `Europe/London`).
- Useful moments in the 2027 calendar: Formula E Mexico City race `?at=2027-01-16T21:20:00Z`, MotoGP Thailand sprint `?at=2027-03-06T09:10:00Z`, the night before F1 Bahrain `?at=2027-03-11T21:00:00Z`, the F1 Bahrain race `?at=2027-03-14T15:30:00Z`.
- Design tokens are at the top of `css/site.css`: slate background, hairline borders, lime `--accent` for labels, red for live. Type: Archivo at its widest (`wdth` 125) for event names and the countdown, JetBrains Mono for labels, Inter for text.
- Series colours live in `lib/series.js` and come through the feed, so every client uses the same ones; F1, F2 and F3 follow their logos. Logos are in `assets/series/<id>.svg`, taken from each series' own website, cropped to the mark and recoloured for dark backgrounds.
- The bar-display layout is the `@media (min-aspect-ratio: 3/1)` block: just the main card, full screen.

## Local preview

```sh
node scripts/serve.js   # http://localhost:3000, runs /api/now like Vercel does
```

No install is needed (Node 20 or later). Opening `index.html` directly as a file won't work, because the page fetches `/api/now`.

## Tests

- `npm test` checks the state logic at chosen moments (`tests/now.test.js`), every source parser against real samples (`tests/sources.test.js`), the stored schedule's shape (`tests/schedule.test.js`) and the feed's headers and previews (`tests/api.test.js`). The hourly import runs these before it commits.
- `npm run test:browser` opens the page now, in a 次 NEXT preview and in a 今 NOW preview, at phone, desktop and bar sizes. It fails on any JavaScript error, console error or missing file. It needs Playwright: `npm install --no-save playwright && npx playwright install chromium`.
- GitHub Actions runs both on every push and pull request.

## Known limits (v1)

- 今 NOW follows the schedule, not the track: a delayed or red-flagged session shows as ended at its scheduled end. Live data (OpenF1 for F1) is the fix, and other series could follow.
- MotoGP weekends appear once motogp.com publishes their session times, typically a few weeks ahead. Formula E rounds appear once their venue page has a schedule.
- The Formula E and F2/F3 readers depend on the sites' page layout. If a redesign breaks one, the import falls back to sportstimes (or keeps the last good schedule) and the import log shows the error.
