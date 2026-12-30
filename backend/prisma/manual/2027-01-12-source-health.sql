-- Additive only: existing successful timestamps, feeds, articles and reader state are unchanged.
ALTER TABLE "sources" ADD COLUMN "last_attempt_at" DATETIME;
ALTER TABLE "sources" ADD COLUMN "last_fetch_outcome" TEXT;
ALTER TABLE "sources" ADD COLUMN "last_fetch_failure" TEXT;
ALTER TABLE "sources" ADD COLUMN "last_added_count" INTEGER;
