-- A book's author, set by the reader in Edit details.
ALTER TABLE "books" ADD COLUMN "author" TEXT NOT NULL DEFAULT '';
