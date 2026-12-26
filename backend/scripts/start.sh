#!/bin/sh
# Container start: apply each one-off SQL migration in prisma/manual once, in name order, then start the server.
# Applied names are recorded in data/.applied-migrations (on the data volume, next to the database).
# Before each one, the database is copied to data/reader.db.before-<migration>, so a bad migration can be undone by hand.
set -eu
cd /app/backend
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
