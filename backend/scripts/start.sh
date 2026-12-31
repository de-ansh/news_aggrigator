#!/bin/sh
# Container start: apply each one-off SQL migration in prisma/manual once, in name order, then start the server.
# Applied names are recorded in data/.applied-migrations (on the data volume, next to the database).
# Before each one, the database is copied to data/reader.db.before-<migration>, so a bad migration can be undone by hand.
set -eu
cd /app/backend
# The build records the provider; PostgreSQL never runs SQLite manual SQL or
# falls back to a local database. A dedicated migration operator initializes PG.
provider=$(cat prisma/.reader-provider)
case "$provider" in
  postgresql)
    test -n "${ADMIN_EMAIL:-}" || { echo "PostgreSQL deployment requires owner authentication" >&2; exit 1; }
    test -n "${DATABASE_URL:-}" || { echo "Missing PostgreSQL database configuration" >&2; exit 1; }
    export READER_DATABASE_ENGINE=postgresql
    exec node_modules/.bin/tsx src/server.ts
    ;;
  sqlite) :;;
  *) echo "Unrecognized database provider" >&2; exit 1;;
esac
applied=data/.applied-migrations
touch "$applied"
for f in prisma/manual/*.sql; do
  [ -e "$f" ] || continue
  name=$(basename "$f")
  grep -qxF "$name" "$applied" && continue
  [ -f data/reader.db ] && cp data/reader.db "data/reader.db.before-$name"
  # Rows that existed before per-user state belong to the admin ("local" in dev, where there is no login).
  sed "s/__ADMIN_EMAIL__/${ADMIN_EMAIL:-local}/g" "$f" > /tmp/migration.sql
  echo "Applying migration $name"
  node_modules/.bin/prisma db execute --file /tmp/migration.sql --schema prisma/schema.prisma
  echo "$name" >> "$applied"
done
exec node_modules/.bin/tsx src/server.ts
