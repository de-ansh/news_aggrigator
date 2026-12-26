-- 2026-12-27: per-user book library and reading progress (books stay in each user's Google Drive).
-- Run once, after 2026-12-26-per-user-state.sql: npx prisma db execute --file prisma/manual/2026-12-27-books.sql --schema prisma/schema.prisma
-- CreateTable
CREATE TABLE "books" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "user_email" TEXT NOT NULL,
    "drive_file_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "added_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "book_progress" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "book_id" INTEGER NOT NULL,
    "position" TEXT NOT NULL,
    "percent" REAL NOT NULL,
    "finished" BOOLEAN NOT NULL DEFAULT false,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "book_progress_book_id_fkey" FOREIGN KEY ("book_id") REFERENCES "books" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "books_user_email_idx" ON "books"("user_email");

-- CreateIndex
CREATE UNIQUE INDEX "books_user_email_drive_file_id_key" ON "books"("user_email", "drive_file_id");

-- CreateIndex
CREATE UNIQUE INDEX "book_progress_book_id_key" ON "book_progress"("book_id");

