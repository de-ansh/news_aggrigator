# Reading experience: PDF turns, Library, articles

Approved by the user 2026-12-27 ("yes, build all three" + item 4). Three PRs, in this order.

## Why
iPad PDF page turning feels bad; desktop can't show one page; the Library is hard to scan with 75 books; blog articles
have no reading controls, progress or "next".

## 1. PDF reading (PR A)
- Swipe: the page follows the finger horizontally and turns on release past 20% of the width or a fast flick; a mostly
  vertical gesture is not a swipe. Taps: left/right third turn, middle third shows/hides the toolbar.
- A turn shows at once: the page number/slider update immediately; drawing keeps 2 views ahead and 1 behind.
- Pinch or double-tap zooms the page only (the site never zooms); the existing zoom levels stay.
- "1 page / 2 pages" toggle, remembered per device (`reader.pdf.spread`). Default: 2 pages only when the stage is wide
  and landscape (width ≥ 1100px and width > height); otherwise 1.

## 2. Library (PR B)
- "Continue reading": larger cards with cover, title, "Page n of N · p%" (PDF) or "p%" (EPUB), and a Resume button.
- Every card shows the title (2 lines) under the cover.
- Sort: Recently read (default) / Recently added / Title. Filter: All / PDF / EPUB. Remembered per device.
- "Downloaded" mark on books with an offline copy (`reader-books-v1` cache).
- Remove moves into a ⋯ menu with "Mark as finished" / "Mark as unread" and "Remove from shelf".

## 3. Articles + reading settings (PR C)
- One "Aa" panel in blog articles and EPUBs: text size, font (serif/sans), line spacing, width (narrow/normal/wide),
  theme (Auto/Light/Sepia/Dark). Per device (`reader.settings`), shared by both readers.
- Articles: thin progress bar at top, "n min left", reopening returns to the saved scroll position (per device),
  marked read when the reader reaches the end (not on open), "Next article" card at the end + n/p keys, using the
  list's order.
- EPUB: "n min left in chapter" in the footer (from locations, ~250 words/min estimate).

## Non-goals
Article highlights, read-aloud, syncing settings across devices.

## Builder's calls
Thresholds (20%, flick speed, 1100px), the minutes estimate, and where controls sit are my calls; the user can tune.
