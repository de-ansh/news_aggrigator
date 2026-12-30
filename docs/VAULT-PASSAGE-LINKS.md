# Private passage visits

Knowledge Vault results, daily review, and Markdown exports link to the document and an opaque mark ID in a URL fragment. The existing authenticated document-scoped marks endpoint resolves the ID; no private quote, note, Drive identifier, new endpoint, or external service is used. The lookup bypasses cached mark responses; deleted, malformed, and unavailable marks do not trigger a guessed jump.

- Articles validate the saved range against its normalized excerpt, or recover a uniquely matching exact quote of at least 25 characters after an edit.
- PDFs verify the saved page's real text layer; bookmarks open the specified page. EPUBs resolve valid CFIs via the actual book and verify highlighted text. If the source has changed, report that the passage could not be confirmed.
- A visit is a preview, not a read session: the article's progress sync, local cursor and automatic read status are suppressed; book page turns do not write progress. Resume reading reloads the ordinary reader and its original cursor. No schema, auth, service-worker, or dependency changes.

## Checks

From the repository:
```
python3 tools/make-vault-visit-fixtures.py /tmp/reader-visit-fixtures
# Run frontend locally on 127.0.0.1:43244 with NEXT_PUBLIC_API_URL=''
# Install Playwright separately; its path can be supplied in READER_VISIT_PLAYWRIGHT.
READER_VISIT_FIXTURES=/tmp/reader-visit-fixtures node tools/verify-vault-visit.mjs
```

The browser harness intercepts all network requests and blocks non-loopback origins. It uses synthetic accounts, articles, PDF and EPUB bytes, direct links, same-document hash changes, stale/deleted marks, and ordinary reading-position restoration. It asserts no progress/read writes during preview and no external requests. Existing owner-isolation tests cover book/article marks and Vault.
