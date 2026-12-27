-- Bookmarks, highlights and notes for each book. Applied once by scripts/start.sh; dated the 28th so it sorts after 2026-12-27-books.sql.
-- CreateTable
CREATE TABLE "book_marks" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "book_id" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "position" TEXT NOT NULL,
    "excerpt" TEXT NOT NULL DEFAULT '',
    "note" TEXT NOT NULL DEFAULT '',
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "book_marks_book_id_fkey" FOREIGN KEY ("book_id") REFERENCES "books" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "book_marks_book_id_idx" ON "book_marks"("book_id");

