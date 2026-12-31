-- Add only private study progress; existing content and user state remain unchanged.
CREATE TABLE IF NOT EXISTS "learning_progress" (
  "user_email" TEXT NOT NULL,
  "path_id" TEXT NOT NULL,
  "step_id" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'not_started',
  "notes" TEXT NOT NULL DEFAULT '',
  "revision" INTEGER NOT NULL DEFAULT 1,
  "updated_at" DATETIME NOT NULL,
  PRIMARY KEY ("user_email","path_id","step_id")
);
