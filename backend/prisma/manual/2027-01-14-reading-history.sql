-- Index only. Existing read/star/note and synchronized cursor records are unchanged.
CREATE INDEX IF NOT EXISTS "user_article_state_user_email_is_read_read_at_id_idx"
ON "user_article_state" ("user_email", "is_read", "read_at" DESC, "id" DESC);
