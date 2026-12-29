-- Mutes: words and sources a reader has hidden from the article list. See backend/src/articles/mutes.ts.
CREATE TABLE IF NOT EXISTS "mutes" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "user_email" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "mutes_user_email_kind_value_key" ON "mutes"("user_email", "kind", "value");
