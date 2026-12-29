-- Add URL metadata only; no article text, saved state, or highlight changes.
ALTER TABLE articles ADD COLUMN feed_media_links TEXT;
ALTER TABLE article_content ADD COLUMN media_links TEXT;
