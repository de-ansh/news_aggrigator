-- Collections: a reader's own named groups of books. See backend/src/books/collections.ts.
CREATE TABLE IF NOT EXISTS "collections" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "user_email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "name_key" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS "collection_books" (
    "collection_id" INTEGER NOT NULL,
    "book_id" INTEGER NOT NULL,

    PRIMARY KEY ("collection_id", "book_id"),
    CONSTRAINT "collection_books_collection_id_fkey" FOREIGN KEY ("collection_id") REFERENCES "collections" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "collection_books_book_id_fkey" FOREIGN KEY ("book_id") REFERENCES "books" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "collections_user_email_name_key_key" ON "collections"("user_email", "name_key");
CREATE INDEX IF NOT EXISTS "collection_books_book_id_idx" ON "collection_books"("book_id");
