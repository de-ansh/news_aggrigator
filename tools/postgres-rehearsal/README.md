# Clean Reader PostgreSQL qualification (not a cutover)

The recurring extraction transaction timeouts are an operational reason to move from the single-writer SQLite database to PostgreSQL. Do not change the live database as part of this PR. PR #120 isolates parsing and contains transient extraction failures independently.

## Safe disposable rehearsal

From the repository root, install the existing locked backend dependencies and run:

```sh
python3 tools/postgres-rehearsal/rehearse.py --image sha256:<local-postgres-test-image-id>
```

The harness derives both DDLs from the current Prisma schema, generates a new synthetic SQLite database with all sixteen tables populated, starts a uniquely named local container with no network or published ports, copies all columns and IDs in a transaction, compares canonical per-table row counts and SHA-256 hashes, makes a PostgreSQL custom-format dump, restores it into a second database, verifies every hash and the deleted-ID sequence high-water mark, tests an independent read and progress write while an extraction transaction holds a row, and verifies the original SQLite file is byte-identical. It removes only its own disposable test container and temporary fixture. It accepts no database path or production connection URL and uses no real account, book, article, OAuth token, or credential.

This is a compatibility/data fidelity **prototype**, not a production copy utility: it materializes synthetic results in memory. The production importer must stream a consistent, verified offline SQLite snapshot, compare exact column shapes including manual migration history, preserve timestamp/boolean/null/text/sequence semantics, and fail closed on unsupported text or row mismatch.

## Remaining gates before live migration

1. Choose an explicitly pinned, supported and security-scanned ARM64 PostgreSQL image. Dedicated private network and least-privilege application role; no published database port. Bound connection pool and resource limits on the shared two-core VPS.
2. Generate the PostgreSQL Prisma client and port/qualify all raw SQL, date ordering/null behavior, case-sensitive filters, cursor semantics, and write concurrency on a disposable database. Run the full owner-only, cross-account denial, feed, article, queue, progress, marks, vault, encrypted Drive login and voice tests there. No browser or model data may go to another provider.
3. Stream a full-scale fictional corpus representative of the current approximately 1 GB SQLite database, measure startup and query performance under concurrent feed/extraction work and demonstrate bounded health latency and connection use. Confirm free disk and memory reserves.
4. Replace the SQLite-specific server backup and deployment preflight with a consistent PostgreSQL dump plus independent restore, encrypted before Drive upload. Maintain existing retention and fail-closed deploy safety; do not repurpose the previous SQLite backups.
5. Rehearse with a fresh verified offline production snapshot on the server only after explicit approval, without changing public routes or the live SQLite database. Compare counts, canonical per-table hashes, foreign keys, sequences, private token encryption and owner-scoped access. Retain the original encrypted SQLite recovery copy and test a replacement-host restore.
6. Cut over only during an approved maintenance window: stop all Reader writers, take/fingerprint a final consistent SQLite snapshot, import and verify, smoke-test private access, then allow writes. Roll back to SQLite before writes resume if a gate fails. After PostgreSQL has accepted user writes, a rollback requires an explicit reconciliation or a tested reverse data transfer; never silently discard those writes.

No database provider, Docker compose services, authentication settings, journal settings, backup retention or deployment behavior in the production app is modified by this rehearsal.
