# Private reading history

My reading now includes the latest three articles marked read and links to the dedicated Reading history page. The workspace navigation exposes the same destination on every private page.

- The chronological list uses the owner's current read marker and stored mark-read timestamp. Bulk-marked entries are included; this is not a claim about how much of each article was read. Older rows without a date still appear under Date unavailable. Previously recorded items remain accessible regardless of automatic-feed language filters.
- Search title, publisher or section, optionally only saved articles. Its bounded POST request puts no private search query in the URL or service-worker cache. The server uses owner scope and stable date/ID keyset pagination (max 30 rows); no unbounded per-user dataset or article bodies/notes are returned.
- Mark unread clears only `isRead` and `readAt` for the owner. The expected timestamp must still match: if another device marked it read again, the stale action is rejected, the UI reports the conflict, and history refreshes. Already-unread operations are idempotent. Saved flags, notes, highlights, article text and local/synced reading position are untouched.
- A read marker changed to unread no longer appears in the current marked-read list. This deliberately does not erase the article or reset the cursor. Reading statistics continue to reflect current read markers.

Migration `2027-01-14-reading-history.sql` adds only a composite owner/read/date/ID index. The normal backup-gated deployment runner remains unchanged.

Verification: `backend/src/articles/history.test.ts` covers authentication, search, equal timestamps, removed cursor row, undated legacy entries, ownership, stale read timestamp and preservation of existing reader state. `tools/verify-reading-history-ui.mjs` uses a local frontend and original fictional data from the real Fastify/SQLite fixture `backend/tools/verify-reading-history-fixture.ts` (loopback port 43250); all external destinations are blocked. It checks navigation, list paging, saved/search filters, stale-device conflict, retry, mark unread, and private-session clearing across phone, tablet and laptop widths. Run frontend at 127.0.0.1:43249 with NEXT_PUBLIC_API_URL='' and the separate fixture process for the browser test.
