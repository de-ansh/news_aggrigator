-- Add only reversible display metadata; existing articles, marks and reading state remain intact.
BEGIN IMMEDIATE;
ALTER TABLE "articles" ADD COLUMN "language" TEXT;
CREATE INDEX "articles_status_language_published_at_id_idx" ON "articles" ("status", "language", "published_at" DESC, "id" DESC);
COMMIT;
