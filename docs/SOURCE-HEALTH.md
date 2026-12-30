# Source health and targeted retries

The Sources page separates a recent successful ingestion from a new article. A valid empty/unchanged feed is a successful check with zero new entries. Scale Engineer's special bounded index adapter retains its established six-hour cache; an ingestion check does not force a new network request. The last successful timestamp survives failed or interrupted attempts. Existing source rows have null new fields after migration; no synthetic outcomes are inferred.

- The owner-only, no-store `GET /api/sources` exposes last attempt, last success, fixed failure category, newly inserted entry count and current in-process refresh state.
- `GET /api/sources/check` now reports recorded failures only. It does not contact publishers or mutate articles. The older GET-triggered full refresh has no application caller.
- Explicit `POST /api/sources/:id/refresh` accepts only a valid stored numeric source ID (empty JSON body), rejects manual collections, returns 202, and runs the existing RSS/Atom/list ingestion path. It never accepts a URL. All publisher requests retain public-address validation, pinned DNS, redirect and response limits. Extraction follows the existing timer.
- Startup, recurring and manual ingestion share one in-process job slot; overlapping refreshes are declined. Manual retry cooldown is one minute per source, persisted through restarts. Scheduled refreshes retain their existing cadence. Standalone operator CLI invocations should not run alongside the server; conditional outcome writes avoid an earlier attempt replacing a newer outcome.
- Failure explanations are fixed, bounded messages; never store publisher response bodies, URLs, credentials or raw exception text. Retain older articles, state and last success on any failure. A crashed check is displayed as interrupted until the next attempt.

Migration: `2027-01-12-source-health.sql` adds four nullable columns; the existing migration runner backs up the database before applying it. No auth, network safety, dependencies, ingestion schedule, article state or existing extraction rules are changed.

Local verification:
- Exact prior schema copied into synthetic SQLite, populated with a fictional article/read/star/note state, then migrated using Prisma; old state and integrity check passed.
- Backend test `backend/src/sources/health.test.ts` covers owner auth, read-only inspection, invalid body and ID, unsafe stored address, overlap, cooldown, failure/recovery, zero-new success, existing state preservation.
- `tools/verify-source-health-ui.mjs` uses an isolated loopback frontend, fictional sources and Playwright. It intercepts all network requests and blocks non-loopback traffic. Test 320, 390 dark, 768, and 1440 widths; retry, filter, search, cooldown, source/section/mute/OPML settings and private-session clear.
