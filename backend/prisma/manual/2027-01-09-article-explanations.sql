CREATE TABLE IF NOT EXISTS "article_explanations" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "article_id" INTEGER NOT NULL,
  "main_point" TEXT NOT NULL,
  "key_terms" TEXT NOT NULL,
  "plain" TEXT,
  "created_at" DATETIME NOT NULL DEFAULT (CAST(strftime('%s','now') AS INTEGER) * 1000),
  CONSTRAINT "article_explanations_article_id_fkey" FOREIGN KEY ("article_id") REFERENCES "articles" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "article_explanations_article_id_key" ON "article_explanations"("article_id");
