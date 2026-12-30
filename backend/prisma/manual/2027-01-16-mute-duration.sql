-- Existing owner mutes remain active indefinitely. No existing rows are rewritten or removed.
ALTER TABLE "mutes" ADD COLUMN "paused" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "mutes" ADD COLUMN "expires_at" DATETIME;
