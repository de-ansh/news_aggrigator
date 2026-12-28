-- Retries for page fetches that may work later, and the feed's own copy of each article as a fallback.
ALTER TABLE "articles" ADD COLUMN "attempts" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "articles" ADD COLUMN "next_try_at" DATETIME;
ALTER TABLE "articles" ADD COLUMN "feed_html" TEXT;
ALTER TABLE "article_content" ADD COLUMN "from_feed" BOOLEAN NOT NULL DEFAULT false;
-- One failed try used to fail an article for good, and failed articles are never listed: try them all again.
UPDATE "articles" SET "status" = 'pending' WHERE "status" IN ('fetch_failed', 'extract_failed');
