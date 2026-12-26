# Book reader (PDF + EPUB from each user's Google Drive): design

Status: approved in conversation, 2026-12-26.

## Intent
An Apple Books-style shelf inside Clean Reader. Each user reads their own PDF and EPUB books, which stay in their own Google Drive. Their place in every book syncs across all their devices. The point is to read your own collection anywhere without uploading it to yet another service.

## Goals
- Each user adds books from **their own** Google Drive with Google's file picker. Multi-select is allowed, so "select all" in a folder works.
- Each user sees **only their own** library and progress.
- PDF and EPUB both supported.
- Progress (position plus %) is saved as you read and syncs across devices. You stop on one device and the next one opens at that spot.
- Library page: covers, a "Continue reading" row, and Reading / Finished / Not started shelves.

## Non-goals (for now)
- Watching a Drive folder for new books. That needs the restricted `drive.readonly` scope and Google's paid security assessment.
- Highlights, notes, bookmarks, search inside books, offline mode, uploading books.
- Sharing books between users.

## Anti-goals
- Book files or Drive credentials stored on the server. A server compromise must not expose anyone's Drive.
- One user ever seeing another user's books or progress.
- Removing a book from the shelf touching the file in Drive.

## Constraints
- Depends on Google sign-in (oauth2-proxy) being live. The backend identifies users by `X-Forwarded-Email`, as it does for read/star state.
- Drive access uses only the non-sensitive `drive.file` scope plus Google Picker, so no Google verification beyond publishing the consent screen. Picking a folder does **not** grant access to the files inside it; users pick the files.
- The existing stack: Fastify + Prisma + SQLite backend, and a Next.js frontend made of client components.

## Approaches considered
1. **Browser-side Drive access (picked).** The browser gets a short-lived `drive.file` token from Google Identity Services, shows the Picker, and downloads the file straight from the Drive API. The server stores only metadata and progress.
   - Pros: no tokens or files on the server, and the least backend code.
   - Cons: the user may see a one-click Google prompt per session, and each open downloads from Drive. PDF opens with range requests, so it's fast; EPUB downloads whole.
2. **Server-side Drive access with stored refresh tokens.** The backend holds each user's encrypted refresh token and streams files to the browser.
   - Pros: seamless, and the server could cache.
   - Cons: the server holds long-lived Drive credentials for every user (against the anti-goal), plus token storage, rotation and revocation work.
3. **Reuse the oauth2-proxy login token with a Drive scope.** Cons: it ties Drive consent to sign-in for every user, refresh depends on oauth2-proxy internals, and it still sends tokens through the server.

## Design (as approved)
- **Data**, per user, keyed by `userEmail`:
  - `Book`: Drive file ID, title, mime type (pdf/epub), added date. Unique per (user, Drive file ID).
  - `BookProgress`: book, position (PDF page number, or EPUB CFI), percent, finished flag, updated date.
- **API**, all scoped to the signed-in email:
  - List the library with progress.
  - Add picked books, ignoring duplicates.
  - Remove a book from the shelf (not from Drive).
  - Get and save progress. Saving keeps the newest write, so two devices can't roll progress backwards with stale data.
- **Library page:** "Continue reading" (most recently read, unfinished) and the shelves. "Add books" opens the Picker filtered to PDF and EPUB.
- **Reader page:**
  - PDF: rendered with PDF.js, using range requests against Drive.
  - EPUB: reflowable, with font size and light/dark controls.
  - Progress saves as pages turn, debounced, and on leaving the page.
  - It reopens at the saved position.
- **Google setup (user):** enable the Drive API and Picker API; create a browser API key restricted to the site; add `https://news.signalworklabs.dev` as an authorized JavaScript origin on the OAuth client; add the `drive.file` scope to the consent screen.

## Left to the builder (calls made by Claude, correctable)
- **Libraries:** `pdfjs-dist` for PDF and `epubjs` for EPUB. Both are mature and render client-side.
- **Covers (revised while planning):** v1 uses title cards with a type badge and a progress bar. A real cover would mean downloading every book from Drive just to show the shelf. It can come later, cached in the browser.
- **"Finished":** at 98% or more, or marked by hand with a "Mark as finished" button on the book page.
- **Drive account:** the Drive prompt is hinted with the signed-in email (`login_hint`), so the usual case uses the same Google account.
- **Clocks (added after review):** the server clamps each save's time to its own clock, so a device whose clock runs ahead can't lock out the others. A device whose clock runs behind can still lose its saves until real time passes the newer one. Accepted for now.
- **Missing file:** if a book's Drive file is gone or access was revoked, the reader shows a clear message with a "Remove from shelf" button.
