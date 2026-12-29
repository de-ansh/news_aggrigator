# Clean Reader

A distraction-free reader for two things: articles from RSS feeds, shown as clean text, and your own PDF, EPUB, MOBI and CBZ books, kept in your Google Drive. No ads, no trackers, no recommendations.

Live at https://news.signalworklabs.dev (Google sign-in).

## What it does

**Articles**
- Feeds are fetched every 30 minutes and each article's page is turned into clean text with Mozilla Readability. When a site blocks that, the feed's own copy is shown, with a link to the original.
- A chronological list, a list grouped by source, full-text search, stars and read state (per user).
- Reading settings: text size, font, spacing, width and theme (light, sepia, dark, automatic). A progress bar and minutes left; it remembers where you stopped; next/previous article (`n` / `p`).
- Sources are managed by the admin (`ADMIN_EMAIL`); everyone else reads them.

**Books**
- Pick PDFs, EPUBs, MOBIs and CBZ comics from your Google Drive (Google Picker, `drive.file` access only). The books stay in your Drive; the server keeps only the shelf, your progress, bookmarks, highlights and notes, so they follow you across devices.
- MOBI (the older Kindle format, inside most `.mobi` files) and CBZ comics are converted to EPUB in your browser when you open them. DRM-protected Kindle books and KF8/AZW3 files can't be opened.
- PDF: swipe or tap to turn, pinch to zoom, one or two pages, dark pages, select and copy text, highlights.
- EPUB: the same reading settings as articles, minutes left in the chapter, highlights and notes.
- Both: contents (beside the book on wide screens), a position slider, search inside the book, offline copies, and a Library with Continue reading, sort and filter.
- Google Drive stays connected: you sign in to Drive once, and the server keeps that login (encrypted) to hand the browser short-lived tokens.

**App**: installable (PWA); pages and books opened before work offline.

## Stack

pnpm monorepo, Node 22.
- `backend/`: Fastify 5, Prisma 6, SQLite (`backend/data/reader.db`, not in git), node-cron for the feed and extraction jobs (in the server process), rss-parser, @mozilla/readability, jsdom, sanitize-html.
- `frontend/`: Next.js 15 (app router, client components), pdf.js, epub.js.
- Sign-in: oauth2-proxy (Google) in front of everything; the backend trusts its `X-Forwarded-Email`.

## Run it locally

```bash
corepack enable
pnpm install --frozen-lockfile
pnpm db:generate
pnpm dev
# Frontend: http://localhost:4001   Backend: http://localhost:4000
```

Locally there is no sign-in: with `ADMIN_EMAIL` unset, everything belongs to the user `local`. The books need `NEXT_PUBLIC_GOOGLE_CLIENT_ID`, `NEXT_PUBLIC_GOOGLE_API_KEY` and `NEXT_PUBLIC_GOOGLE_APP_ID` (see `docker-compose.prod.yml` for what each is).

Jobs by hand: `pnpm fetch` (feeds), `pnpm extract` (pending articles), `pnpm seed` (starter sources).

## Tests

```bash
cd backend && npm test && npm run typecheck   # node:test via tsx; each test file builds its own throwaway database
cd frontend && npm test && npx tsc --noEmit -p .
```

CI (`.github/workflows/ci.yml`) runs both on every pull request and on `main`.

## Deploy

Production runs with Docker Compose on one server:

```bash
docker compose -p news-reader -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```

- Settings files next to the compose files, kept out of git: `.env`, `auth.env` and, optionally, `drive.env`. The header of `docker-compose.prod.yml` lists every value.
- Database changes are SQL files in `backend/prisma/manual/`, applied once each, in name order, by `backend/scripts/start.sh` when the backend starts. The database is copied to `data/reader.db.before-<file>` first.
- The server deploys `main` by itself once CI has passed on it.

## Layout

```
backend/src/server.ts          API, sign-in hook, per-user state
backend/src/scheduler.ts       feed fetch (30 min) and extraction (5 min) jobs
backend/src/services/          feed fetching and article extraction
backend/src/books/             shelf, progress, bookmarks and highlights
backend/src/drive/             server-kept Google Drive login
frontend/app/                  pages: list, grouped, article, sources, library, book
frontend/components/           PDF and EPUB readers, contents, search, settings
frontend/lib/                  API client and the readers' logic (with tests)
frontend/public/sw.js          offline support
```

## License

MIT


### Private Medium reading

