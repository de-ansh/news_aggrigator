-- An additive owner-scoped cursor table: read/star/note states remain unchanged.
CREATE TABLE IF NOT EXISTS "article_progress" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "article_id" INTEGER NOT NULL,
  "user_email" TEXT NOT NULL,
  "fraction" REAL NOT NULL CHECK ("fraction" BETWEEN 0 AND 1),
  "anchor" INTEGER CHECK ("anchor" IS NULL OR "anchor" BETWEEN 0 AND 4000000),
  "content_hash" TEXT CHECK ("content_hash" IS NULL OR (length("content_hash") = 64 AND "content_hash" NOT GLOB '*[^0-9a-f]*')),
  "revision" INTEGER NOT NULL DEFAULT 1 CHECK ("revision" > 0),
  "updated_at" DATETIME NOT NULL,
  CONSTRAINT "article_progress_article_id_fkey" FOREIGN KEY ("article_id") REFERENCES "articles" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CHECK (("anchor" IS NULL AND "content_hash" IS NULL) OR ("anchor" IS NOT NULL AND "content_hash" IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS "article_progress_article_id_user_email_key" ON "article_progress"("article_id", "user_email");
CREATE INDEX IF NOT EXISTS "article_progress_user_email_updated_at_idx" ON "article_progress"("user_email", "updated_at" DESC);
