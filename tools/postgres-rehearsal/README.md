# Clean Reader PostgreSQL qualification (not a cutover)

The recurring extraction transaction timeouts are an operational reason to move from the single-writer SQLite database to PostgreSQL. Do not change the live database as part of this PR. PR #120 isolates parsing and contains transient extraction failures independently.

## Safe disposable rehearsal

From the repository root, install the existing locked backend dependencies and run:

```sh
python3 tools/postgres-rehearsal/rehearse.py --image sha256:<local-postgres-test-image-id>
```

The harness derives both DDLs from the current Prisma schema, generates a new synthetic SQLite database with all sixteen tables populated, starts a uniquely named local container with no network or published ports, copies all columns and IDs in a transaction, compares canonical per-table row counts and SHA-256 hashes, makes a PostgreSQL custom-format dump, restores it into a second database, verifies every hash and the deleted-ID sequence high-water mark, tests an independent read and progress write while an extraction transaction holds a row, and verifies the original SQLite file is byte-identical. It removes only its own disposable test container and temporary fixture. It accepts no database path or production connection URL and uses no real account, book, article, OAuth token, or credential.

This is a compatibility/data fidelity **prototype**, not a production copy utility. COPY input is spooled to a temporary file and row hashes are streamed (only fixed-size digests retained). Use `--full-size` for 30,600 additional fictional articles and 25,900 content records. The production importer must stream a consistent, verified offline SQLite snapshot, compare exact column shapes including manual migration history, preserve timestamp/boolean/null/text/sequence semantics, and fail closed on unsupported text or row mismatch.

## Application compatibility qualification

Run the portable backend tests with the actual PostgreSQL-generated Prisma client:

```sh
python3 tools/postgres-rehearsal/qualify-api.py --image sha256:<local-postgres-test-image-id> --offline
```

The script builds from a fresh tracked git archive in a temporary directory. It substitutes the provider and the test fixture harness **only inside that copy**, uses a random disposable database credential, loopback-only published port, separate test schemas with bounded four-connection pools, and removes its own disposable container. It never changes the active checkout's Prisma client or uses a production database URL. The four fixture files that intentionally exercise SQLite manual migrations, SQLite locks/online backup, or SQLite deployment-specific behavior are excluded only from this PostgreSQL run; the normal complete SQLite CI remains unchanged.

The unmodified first PostgreSQL run exposed nine failing tests covering date-null cursor pagination, case-insensitive mute/search/smart-shelf rules, and private semantic-search SQL. A follow-up exposed a nondeterministic concurrent mute-rule-cap breach under Read Committed. This draft preserves SQLite behavior while using the generated PostgreSQL client's case-insensitive filters, explicit NULLS LAST ordering, portable bound SQL and a scoped serializable count+create with bounded conflict retries. The full PostgreSQL portable suite subsequently passed 253 tests (2 pre-existing skips, zero failures); the full SQLite suite passed 269 tests (2 pre-existing skips), and the final 21 affected SQLite tests passed after the serialization change. These are synthetic API/DB tests, not production cutover authorization.

## Full-size rehearsal and opt-in runtime

On 31 December the 995,749,888-byte synthetic SQLite fixture passed 16-table / 56,518-row canonical count/hash parity after import and independent pg_dump/pg_restore (79,759,927-byte dump), preserved the sequence high-water mark, and completed a concurrent independent read/progress update in 44 ms during a held extraction row. The source remained byte-identical. This is not a production test.

The separate `docker-compose.postgres.yml` overlay is opt-in; ordinary SQLite builds and the live controller remain unchanged. The backend image generates the provider-specific Prisma client from the canonical schema using a build argument. The PG entrypoint requires an authenticated owner and PostgreSQL URL, does not apply SQLite manual migrations, and cannot silently open a SQLite database. The PG health endpoint checks database connectivity. App-role initialization, security qualification, backup and rollout orchestration are separate gates. Never activate this overlay by itself.

```sh
docker build -f backend/Dockerfile --build-arg READER_DATABASE_ENGINE=postgresql -t clean-reader-pg-qualification:local .
python3 tools/postgres-rehearsal/qualify-runtime.py --db-image sha256:<local-postgres> --app-image sha256:<built-backend>
```

## Remaining gates before live migration

