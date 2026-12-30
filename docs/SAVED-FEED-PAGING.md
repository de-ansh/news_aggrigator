# Bounded saved-article feed

The feed's Saved view previously loaded and sorted the entire saved library and requested excerpts for every item. My reading and the wide-screen reading shelf then downloaded the same full list and displayed only 12 or 3 items.

The existing GET /api/articles/starred now selects owner-scoped saved state in database order, asks for at most limit+1 rows (1–50, default 50), and calculates excerpts only for the returned page. The array response retains the previous fields; X-Reader-Saved-Cursor signals the next page. The cursor is a validated encoding of the last saved timestamp and state ID, not an authorization token. Owner scoping applies to every request. Null legacy timestamps follow dated items with deterministic tie ordering. A removed boundary row does not shift the next page; articles newly saved above the boundary appear after refresh. Existing title and full-body search, article metadata, excerpts, and explicitly saved non-English/incomplete articles remain available.

The mobile/desktop feed requests 50 at first and uses Load more; My reading asks for 12; wide-screen shelf asks for 3. The API is no-store as before, existing service-worker route scope remains unchanged, and no new dependency, migration, network service, or permissions. The saved-state composite index already introduced by collection PR #100 supports this query.

Synthetic 1,000-article fixture, uncompressed JSON response sizes:
- Entire list equivalent: 379,707 bytes.
- 3-item shelf: 1,144 bytes (99.7% smaller).
- 12-item My reading: 4,564 bytes (98.8% smaller).
- First 50-item feed page: 19,004 bytes (95.0% smaller).
These measure response payload, not production network latency; other requests and rendering time are not included.

The backend tests cover owner scoping, invalid bounds/cursors, 1,000 entries, full-body search, null timestamps, new saves and cursor-item removal during pagination. The real browser harness checks the page and preview request sizes, search and boundary removal across phone/tablet/laptop widths using disposable SQLite.
