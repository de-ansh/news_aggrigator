# Find in article

The sticky reader toolbar includes a search icon (also Ctrl/Command+F). Search is local and literal: case-insensitive words, flexible whitespace, punctuation and code are supported. The DOM index maps text nodes without modifying article markup or saved highlight positions. Matches can cross inline formatting and line breaks; hidden text is omitted. Results are bounded to 300, with a clear count when more exist. Very large article scans are bounded as well.

Enter/Shift+Enter or arrow buttons cycle through matches. The reader temporarily paints all matches and an active underline, independently of saved highlights and Explain evidence. Browsers without CSS Highlights retain exact-range navigation and a text preview.

Search is a visit, not reading movement. The displayed progress, legacy cursor, synced cursor and automatic read marker are frozen while search is open. Back to reading spot (or Escape/close) restores a live visual text anchor after toolbar layout changes; Read here keeps the current place without recording the jump. Later genuine reading movement saves normally. A delayed remote restoration is deferred while searching. The query and highlight ranges are discarded on close, article navigation or sign-out; no query leaves the browser, enters storage or changes the URL.

Verification: `tools/verify-article-find-ui.mjs` runs the real local reader on fictional articles, blocks all external requests, tests four screen configurations, literal and cross-format matches, 300-result cap, keyboard/Focus, saved highlights, restoration and zero search-driven progress/read writes. Run the frontend at 127.0.0.1:43246 with NEXT_PUBLIC_API_URL='' and use READER_FIND_PLAYWRIGHT / READER_FIND_CHROMIUM for an isolated Playwright install.