In the article list, select **Save Medium article**, paste a Medium-hosted story URL, and use **Save & read**.
The resolver requests the normal publisher page without cookies or a third-party mirror, retains readable paragraphs,
code blocks and images, and saves a token-free original URL. An author-issued Friend Link is sent only to Medium;
the access query is not stored. Medium may still require sign-in, or mark a story as restricted even with a Friend Link.
In that case, open the original in your browser and use the optional plain-text import only for text you already have
permission to read. No hidden page state or paywall bypass is used. Level Up Coding is an explicitly supported custom-domain publication. Other custom domains must be independently added to the allowlist. Feed-provided previews remain explicitly labeled as the feed copy.

**Retry failed Medium articles** requeues at most 100 known failed Medium-hosted stories with the existing scheduler.
It does not change unrelated failures or rerun the entire archive.

Production is a single-owner private reading workspace: the configured `ADMIN_EMAIL` must match the trusted
Google-authenticated email header for every private API. The proxy must continue stripping client-supplied identity
headers and the backend must remain inaccessible directly from the internet. The unauthenticated container health endpoint
`GET /healthz` returns only an OK indicator. Offline saved content remains on the owner's device and should be used on a
trusted, personal browser profile. Local development without `ADMIN_EMAIL` remains local-only.

### Find an authorized free version & save formatted browser content

