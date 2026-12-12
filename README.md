# URL Shortener

[![App Live — open URL Shortener](https://img.shields.io/badge/App%20Live-1f4fc4?style=for-the-badge&logo=vercel&logoColor=white)](https://ai-url-shortener-dashboard-32mfcvdym-reddytn4-7157s-projects.vercel.app/)

A no-account short-link service with QR codes. Visitors paste a destination, get a short address (`/s/<alias>`) and a downloadable QR code, and manage the link later with a private edit key.

## Features

- Custom or random aliases (letters, numbers, emoji, `-`, `_`), with live availability checks.
- Single-destination links and "collections" of up to 20 labelled destinations with a chooser page.
- Per-link and per-destination expiry, open limits, whole-link fallback address on expiry.
- Private management with an edit key: edit, pause/resume, retire. Retired aliases stay reserved.
- Open counts, QR-tagged opens, sharing-channel counts (`?via=qr|email|whatsapp|social`) and daily, weekly (Monday start) and monthly activity per link, in UTC, from up to 366 days of daily history.
- **Dashboard** (`#links`): links remembered in this browser (the edit key is stored in `localStorage`; opt out with the checkbox after creating a link, forget one or all at any time). Combined totals and daily/weekly/monthly activity across links, per-link status, bulk pause/resume/retire/forget, and CSV export of link statistics (edit keys are never exported; spreadsheet-formula cells are neutralised).
- **Bulk creation from CSV** (`url,alias,label`; header optional) with per-row results and a keys file download. It uses the normal API, so the 30-creations-per-hour limit applies.
- One main screen for link creation, QR Studio, Tools, Help, and Limits & Privacy. Link inspection, abuse reports, and the alias-and-key Manage form open in the same screen. Dashboard is the separate workspace for saved links and analytics.
- Link inspection (`/preview/<alias>`) that does not count as an open; abuse reports (`/#report`); a QR studio on the Create page's QR tab (web link, text, Wi-Fi and contact codes; colour presets and pickers with a scan-contrast warning, square or rounded dots, error-correction level, quiet zone, centre logo up to 150 KB, PNG at 512/1024/2048 px, SVG, copy image and print). QR codes are drawn locally from the module matrix; nothing is sent to a third party.
- Landing content below the editor (how it works, features, example, use cases, privacy, FAQ), in `src/landing.ts`. The result panel shows link facts, a per-destination card with local safety checks (HTTPS, IP host, look-alike domain, existing short link, odd port, link back to this service) and a share-card mock-up. These checks are computed in the browser from the address alone: the destination is never fetched, so there is no page title or favicon in the preview by design (fetching arbitrary URLs would need SSRF protection).
- Light and dark themes: follows the operating system until you choose one with the toggle; system font stack, no web fonts.
- **Edit-key rotation** from the manage dialog (the old key stops working at once) and **device links** export/import on the dashboard (a JSON file with edit keys, for moving saved links to another browser; no sync, no accounts).
- Visitor-facing pages (collection chooser, paused, expired, blocked, unavailable) share the app's look and follow the OS theme. Retire, forget and key-replacement prompts use in-page confirmation dialogs.
- Operator moderation from the command line with an audit trail: block with a reason, close or dismiss reports, unblock, moderation log, denied-host list.
- Server errors are logged as one JSON line (`[service]` with a short request id, method, route, status, error name and message; never aliases, keys, destinations or bodies). The id is shown to the visitor or returned as `requestId`.
- Hourly per-network quotas (30 creations, 10 reports) using hashed, short-lived keys.

Not implemented: redirect-chain checking, custom domains, a public authenticated API, server-side accounts, cross-device sync.

The Tools page lists available utilities and previews 15 planned package tools. To add a separately hosted utility, add an entry (`name`, `description`, `href`, `icon`, `external: true`) to the available tools in `src/tools.ts`.

## Architecture

| Part | Location | Notes |
| --- | --- | --- |
| Frontend (Vite, TypeScript, no framework, hash routing) | `index.html`, `src/` | Built to `dist/` |
| Service logic (API, redirects, quotas, moderation rules) | `server/service.mjs` | Runtime-neutral; takes a D1-style DB adapter |
| Vercel entry | `api/vc-handler.mjs`, `server/vercel.mjs`, `server/libsql-d1.mjs` | Vercel Function + libSQL (Turso) database |
| Routing/headers | `vercel.json` | Rewrites `/api`, `/s`, `/go`, `/preview`, `/health` to the function |
| Local dev server | `vite.config.mjs` | Vite plugin serving the same service on `node:sqlite` (`.data/links.sqlite`) |
| Schema | `server/schema.sql` | Idempotent; used for local, Turso and D1 |
| Cloudflare entry (legacy, kept) | `worker.mjs`, `wrangler.jsonc` | Not used for Vercel deployment |

## Prerequisites

- Node.js 24 (required for built-in `node:sqlite`; `engines` pins `24.x`).
- Google Chrome installed for tests (or set `BROWSER_CHANNEL`).
- For production: a Vercel account and a [Turso](https://turso.tech) (libSQL) database. Turso has a free tier; confirm limits and pricing for your expected traffic before launch.

## Local setup

```bash
npm install
npm run dev        # http://localhost:5173, API and redirects served by the Vite plugin
```

Local data lives in `.data/links.sqlite` (git-ignored). No environment variables are needed locally.

## Environment variables (production)

| Name | Purpose |
| --- | --- |
| `TURSO_DATABASE_URL` | libSQL database URL (`libsql://...`). Required. |
| `TURSO_AUTH_TOKEN` | Database auth token. Required for hosted Turso. Mark as sensitive. |
| `QUOTA_SECRET` | Random string that salts the hashed rate-limit keys. Required in production; without it the keys are unsalted. |

Never commit these values; `.env*` is git-ignored.

## Database setup and migration

Schema changes are versioned. `server/schema.sql` is the baseline (version 1); later changes live in `server/migrations/` and are applied in order, each in one transaction together with its version record in the `schema_migrations` table. Local SQLite is migrated automatically on `npm run dev` and by every operator command; Turso is migrated only by `npm run db:migrate`. `GET /health` reports the schema version.

```bash
# PowerShell: $env:TURSO_DATABASE_URL="libsql://..."; $env:TURSO_AUTH_TOKEN="..."
npm run db:migrate
```

Run this against production before the first deployment and before deploying any release that adds a migration (the current release adds migration 2, the moderation audit columns and log; the service keeps working against version 1 until then). Take `npm run db:backup` first. Never edit a released migration; add a new file and register it in `server/migrations/index.mjs`. The Cloudflare D1 path (`db:init:local`) applies only the baseline and is not maintained.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Dev server with API on local SQLite |
| `npm run check` | TypeScript check |
| `npm run build` | Type check and production build into `dist/` |
| `npm run preview` | Serve the built site with the local API |
| `npm test` | Playwright suite |
| `npm run db:migrate` | Apply schema to `TURSO_DATABASE_URL` |
| `npm run db:backup [FILE]` | JSON backup of links, history, reports and denied hosts |
| `npm run db:backup:auto` | Verified backup into `backups/auto`, at most one per 24 h, newest 7 kept (for a scheduler) |
| `npm run db:verify FILE` | Proves a backup restores into a scratch database and round-trips |
| `npm run db:restore FILE -- --yes` | Restore a backup (replaces reports and history; upserts links and denied hosts) |
| `npm run moderate -- <command>` | `reports [--all]`, `block ALIAS [REASON]`, `unblock ALIAS`, `dismiss ALIAS`, `log [ALIAS]`, `import-denied-hosts FILE` |
| `npm run db:prune [-- --yes]` | Remove old history (daily rows over 400 days, resolved reports over 180 days, stale rate-limit counters); dry run without `--yes` |

### Operations: moderation, backup, restore

The operator commands target **local SQLite by default** and target Turso only when `TURSO_DATABASE_URL` is set in your shell; each prints its target first. Backups are plain JSON written to `backups/` (git-ignored) and contain hashed edit keys, so store them privately. Rate-limit counters are not backed up. The denied-host list starts empty; a maintained phishing/malware feed is not included.

**Automatic backups (local):** `npm run dev` (and `preview`) take a verified backup of `.data/links.sqlite` into `backups/auto/` at start-up and then hourly if the newest is over 24 hours old, keeping the newest 7. Set `LINK_AUTO_BACKUP=off` to disable. Each backup is restored into a scratch database and compared before it is kept; a failure is logged and nothing is rotated out. This only runs while the dev server runs. For Turso, schedule `npm run db:backup:auto` with the Turso variables set (for example from Windows Task Scheduler, cron or a GitHub Action); the same file restores either database.

**Retention:** the dev server runs the same pruning after each successful backup check. The moderation log and open reports are never pruned. Run `npm run db:backup` before `db:prune --yes` on Turso.

**Moderation workflow:** `reports` lists open reports. `block ALIAS reason...` disables the link, stores the reason and time, closes its open reports as actioned and writes a log entry; `dismiss ALIAS` closes reports without blocking; `log` shows what was done. Identical reports for a link within 24 hours are stored once.

For a recovery drill, run `npm run db:backup` against the source database. Before restoring, unset `TURSO_DATABASE_URL`, set `LINK_DB_FILE` to a new scratch path such as `.data/scratch.sqlite`, and run `npm run db:restore backups/FILE.json -- --yes` with your backup filename. Check that the restored links still work. The restore command stops if both target variables are set. For an intentional Turso restore, unset `LINK_DB_FILE` and set the Turso credentials for the intended database. Schedule production backups separately.

## Testing

`npm test` runs the Playwright suite (needs Chrome): browser flows (create, edit, QR, collections, limits, themes, mobile), API tests, `vercel-handler.spec.ts` (the Vercel entry point through the libSQL adapter, using an in-process SQLite stand-in for Turso), `migrations.spec.ts` (versioning, rollback, request-id logging), `phase3-server.spec.ts` (moderation audit, old-format backups, retention, key rotation, redirect statement count, database timeouts), `phase3-ui.spec.ts` (theme, device links, rotation in the browser), `navigation.spec.ts` and `recipient-pages.spec.ts` (navigation, titles, focus, confirmations, responsive dashboard, visitor pages), `ops.spec.ts` (backup/restore round trip, automatic backup rotation and corruption detection, moderation CLI), `dashboard.spec.ts` (analytics maths, CSV, dashboard workflow, bulk actions, alias-probe rate limit), `csp.spec.ts` (builds the site and runs the create flow under the exact CSP from `vercel.json`) and `landing.spec.ts` (QR payloads, colours and SVG, destination checks, landing sections, result panel, QR studio) and `a11y.spec.ts` (structural checks) and `axe.spec.ts` (axe-core WCAG 2.x A/AA scan of every page, the result view, the manage dialog and the dashboard in light and dark themes; automated tools catch only part of the issues, so keyboard and screen-reader review remains manual). These tests do **not** contact a real Turso database or Vercel.

## Deploying to Vercel

1. Create a Turso database and token; run `npm run db:migrate` against it.
2. Import the repository into Vercel. `vercel.json` sets the build command (`npm run build`) and output (`dist`). Node.js version: 24.x.
3. Add `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` and `QUOTA_SECRET` for Production (and Preview if used).
4. Deploy a Preview first and run the verification below. Consider setting the function region near your Turso region in Project Settings to cut redirect latency.
5. Attach your domain and promote to Production.

### Verification after deploy

- `GET /health` returns `{"ok":true}`.
- Create a link, open it from another device, confirm `303` redirect and incremented count.
- Edit the destination with the edit key and confirm the same short address and QR now go to the new destination.
- Submit a test report; block the alias via SQL and confirm the blocked page.
- Create more than 30 links in an hour from one network and confirm the 429.

## Known limitations

- The Vercel path has not been deployed or tested against live Vercel/Turso by the author of this README; behaviour of rewrites preserving the original request path and `x-forwarded-*` headers is relied upon and must be confirmed on a Preview deployment.
- Every redirect makes database round trips to Turso (including a quota cleanup on creation/report requests); latency depends on region proximity.
- Aliases and the edit key are the only authentication; a lost key cannot be recovered.
- A redirect to a single-destination link without an open limit costs two database statements (link lookup, atomic update); collections, capped links and HEAD requests keep the extra denied-host check. Database calls time out after 4 s (reads retry once, writes never) and answer 503 with a request id.
- The CSP in `vercel.json` pins a hash of the inline theme script in `index.html`; if that script changes, update the hash (`csp.spec.ts` fails until you do).
- Moderation is command-line only; there is no operator UI or authenticated admin API. Backups are manual.
- Alias availability checks are limited to 120 per hour per network address, which stops bulk probing through that endpoint. Whether a given alias exists is still observable by opening it (`/s/<alias>`), which is intentionally not rate limited so redirects stay fast.
- The dashboard keeps edit keys in browser storage: anyone with access to that browser profile can manage those links. There is no cross-device sync.
- A redirect costs about three database round trips; no caching layer exists.
- Edit-key counts for old destination URLs are never pruned.
- The legacy Cloudflare files remain but are unmaintained for Vercel; the `.wrangler` folder is local state.
- Automatic backups run only while the dev server runs (or when you schedule the command); backups are only as good as the schedule you set up; also enable any backup/point-in-time features your Turso plan offers before distributing printed QR codes.
