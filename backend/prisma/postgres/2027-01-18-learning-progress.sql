-- Reviewed PostgreSQL equivalent of the additive SQLite migration.
-- Apply as reader_admin in a transaction, never as reader_app.
BEGIN;
CREATE TABLE IF NOT EXISTS "learning_progress" (
  "user_email" TEXT NOT NULL,
  "path_id" TEXT NOT NULL,
  "step_id" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'not_started',
  "notes" TEXT NOT NULL DEFAULT '',
  "revision" INTEGER NOT NULL DEFAULT 1,
  "updated_at" TIMESTAMP(3) NOT NULL,
  PRIMARY KEY ("user_email","path_id","step_id")
);
DO $$
DECLARE actual text[];
DECLARE pk text[];
BEGIN
  SELECT array_agg(column_name::text||':'||data_type::text||':'||is_nullable::text||':'||coalesce(datetime_precision::text,'') ORDER BY ordinal_position)
    INTO actual FROM information_schema.columns
    WHERE table_schema=current_schema() AND table_name='learning_progress';
  IF actual IS DISTINCT FROM ARRAY['user_email:text:NO:','path_id:text:NO:','step_id:text:NO:','status:text:NO:','notes:text:NO:','revision:integer:NO:','updated_at:timestamp without time zone:NO:3']::text[] THEN
    RAISE EXCEPTION 'LearningProgress column contract mismatch';
  END IF;
  SELECT array_agg(k.column_name::text ORDER BY k.ordinal_position) INTO pk
    FROM information_schema.table_constraints tc
    JOIN information_schema.key_column_usage k ON tc.constraint_schema=k.constraint_schema AND tc.constraint_name=k.constraint_name
    WHERE tc.table_schema=current_schema() AND tc.table_name='learning_progress' AND tc.constraint_type='PRIMARY KEY';
  IF pk IS DISTINCT FROM ARRAY['user_email','path_id','step_id']::text[] THEN
    RAISE EXCEPTION 'LearningProgress primary key mismatch';
  END IF;
  IF (SELECT column_default FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='learning_progress' AND column_name='status') IS DISTINCT FROM '''not_started''::text'
    OR (SELECT column_default FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='learning_progress' AND column_name='notes') IS DISTINCT FROM '''''::text'
    OR (SELECT column_default FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='learning_progress' AND column_name='revision') IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION 'LearningProgress default contract mismatch';
  END IF;
END $$;
COMMIT;
