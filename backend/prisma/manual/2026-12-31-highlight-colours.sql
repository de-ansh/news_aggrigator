-- Highlight colours (yellow, green, blue, pink). Existing highlights stay yellow, as they were drawn.
ALTER TABLE "book_marks" ADD COLUMN "color" TEXT NOT NULL DEFAULT 'yellow';
ALTER TABLE "article_marks" ADD COLUMN "color" TEXT NOT NULL DEFAULT 'yellow';
