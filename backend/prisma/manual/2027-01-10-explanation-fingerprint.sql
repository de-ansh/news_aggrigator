-- Preserve existing rows; regenerate stale explanations lazily when opened.
ALTER TABLE "article_explanations" ADD COLUMN "input_hash" TEXT;
