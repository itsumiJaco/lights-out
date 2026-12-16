# Working on Lights Out

## Shipping changes

- Never push to `main` directly. Work on a branch named `claude/<topic>` and push it; Vercel builds a
  preview deployment for every branch push.
- After pushing, find the preview URL (Vercel reports it to GitHub as a deployment status:
  `gh api repos/itsumiJaco/lights-out/deployments?ref=<branch>` then `…/deployments/<id>/statuses`),
  check it, and give it to the owner.
- Merge into `main` only when the owner says so. A merge to `main` is what goes live (Vercel production).
- The hourly "Import schedules" GitHub Action is the one exception: it commits `data/schedule.json` to
  `main` by itself, only when a schedule changes.

## Conventions

- Plain JavaScript, no build step, no runtime dependencies (as in formula-haiku). Page: `index.html`,
  `css/site.css`, `js/app.js`. Feed: `api/now.js` + `lib/`.
- Clients read only `/api/now`; visitors must never trigger upstream fetches. Schedules are fetched only
  by `scripts/import-schedule.js` in GitHub Actions.
- Times are stored in UTC and shown in Europe/London.
- Before pushing: `npm test` and `npm run test:browser`. Parser changes need a fixture from a real
  response in `tests/fixtures/`.
- Keep `README.md` in step with any change in behaviour, sources or setup.
- Design review: use `?at=<ISO time>` previews to show the live and next states against the real calendar.
