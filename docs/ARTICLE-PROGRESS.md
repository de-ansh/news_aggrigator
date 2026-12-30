# Private cross-device article progress

Clean Reader records a bounded fraction and, when available, a character offset and SHA-256 fingerprint of the displayed article text. The offset restores the same passage when the text fingerprint matches; otherwise the fraction gives an approximate position. No article text is sent to the progress endpoint. Reading status, stars, highlights, and notes remain separate.

An authenticated owner receives their most recent in-progress articles on the home feed and Reading page. The migration `backend/prisma/manual/2027-01-11-article-progress.sql` adds an owner/article-unique cursor table without rewriting existing state. Follow the existing migration/backup procedure before deploying; older builds can ignore this additive table.

The server uses a revision, not a device timestamp, for compare-and-set saves. Each accepted move or explicit restart advances the revision. A lost acknowledgement may be retried idempotently; a stale write receives a conflict. Reopening the article offers the choice to use the other device's position or keep this spot. Simply opening an article, jumping to its outline or source evidence, or resizing the viewport does not save a new position. A restart is explicit.

The browser maintains a bounded owner-scoped journal for offline use. Pending moves retry on reconnection, focus, or home feed refresh. It clears private local records on sign-out and account changes; requests carry an authenticated scope guard. Legacy local positions are adopted only when no server position exists. No external model or storage provider receives reading positions.

Synthetic qualification uses two independent browser contexts and an isolated real SQLite/Fastify API. No private article contents or production accounts are needed.
