-- Additive owner-scoped queue: no change to content, reading progress or existing state.
CREATE TABLE IF NOT EXISTS "listen_queues" (
  "user_email" TEXT NOT NULL PRIMARY KEY,
  "article_ids" TEXT NOT NULL CHECK (length("article_ids")<=1200),
  "revision" INTEGER NOT NULL DEFAULT 1 CHECK ("revision">0),
  "updated_at" DATETIME NOT NULL
);