**Find free version** checks the normal publisher page for a visibly advertised, same-story author Friend Link.
If the publisher blocks the request or no explicit link is found, it queries the configured public search indexes
when you press Find free version. Only the public title derived from the URL and story ID are sent; no access
token, private library data, or raw article text is transmitted. The result shows exact-story indexed Friend Links
and closely matching possible public copies, clearly labeled as unverified. The app does not fetch arbitrary
result URLs or import search snippets as articles. No keys are guessed, no mirror or unauthorized publisher API is used.
By default (`PUBLIC_SEARCH_PROVIDER=auto`), the backend tries [Exa's Search API](https://exa.ai/docs/reference/search)
if `EXA_API_KEY` is configured, then Tavily if the first index has no exact-story Friend Link or is unavailable.
Without a Tavily key it uses Tavily's [documented keyless mode](https://docs.tavily.com/documentation/keyless),
which is free but rate-limited. For more reliable coverage, configure `TAVILY_API_KEY` and/or `EXA_API_KEY`
in the backend environment (private Compose .env), never in frontend variables or Git. Configure free-tier
usage limits at the provider before enabling a key; the app does not purchase credits or retry billing challenges.
Set `PUBLIC_SEARCH_PROVIDER=tavily` or `exa` to use only one index, or `off` to disable external search while
keeping the publisher and manual lookup. Unknown modes fail closed.
Search requests are capped at six per minute per provider and two concurrent requests per backend, with
a provider cooldown after failures (at least five minutes after rate limits, honoring Retry-After).
Ordinary public metadata is cached in memory for at most 15 minutes (empty results for two minutes);
access-bearing Friend Links are not cached or saved. A search limit or provider failure is distinguished from no match.

Save found version & read uses the selected same-story Friend Link. If normal publisher access still fails, the app does not save a preview. For a public cross-post, open and verify it first.

The optional local Chrome extension in [tools/medium-clipper](tools/medium-clipper/README.md) reads the visible
article in the current tab (including a confirmed author cross-post) on your explicit action and sends the formatted capture only to your local
Clean Reader. It preserves paragraphs, headings, lists, code, secure images, captions, tables and links.
Embedded frames become links, scripts and hidden nodes are excluded, and the server sanitizes the result again.
It is designed for content you can already read and are allowed to save; it does not provide access to locked stories.

### Mobile reading and listening
The reader keeps the screen awake while a book or article is visible (turn it off with the Keep screen on control).
The lock is released in the background and on close. Positions are journaled locally before delayed network saves,
and flushed when the page is hidden. An EPUB already downloaded remains readable even if Drive refresh fails.

Device read-aloud uses only voices marked as local by the browser. The recommended voice follows the reading language and device locale;
choose another installed voice or preview the fixed English voice sample without reading private text. Clean Reader never selects an
unspecified browser voice; if the device has no local voice, reading stays paused. For better voices on Android, open Settings and search
for [**Text-to-speech output**](https://support.google.com/accessibility/android/answer/6006983), select your device's speech engine, use its **Install voice data** option to download a matching local
language/voice, and reopen Clean Reader. Names/settings vary by Android version and device. On iOS, see Accessibility → Read & Speak
(or [Spoken Content](https://support.apple.com/111798)) → Voices. Only downloaded voices that the browser reports as local appear; some devices expose fewer choices
and voice quality varies. Use speed selection, bounded utterances and explicit resume if speech encounters an error.
For listening with the screen locked, select Background, choose a basic English voice and prepare a section. This deliberately
uses the private Clean Reader backend's Debian eSpeak NG executable; selected text is processed in memory, not stored, logged or
sent to another provider. The browser plays a standard WAV media track with OS media controls where supported; lock-screen metadata does not reveal the article or book title. Sections are bounded
to 12,000 characters/48 parts and prepared one at a time. Very long books require another section when a track ends; background
continuation and screen wake lock are subject to the browser/OS, and force-closing the PWA can stop playback.


### My reading and listening queue
My reading brings the current books and local article positions, saved articles and book shelf into one accessible page.
The article queue is device-local, only stores IDs and short titles/source labels, is cleared on sign-out, and can be reordered.
Queue playback uses the private background-audio option and automatically prepares another bounded section at its end.
An unavailable article is explicitly announced; feed previews are labeled as such, not represented as full articles.
If the operating system blocks automatic playback, tap Play on the prepared section; this does not promise uninterrupted playback after force-closing the PWA.

### Knowledge Vault

Open **Knowledge Vault** from the reader sidebar to find your own saved
highlights, annotation notes, book metadata and saved articles. Search the
selected category, use existing book collections as topic filters, and revisit
up to three existing highlights each UTC day. Export the currently visible
page of results as a local Markdown file containing escaped text, reader links
and saved locations (links open the reader, not the exact highlight). Searches
and review results stay in memory only, are capped by source, use no external
model, and never retrieve Drive book content or Drive credentials. No database
migration or additional dependency is needed. General article tagging and
full-library export are not included in this release.

### Smart reading inbox

Open **Smart inbox** from Articles. The private endpoint returns at most 250 recent extracted articles per selected
source and unread/saved/all filter. It uses title-keyword topics and a transparent score (unread +12, saved +6,
published in the last 24 hours +3, full text rather than feed preview +2). Same URLs ignoring known marketing
parameters and conservatively similar substantial titles within seven days are grouped visually, not merged or deleted.
Every alternate stays individually readable. The daily brief is up to five highly ranked unread groups from the last 24
hours (no external AI or automatic messages). Older articles remain accessible in Articles. No new database schema,
credentials or network providers.

### Private newsletter imports

From the article list choose **+ Newsletter** to save text, HTML, or a single-part UTF-8/ASCII `.eml` file you already have permission to read. The owner must explicitly confirm permission. Imported issues are saved in the manual **Imported newsletters** source and initially starred. No mailbox is connected, no mail is sent, and no publisher is contacted. Content is sanitized; images, active embedded content, hyperlinks and visible web URLs are removed to avoid tracking and private access links. An optional public original URL is stored without query or fragment. Email routing headers and attachments are not stored. Multipart messages, unsupported encodings, encoded subjects without a manually entered title, and oversized files are rejected; paste the readable content instead. Identical title/text imports reuse the existing article without replacing annotations. In the private single-owner deployment, the same owner authentication protects imported content and all reader routes.

For public Substack issues, use the publication's public RSS feed in **Sources**; private email imports never enter the feed-fetch queue.

### Podcast and episode links

Clean Reader preserves public RSS/Atom audio and video enclosures, direct article audio sources, known podcast player links, and explicit episode metadata. The article page shows a separate **Listen to the episode** panel; feed cards label entries with saved episode metadata. For a direct HTTPS audio enclosure, tap **Play** to stream it from the publisher in a persistent native player. It stays mounted across in-app article navigation and supports background/lock-screen playback and system media controls on compatible browsers. Playback is anonymous cross-origin (no publisher cookies or referrer), only after explicit consent, and stops on sign-out or when you start read-aloud. If the publisher disallows cross-origin playback, use the original audio link; Spotify/Apple and other episode pages open at the publisher. Reader never embeds third-party frames, preloads before Play, proxies/downloads the episode through its server, saves audio to offline storage, or accepts URLs containing credentials, local/IP hosts or common signed-token query names. The phone/browser can still suspend playback, particularly if the tab is closed or reclaimed. Episode-only entries remain available even without a transcript, and can be marked finished manually.

Older entries recover links from retained feed or cleaned article HTML; normal feed refresh fills missing enclosure metadata without replacing article text, highlights or saved reading state. Previously stripped embeds that are missing from both retained copies and current feeds cannot be reconstructed; use the original publisher page. Written extraction and offline reading remain separate from episode playback.

For an existing self-hosted database, apply the additive `backend/prisma/manual/2027-01-07-article-media.sql` migration after taking and verifying a backup, before starting the new backend. It adds nullable URL-metadata fields only.

When the optional self-hosted neural runtime is enabled, **Listen · Natural** is the preferred article action. It prepares a short Piper section on the private Reader server only after tapping Listen, then plays it and prefetches the next short section while listening. The browser may require a second tap on its native audio control. If neural playback fails, retry or explicitly choose a basic voice; local device speech remains available under More. No model/provider/download or server storage is added by this UI. Books and the listening queue keep their existing voice workflow.

Stack Overflow's regular blog RSS omits native podcast enclosures. For that exact public blog source, Clean Reader also checks the publisher's official podcast RSS as bounded metadata (fixed HTTPS URL, no redirects, conditional refresh). A unique exact title, publication day and consistent ART19 episode identity must match before an enclosure is associated with an existing or new blog article. This recovers earlier entries without duplicate articles, rewriting text or reading state. ART19 iframe references become ordinary publisher page links; audio links come only from published enclosures, never guessed or downloaded by the server.

Automatic news feeds, source groups and Smart Inbox show only articles detected as English. Language identification runs locally against bounded title/article prose (no translation API). Existing rows are classified newest-first in small resumable batches after upgrade; unclassified or uncertain automatic articles stay out of these views until classified. This does not delete articles or change highlights, notes or reading state. Explicitly starred items, manually imported items and direct article links remain accessible. Language identification is probabilistic; particularly short or code-only entries may remain uncertain.

For existing installations, the additive `backend/prisma/manual/2027-01-08-article-language.sql` migration adds one nullable metadata column and its query index. Keep the normal pre-deployment backup and startup migration path.

#### Scale Engineer (public blog index)

Scale Engineer has no verified RSS endpoint. Its publisher-provided structured metadata at `https://scaleengineer.com/blog` can be subscribed to as source type `scale-engineer`. Clean Reader reads only the six newest public article references, at most once every six hours on a running instance, and never follows archive pagination or copies an entire archive. Dates come from the publisher; ordinary article extraction and the English-only filter still apply. To add it to an existing personal workspace, enter `https://scaleengineer.com/blog` under Sources, then assign the desired section. The owner-only source endpoint uses `type: scale-engineer`, `feed_url: https://scaleengineer.com/blog`, and `title: Scale Engineer`. No automatic subscription is added on deployment.

#### Daily edition

The private Daily Edition is a rolling, curated 48-hour reading list. It selects at most twelve unread, English technical stories from a bounded recent window, with at most three stories per topic and two per subscription. It uses title-keyword evidence for applied AI/agents, ML/retrieval, backend/distributed systems, and infrastructure/reliability; clear reasons are shown, not generated summaries or factual claims. Related titles/links are conservatively collapsed in the edition only. Existing article lists, saved items, and notes are unchanged. Nothing is sent to an external AI service; no new network fetches, database changes, or credentials are required. Muted sources and words are respected.

#### Public publisher network boundary

Publisher RSS, normal articles, source discovery, curated JSON/Markdown indexes, The Daily Diff, Scale Engineer, public podcast metadata and dictionary lookups use the same bounded public-only GET transport. DNS is resolved once per hop and the socket is pinned to a validated public IPv4 address; mixed or special-purpose answers, IP literals, local names, credentials, nonstandard ports, redirects to private addresses and HTTPS downgrades fail closed. HTTPS preserves the publisher hostname for certificate checks; no cookies, authorization or proxy are used. Legacy HTTP feeds may upgrade to HTTPS; IPv6-only publishers are intentionally not fetched. Source discovery has a total 20-second budget and bounded probes, each request has at most five redirects and a 15-second overall deadline, and wire/decompressed bodies are limited to 5 MiB for pages / 10 MiB for feeds (smaller limits for fixed metadata). No audio/video/image bodies are collected; existing directly linked audio is still playable by the browser after a user tap. Medium retains its separate publication/same-story authorization checks and uses the shared special-address predicate and socket pin. Existing Google OAuth, local model transports and fixed authenticated public search API calls remain separate. This hardens the application transport, not a replacement for infrastructure egress/firewall policy.


Automatic article lists (including Daily Edition and Smart Inbox) also hide feed-only teaser text shorter than 300 words, or feed copies with unknown word counts. Page-extracted short posts, longer feed copies, English podcast episodes with stored media links, manual imports, and explicitly saved items remain available. The cutoff is a heuristic rather than proof of a full article. Hidden rows and their reading state are retained, and search, pagination, source counts and mark-all-read use the same automatic filter.