1. Choose an explicitly pinned, supported and security-scanned ARM64 PostgreSQL image. Dedicated private network and least-privilege application role; no published database port. Bound connection pool and resource limits on the shared two-core VPS.
2. The disposable PostgreSQL client/API compatibility suite is now green. Still qualify the actual production PostgreSQL runtime configuration, bounded pool and restricted application role, provider-specific initialization and backup gates, plus synthetic browser entry-point smoke tests. No browser or model data may go to another provider.
3. Stream a full-scale fictional corpus representative of the current approximately 1 GB SQLite database, measure startup and query performance under concurrent feed/extraction work and demonstrate bounded health latency and connection use. Confirm free disk and memory reserves.
4. Replace the SQLite-specific server backup and deployment preflight with a consistent PostgreSQL dump plus independent restore, encrypted before Drive upload. Maintain existing retention and fail-closed deploy safety; do not repurpose the previous SQLite backups.
5. Rehearse with a fresh verified offline production snapshot on the server only after explicit approval, without changing public routes or the live SQLite database. Compare counts, canonical per-table hashes, foreign keys, sequences, private token encryption and owner-scoped access. Retain the original encrypted SQLite recovery copy and test a replacement-host restore.
6. Cut over only during an approved maintenance window: stop all Reader writers, take/fingerprint a final consistent SQLite snapshot, import and verify, smoke-test private access, then allow writes. Roll back to SQLite before writes resume if a gate fails. After PostgreSQL has accepted user writes, a rollback requires an explicit reconciliation or a tested reverse data transfer; never silently discard those writes.

No database provider, Docker compose services, authentication settings, journal settings, backup retention or deployment behavior in the production app is modified by this rehearsal.

## Candidate image and verified PostgreSQL backups

The existing server PostgreSQL 17 ARM64 image failed strict scanning (5 critical,
50 high). The freshly pulled upstream image was improved but still reported 4
critical and 33 high from its Go-built gosu helper. Reader does not require a
root-to-user transition. The dedicated Dockerfile starts as PostgreSQL uid/gid
70, removes gosu and copies the final filesystem into a new image, so the
unneeded vulnerable executable is absent from both the live filesystem and
shipped layers. The candidate local ARM64 image
`sha256:8dd6c907e89213311fcb79196f56894701f6f21c8e9a9447a8da4fc2fa9faec3`
passed a strict Docker Scout high/critical scan with zero findings. No ignores
or severity overrides. Only this exact scanned image is qualified; repeat the
scan for any rebuild. Confirm the exported image digest after loading on VPS.

`tools/postgres-backup/verified-backup.py` uses a stable exported, read-only
PostgreSQL snapshot for both the custom-format logical dump and streaming
per-table hashes, creates an independent network-disabled same-image restore,
and publishes a new restricted file only after matching hashes. The isolated
actual-image smoke passed authenticated feed, other-account rejection,
restricted DB role, independent backup restore, fail-closed unknown-schema
negative control, and database-unavailable readiness 503. Ensure the
deployment controller and daily encrypted Drive workflow call this verified
helper before enabling PostgreSQL, preserve the app-role setup and migration
history, and retain the old SQLite backup. Never automatically roll back to
SQLite after accepting PostgreSQL writes.

## Learning Paths additive PostgreSQL migration

The active database has 16 tables before Learning Paths. The reviewed SQL in
`backend/prisma/postgres/2027-01-18-learning-progress.sql` adds the one
owner-scoped composite-key table and validates existing shape and defaults on
a repeat invocation. The previous SQLite migration remains for SQLite
rehearsal/recovery only. No SQLite SQL should run on PostgreSQL.

`qualify-learning-migration.py` uses the already qualified *old* application
image and the exact rootless PG image. It checks the 16-table independent dump
restore, adds the table idempotently, verifies all pre-existing table hashes
are unchanged, checks restricted role grants, writes synthetic study progress,
and independently restores the 17-table dump. The verified backup helper
admits exactly these two known table sets during transition and still rejects
any unknown schema. The portable PG API suite also runs the live learning
owner-isolation, CAS, and additive migration tests.

The installed production controller holds schema and backup contract changes.
After explicit review, install the exact new verified-backup helper first
(compatible with both 16/17 tables) with root-owned rollback copy, verify a
current pre-migration PostgreSQL backup/restore, and apply only this reviewed
additive PG SQL as reader_admin. Preserve the existing private database and
role restrictions. Validate the column and primary key contract, test the
candidate image and owner authorization, verify a fresh 17-table restore, and
update the admitted schema marker with the exact candidate schema digest.
Do not run SQLite SQL, swap back to SQLite, loosen checks, or auto-rollback
database contents once PostgreSQL writes continue. If app activation fails,
keep the additive table and revert only to a compatible previous PG app.
