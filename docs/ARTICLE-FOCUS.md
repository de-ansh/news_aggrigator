# Article Focus mode

Choose **Focus mode** in the article's header or its sticky More menu. The reader keeps the text, title, source information, reading progress and reading settings; secondary controls disappear until you exit. An already-playing read-aloud still has its stop control. Article contents, episode links, feed-only warnings and selected-text actions are unchanged. Exit is always visible; Escape leaves Focus mode before navigating away. The mode starts off for each article.

The Aa menu includes font size, font, line spacing, alignment, measure and the existing themes. Changes to typography preserve the visible text range as the article reflows, rather than jumping to an unrelated fraction. A fallback visible block is used where a browser cannot provide a text caret. Opening or leaving Focus mode does not itself advance reading progress or mark an article read.

Focus changes only frontend presentation and scroll behavior; no new external services, model calls, permissions or backend storage. Test suite uses fictional articles on loopback, desktop/tablet/mobile widths and light/dark themes.
