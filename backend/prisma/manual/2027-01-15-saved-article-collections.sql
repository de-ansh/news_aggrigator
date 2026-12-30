-- Additive only: no edits to books, articles, existing collections or user state.
CREATE TABLE IF NOT EXISTS "collection_articles" (
    "collection_id" INTEGER NOT NULL,
    "state_id" INTEGER NOT NULL,
    PRIMARY KEY ("collection_id", "state_id"),
    CONSTRAINT "collection_articles_collection_id_fkey" FOREIGN KEY ("collection_id") REFERENCES "collections" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "collection_articles_state_id_fkey" FOREIGN KEY ("state_id") REFERENCES "user_article_state" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "collection_articles_state_id_idx" ON "collection_articles" ("state_id");
CREATE INDEX IF NOT EXISTS "user_article_state_user_email_is_starred_starred_at_id_idx" ON "user_article_state" ("user_email", "is_starred", "starred_at" DESC, "id" DESC);
