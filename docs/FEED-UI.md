# Reading desk layout

The feed defaults to a text-first list with small optional publisher thumbnails, a readable source/date/read-time line, and explicit save/listen-later actions. Switch to **Cards** for larger images and excerpts. Only the layout preference is stored in the browser (`reader.feed.layout`); article filters and private account state keep their existing API behavior.

- On laptop and desktop, the grouped navigation owns All/Unread/Saved and discovery destinations; section filtering remains in the feed toolbar. The large-screen reading shelf shows real book progress and saved articles without a third copy of the section list.
- On phones and tablets, the compact header and shortcuts keep daily edition, reading, library and listening easy to reach. The drawer is keyboard-accessible and inert while closed. The shelf is not fetched at narrow widths.
- Search (`/`), article keyboard navigation (`j`/`k`), add/import, save, listening queue, pagination, section-scoped mark-as-read, dark and sepia themes keep their existing behavior. No backend, permissions or model changes are required.

## Fictional browser regression

Start the frontend locally with `NEXT_PUBLIC_API_URL='' pnpm --filter frontend exec next dev -H 127.0.0.1 -p 43220`. With Python Playwright and Chromium installed, run `python tools/verify-feed-ui.py` (optional `READER_UI_SMOKE_CHROMIUM` points at a local browser executable; `READER_UI_SMOKE_SCREENSHOTS` selects a directory for fictional previews). The test accepts only a loopback origin, mocks every API response, and blocks external requests. It checks phone/tablet/laptop layouts, list/card persistence, navigation, search, filters, save/queue, pagination, section-scoped marking and import bounds in light and dark modes. The data is synthetic and no real app state is modified.
