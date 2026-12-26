-- 2026-12-26: read/star state becomes per user. Existing rows go to the admin.
-- Run once: sed "s/__ADMIN_EMAIL__/$ADMIN_EMAIL/" prisma/manual/2026-12-26-per-user-state.sql > /tmp/m.sql && npx prisma db execute --file /tmp/m.sql --schema prisma/schema.prisma
-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_user_article_state" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "article_id" INTEGER NOT NULL,
    "user_email" TEXT NOT NULL,
    "is_read" BOOLEAN NOT NULL DEFAULT false,
    "is_starred" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "read_at" DATETIME,
    "starred_at" DATETIME,
    CONSTRAINT "user_article_state_article_id_fkey" FOREIGN KEY ("article_id") REFERENCES "articles" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_user_article_state" ("user_email", "article_id", "id", "is_read", "is_starred", "notes", "read_at", "starred_at") SELECT '__ADMIN_EMAIL__', "article_id", "id", "is_read", "is_starred", "notes", "read_at", "starred_at" FROM "user_article_state";
DROP TABLE "user_article_state";
ALTER TABLE "new_user_article_state" RENAME TO "user_article_state";
CREATE UNIQUE INDEX "user_article_state_article_id_user_email_key" ON "user_article_state"("article_id", "user_email");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;


