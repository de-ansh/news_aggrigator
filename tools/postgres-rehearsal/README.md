# Clean Reader PostgreSQL qualification (not a cutover)

The recurring extraction transaction timeouts are an operational reason to move from the single-writer SQLite database to PostgreSQL. Do not change the live database as part of this PR. PR #120 isolates parsing and contains transient extraction failures independently.

## Safe disposable rehearsal

From the repository root, install the existing locked backend dependencies and run:

```sh
python3 tools/postgres-rehearsal/rehearse.py --image sha256:<local-postgres-test-image-id>
```

The harness derives both DDLs from the current Prisma schema, generates a new synthetic SQLite database with all sixteen tables populated, starts a uniquely named local container with no network or published ports, copies all columns and IDs in a transaction, compares canonical per-table row counts and SHA-256 hashes, makes a PostgreSQL custom-format dump, restores it into a second database, verifies every hash and the deleted-ID sequence high-water mark, tests an independent read and progress write while an extraction transaction holds a row, and verifies the original SQLite file is byte-identical. It removes only its own disposable test container and temporary fixture. It accepts no database path or production connection URL and uses no real account, book, article, OAuth token, or credential.

This is a compatibility/data fidelity **prototype**, not a production copy utility: it materializes synthetic results in memory. The production importer must stream a consistent, verified offline SQLite snapshot, compare exact column shapes including manual migration history, preserve timestamp/boolean/null/text/sequence semantics, and fail closed on unsupported text or row mismatch.

## Application compatibility qualification

Run the portable backend tests with the actual PostgreSQL-generated Prisma client:

```sh
python3 tools/postgres-rehearsal/qualify-api.py --image sha256:<local-postgres-test-image-id> --offline
```

The script builds from a fresh tracked git archive in a temporary directory. It substitutes the provider and the test fixture harness **only inside that copy**, uses a random disposable database credential, loopback-only published port, separate test schemas with bounded four-connection pools, and removes its own disposable container. It never changes the active checkout's Prisma client or uses a production database URL. The four fixture files that intentionally exercise SQLite manual migrations, SQLite locks/online backup, or SQLite deployment-specific behavior are excluded only from this PostgreSQL run; the normal complete SQLite CI remains unchanged.

The unmodified first PostgreSQL run exposed nine failing tests covering date-null cursor pagination, case-insensitive mute/search/smart-shelf rules, and private semantic-search SQL. A follow-up exposed a nondeterministic concurrent mute-rule-cap breach under Read Committed. This draft preserves SQLite behavior while using the generated PostgreSQL client's case-insensitive filters, explicit NULLS LAST ordering, portable bound SQL and a scoped serializable count+create with bounded conflict retries. The full PostgreSQL portable suite subsequently passed 253 tests (2 pre-existing skips, zero failures); the full SQLite suite passed 269 tests (2 pre-existing skips), and the final 21 affected SQLite tests passed after the serialization change. These are synthetic API/DB tests, not production cutover authorization.

## Remaining gates before live migration

1. Choose an explicitly pinned, supported and security-scanned ARM64 PostgreSQL image. Dedicated private network and least-privilege application role; no published database port. Bound connection pool and resource limits on the shared two-core VPS.
2. The disposable PostgreSQL client/API compatibility suite is now green. Still qualify the actual production PostgreSQL runtime configuration, bounded pool and restricted application role, provider-specific initialization and backup gates, plus synthetic browser entry-point smoke tests. No browser or model data may go to another provider.
3. Stream a full-scale fictional corpus representative of the current approximately 1 GB SQLite database, measure startup and query performance under concurrent feed/extraction work and demonstrate bounded health latency and connection use. Confirm free disk and memory reserves.
4. Replace the SQLite-specific server backup and deployment preflight with a consistent PostgreSQL dump plus independent restore, encrypted before Drive upload. Maintain existing retention and fail-closed deploy safety; do not repurpose the previous SQLite backups.
5. Rehearse with a fresh verified offline production snapshot on the server only after explicit approval, without changing public routes or the live SQLite database. Compare counts, canonical per-table hashes, foreign keys, sequences, private token encryption and owner-scoped access. Retain the original encrypted SQLite recovery copy and test a replacement-host restore.
6. Cut over only during an approved maintenance window: stop all Reader writers, take/fingerprint a final consistent SQLite snapshot, import and verify, smoke-test private access, then allow writes. Roll back to SQLite before writes resume if a gate fails. After PostgreSQL has accepted user writes, a rollback requires an explicit reconciliation or a tested reverse data transfer; never silently discard those writes.

No database provider, Docker compose services, authentication settings, journal settings, backup retention or deployment behavior in the production app is modified by this rehearsal.
