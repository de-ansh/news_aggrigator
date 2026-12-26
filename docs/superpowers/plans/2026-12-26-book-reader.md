# Book Reader Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a per-user book library to Clean Reader. Each user picks PDFs and EPUBs from their own Google Drive, reads them in the browser, and their reading position syncs across their devices.

**Architecture:**
- **Browser:** gets a short-lived `drive.file` token from Google Identity Services (GIS), picks files with Google Picker, and downloads each book straight from the Drive API.
- **Backend:** stores only book metadata and progress, keyed by the signed-in email (`request.userEmail`, set from `X-Forwarded-Email` in `backend/src/server.ts`), with newest-write-wins.
- **Book routes:** live in a Fastify plugin that takes its Prisma client as an option, so tests run against a throwaway SQLite file.

**Tech Stack:** Fastify 5, Prisma 6 (SQLite), Next.js 15 client components, `pdfjs-dist`, `epubjs`, Google Identity Services, Google Picker, node:test via tsx.

**Spec:** `docs/superpowers/specs/2026-12-26-book-reader-design.md`

## Global Constraints

- Drive scope is exactly `https://www.googleapis.com/auth/drive.file`. Never request `drive.readonly` or `drive`.
- No book bytes and no Google tokens are sent to or stored on the backend.
- Every book row and progress row is scoped by `userEmail`. Another user's book id behaves exactly like a missing one (404).
- Allowed mime types: `application/pdf` and `application/epub+zip`.
- Progress `percent` is a number in `[0, 1]`. A book counts as finished when `percent >= 0.98`, or when the client sends `finished: true`.
- Progress keeps the newest client write: a write whose `clientUpdatedAt` is not newer than the stored one is ignored.
- Removing a book only deletes the row (and its progress), never the Drive file.
- Google config comes from build-time env: `NEXT_PUBLIC_GOOGLE_CLIENT_ID`, `NEXT_PUBLIC_GOOGLE_API_KEY`, `NEXT_PUBLIC_GOOGLE_APP_ID` (the Cloud project number, which Picker needs to grant `drive.file` access).
- Backend tests: `cd backend && npx tsx --test src/**/*.test.ts`. The pre-existing `tsc` errors in `src/jobs/extract-content.ts` are not ours. New code must add no `tsc` errors.

## Review Focus

1. **Two devices save progress out of order:** the older write is ignored, so the position never moves backwards. Tested in Task 1.
2. **User B uses user A's book id** (GET progress, PUT progress, DELETE): 404, and A's data is unchanged. Tested in Task 2.
3. **The Drive file was deleted or access revoked:** the reader shows "This book is no longer available in your Google Drive" with a "Remove from shelf" button, not a blank page. Tested in Task 6.
4. **The Drive token expires** (after about 1 h) while the tab stays open: the next open or download silently gets a new token. Tested in Task 3.
5. **Bad input:** a wrong mime type, an empty or oversized title, a malformed Drive id, or percent outside `[0, 1]` gets a 400, and nothing is written. Tested in Task 2.

---

### Task 1: Schema, migration and progress rules

**Files:**
- Modify: `backend/prisma/schema.prisma`
- Create: `backend/prisma/manual/2026-12-27-books.sql`
- Create: `backend/src/books/progress.ts`
- Create: `backend/src/test/temp-db.ts`
- Test: `backend/src/books/progress.test.ts`

**Interfaces:**
- Produces, in Prisma:
  - Model `Book` with `id Int @id @default(autoincrement())`, `userEmail String @map("user_email")`, `driveFileId String @map("drive_file_id")`, `title String`, `mimeType String @map("mime_type")`, `addedAt DateTime @default(now()) @map("added_at")` and `progress BookProgress?`. It has `@@unique([userEmail, driveFileId])`, `@@index([userEmail])` and `@@map("books")`.
  - Model `BookProgress` with `id Int @id @default(autoincrement())`, `bookId Int @unique @map("book_id")` (relation to `Book`, `onDelete: Cascade`), `position String`, `percent Float`, `finished Boolean @default(false)`, `updatedAt DateTime @map("updated_at")` (the client's time, not `@updatedAt`) and `@@map("book_progress")`.
- Produces: `backend/src/books/progress.ts`
  - `export const FINISHED_AT = 0.98`
  - `export function isNewer(stored: Date | null, incoming: Date): boolean` returns true when there is no stored time or `incoming > stored`.
  - `export function isFinished(percent: number, finished?: boolean): boolean`
- Produces: `backend/src/test/temp-db.ts`
  - `export function createTempDb(): { db: PrismaClient; cleanup: () => Promise<void> }` creates a SQLite file in `os.tmpdir()` from the current schema and returns a client bound to it with `new PrismaClient({ datasourceUrl })`.

- [ ] **Step 1: Write the failing tests** in `progress.test.ts`:
  - `isNewer(null, new Date())` is `true`.
  - `isNewer(t('2026-12-27T10:00:00Z'), t('2026-12-27T10:00:01Z'))` is `true`.
  - An equal time is `false`, and an older time is `false`.
  - `isFinished(0.98)` is `true`, `isFinished(0.979)` is `false`, and `isFinished(0.1, true)` is `true`.
- [ ] **Step 2: Run** `cd backend && npx tsx --test src/books/progress.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `progress.ts`, and add both models to `schema.prisma`.
- [ ] **Step 4: Generate the migration:** `npx prisma migrate diff --from-url "file:$(pwd)/data/reader.db" --to-schema-datamodel prisma/schema.prisma --script > prisma/manual/2026-12-27-books.sql`. Give it a header comment: `-- Run once: npx prisma db execute --file prisma/manual/2026-12-27-books.sql --schema prisma/schema.prisma`. Then apply it locally with that command and confirm a second `migrate diff` prints `-- This is an empty migration.`
- [ ] **Step 5: Implement** `createTempDb()`:
  - Build the SQL with `npx prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script`.
  - Apply it to the temp file with `npx prisma db execute --url file:<tmp> --stdin`, run via `execFileSync` with `cwd` set to the backend dir.
  - `cleanup` disconnects and deletes the file.
- [ ] **Step 6: Run** `npx tsx --test src/books/progress.test.ts`. Expected: PASS.
- [ ] **Step 7: Commit:** `git add backend/prisma backend/src/books backend/src/test && git commit -m "Add book and progress tables"`

### Task 2: Book API (Fastify plugin)

**Files:**
- Create: `backend/src/books/routes.ts`
- Modify: `backend/src/server.ts` (register the plugin)
- Test: `backend/src/books/routes.test.ts`

**Interfaces:**
- Consumes: `isNewer` and `isFinished` from Task 1, `createTempDb` from Task 1, and `request.userEmail` (decorated in `server.ts`).
- Produces: `export async function bookRoutes(fastify: FastifyInstance, opts: { db: PrismaClient }): Promise<void>`. It is registered in `server.ts` as `fastify.register(bookRoutes, { db: prisma })`, after the auth hook. Routes:
  - `GET /api/books` returns `BookDto[]`, sorted by progress `updatedAt` desc and then `addedAt` desc. `BookDto = { id: number; driveFileId: string; title: string; mimeType: string; addedAt: string; progress: { position: string; percent: number; finished: boolean; updatedAt: string } | null }`
  - `POST /api/books` takes the body `{ books: { driveFileId: string; title: string; mimeType: string }[] }` (1–200 items) and returns `{ added: number }`. Books the user already has are skipped: catch `P2002`, since SQLite has no `skipDuplicates`.
  - `DELETE /api/books/:id` returns `{ success: true }`, or 404 when the book doesn't exist or belongs to someone else.
  - `PUT /api/books/:id/progress` takes the body `{ position: string; percent: number; clientUpdatedAt: string; finished?: boolean }` and returns `{ accepted: boolean }`. It returns 404 when the book isn't owned, and `accepted: false` when `isNewer` is false.
- Validation, via a Fastify JSON schema on each route:
  - `driveFileId` matches `^[A-Za-z0-9_-]{10,200}$`.
  - `title` is 1–500 characters.
  - `mimeType` is one of the allowed mime types.
  - `position` is 1–2000 characters.
  - `percent` is 0–1.
  - `clientUpdatedAt` is a date-time.

- [ ] **Step 1: Write the failing tests** in `routes.test.ts`. Build a Fastify app with `decorateRequest('userEmail', '')`, an `onRequest` hook that copies the `x-user` header into `request.userEmail`, and `bookRoutes` registered with the temp db. Use `app.inject`. Tests:
  - `adds books and skips duplicates`: POST two books, then POST the first again → `{ added: 1 }`. GET → 2 books with `progress: null`.
  - `only lists the caller's books`: A adds a book; GET as B → `[]`.
  - `saves progress and keeps the newest write`: PUT `{ position: '12', percent: 0.3, clientUpdatedAt: T2 }` → accepted. PUT with `T1 < T2` → `{ accepted: false }`. GET shows position `'12'`.
  - `marks finished at 98%`: PUT percent `0.985` → GET shows `finished: true`.
  - `other users get 404`: as B, DELETE A's book → 404; PUT progress on it → 404. As A, GET still shows the book.
  - `rejects bad input`: POST with mimeType `text/plain` → 400; title `''` → 400; driveFileId `'../x'` → 400; PUT percent `1.5` → 400. The table stays empty after the rejected POSTs.
  - `delete removes progress too`: after a DELETE, the `book_progress` row count is 0.
- [ ] **Step 2: Run** `npx tsx --test src/books/routes.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `routes.ts`, and register it in `server.ts`.
- [ ] **Step 4: Run** `npx tsx --test src/**/*.test.ts`. Expected: all PASS. Then `npx tsc --noEmit -p .`: no errors outside `extract-content.ts`.
- [ ] **Step 5: Commit:** `git add backend/src && git commit -m "Add per-user book library API"`

### Task 3: Google Drive access in the browser

**Files:**
- Create: `frontend/lib/google.ts`
- Create: `frontend/lib/token-cache.ts`
- Test: `frontend/lib/token-cache.test.ts`

**Interfaces:**
- Produces: `frontend/lib/token-cache.ts`. It is pure, with no imports, so node can run it.
  - `export function tokenStillValid(expiresAt: number, now: number): boolean` is true when there are more than 60 s left.
- Produces: `frontend/lib/google.ts` (client-only)
  - `export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file'`
  - `export function googleConfigured(): boolean` is true only when all three `NEXT_PUBLIC_GOOGLE_*` values are set.
  - `export async function getDriveToken(loginHint: string, interactive: boolean): Promise<string>`:
    - It loads `https://accounts.google.com/gsi/client` once and uses `google.accounts.oauth2.initTokenClient({ client_id, scope: DRIVE_SCOPE, login_hint })`.
    - It caches the token in memory with `expiresAt = Date.now() + expires_in*1000` and reuses it while `tokenStillValid`.
    - It calls `requestAccessToken({ prompt: interactive ? 'consent' : '' })`.
  - `export type PickedBook = { driveFileId: string; title: string; mimeType: string }`
  - `export async function pickBooks(token: string): Promise<PickedBook[]>`:
    - It loads `https://apis.google.com/js/api.js` and then `gapi.load('picker')`.
    - It builds a `DocsView` with `setMimeTypes('application/pdf,application/epub+zip')` and `setIncludeFolders(true)`.
    - It enables `MULTISELECT_ENABLED` and calls `setOAuthToken(token)`, `setDeveloperKey(API_KEY)` and `setAppId(APP_ID)`.
    - It resolves `[]` on cancel.
  - `export async function downloadBook(fileId: string, token: string): Promise<Response>` fetches `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media` with `Authorization: Bearer`. On a 401 it throws `DriveAuthError`, and on a 403 or 404 it throws `DriveMissingError`. Both are exported classes.
  - `export function driveFileUrl(fileId: string): string` returns that URL, for PDF.js range loading.
- Declare minimal ambient types for `google.accounts.oauth2` and `google.picker` in `google.ts`. Don't add a types package.

- [ ] **Step 1: Write the failing test** `token-cache.test.ts` with node:test:
  - `tokenStillValid(now + 61_000, now)` is `true`.
  - `tokenStillValid(now + 60_000, now)` is `false`.
  - `tokenStillValid(now - 1, now)` is `false`.
- [ ] **Step 2: Run** `node --experimental-strip-types --test frontend/lib/token-cache.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `token-cache.ts` and `google.ts`.
- [ ] **Step 4: Run** the test again. Expected: PASS. Then `cd frontend && npx tsc --noEmit -p .`: no errors.
- [ ] **Step 5: Commit:** `git add frontend/lib && git commit -m "Add Google Drive picker and token helpers"`

### Task 4: Library page

**Files:**
- Create: `frontend/lib/shelves.ts`
- Test: `frontend/lib/shelves.test.ts`
- Create: `frontend/app/library/page.tsx`
- Create: `frontend/app/library/page.module.css`
- Modify: `frontend/lib/api.ts`
- Modify: `frontend/components/Sidebar.tsx` (add a "Library" link under Pages, for everyone)

**Interfaces:**
- Consumes: `BookDto` shape from Task 2, and `getDriveToken`, `pickBooks` and `googleConfigured` from Task 3.
- Produces: in `frontend/lib/api.ts`:
  - `export interface Book` (same fields as `BookDto`)
  - `fetchBooks(): Promise<Book[]>`
  - `addBooks(books: PickedBook[]): Promise<{ added: number }>`
  - `removeBook(id: number): Promise<void>`
  - `saveProgress(id: number, p: { position: string; percent: number; finished?: boolean }, keepalive?: boolean): Promise<void>`. This sets `clientUpdatedAt: new Date().toISOString()` and passes `keepalive` to fetch.
- Produces: `frontend/lib/shelves.ts`, pure, with an inline structural type and no imports:
  - `export function shelves<T extends { progress: { finished: boolean; updatedAt: string } | null }>(books: T[]): { continueReading: T[]; reading: T[]; finished: T[]; notStarted: T[] }`
  - `continueReading` holds up to 3 unfinished books with progress, most recent first.
  - `reading` holds all unfinished books with progress.
  - `notStarted` holds books with no progress.
- Page: a grid of title cards (title, a PDF or EPUB badge, and a progress bar). Real covers are out of scope for v1; see the spec.
  - "Add books" button: calls `getDriveToken(me.email, true)`, then `pickBooks`, then `addBooks`, then refreshes.
  - Each card links to `/book/[id]` and has a remove (✕) action with `confirm()`.
  - If `!googleConfigured()`, show "Book library isn't set up yet" instead of the button.

- [ ] **Step 1: Write the failing test** `shelves.test.ts`, with 5 books: 2 reading (different `updatedAt`), 1 finished, 2 not started.
  - `continueReading` is the 2 reading books, newest first.
  - `finished` length is 1, and `notStarted` length is 2.
  - With 4 reading books, `continueReading` length is 3.
- [ ] **Step 2: Run** `node --experimental-strip-types --test frontend/lib/shelves.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `shelves.ts`, the api functions, the page and the sidebar link.
- [ ] **Step 4: Run** the shelves test (PASS), `cd frontend && npx tsc --noEmit -p .` (no errors) and `npx next build` (compiles).
- [ ] **Step 5: Commit:** `git add frontend && git commit -m "Add book library page"`

### Task 5: PDF reader

**Files:**
- Modify: `frontend/package.json` (add `pdfjs-dist`, pinned to the current major)
- Create: `frontend/components/PdfReader.tsx`
- Create: `frontend/components/Reader.module.css` (shared with Task 6)

**Interfaces:**
- Consumes: `driveFileUrl` and `getDriveToken` from Task 3.
- Produces: `export default function PdfReader(props: { fileId: string; token: string; startPosition: string | null; onLocation: (position: string, percent: number) => void; onMissing: () => void })`
  - Load with `getDocument({ url: driveFileUrl(fileId), httpHeaders: { Authorization: 'Bearer ' + token }, disableAutoFetch: true, rangeChunkSize: 1 << 20 })`. This lets PDF.js fetch only the ranges it needs.
  - Set the worker via `GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString()`.
  - Render one page to a canvas, fit to width, or two pages side by side when the viewport is at least 1100 px wide.
  - Page turns: ←/→ keys, click on the left or right third, and swipe.
  - On a turn, call `onLocation(String(page), page / numPages)`.
  - It opens at `Number(startPosition)`, or page 1.
  - A 403 or 404 load error calls `onMissing()`.

- [ ] **Step 1: Add the dependency:** `npx -y pnpm@9.15.0 --filter frontend add pdfjs-dist`
- [ ] **Step 2: Implement** `PdfReader.tsx` and `Reader.module.css`.
- [ ] **Step 3: Verify:** `cd frontend && npx tsc --noEmit -p . && npx next build`. Expected: compiles, and the worker file appears under `.next/static`.
- [ ] **Step 4: Commit:** `git add frontend pnpm-lock.yaml && git commit -m "Add PDF reader"`

### Task 6: EPUB reader and the book page

**Files:**
- Modify: `frontend/package.json` (add `epubjs`)
- Create: `frontend/components/EpubReader.tsx`
- Create: `frontend/app/book/[id]/page.tsx`
- Create: `frontend/lib/debounce.ts`
- Test: `frontend/lib/debounce.test.ts`

**Interfaces:**
- Consumes: Task 3 (`getDriveToken`, `downloadBook`, `DriveAuthError`, `DriveMissingError`), Task 4 (`fetchBooks`, `saveProgress`, `removeBook`) and Task 5 (`PdfReader`).
- Produces: `export default function EpubReader(props: { data: ArrayBuffer; startPosition: string | null; onLocation: (position: string, percent: number) => void })`
  - Use `ePub(data)` and `book.renderTo(el, { width: '100%', height: '100%', flow: 'paginated' })`.
  - Call `book.locations.generate(1600)` before reporting percent.
  - On `relocated`, call `onLocation(location.start.cfi, book.locations.percentageFromCfi(cfi))`.
  - Controls: font size A−/A+ (80–200 %, via `rendition.themes.fontSize`) and light/dark (`rendition.themes.register` and `select`). The choice is remembered in `localStorage`.
  - Page turns: ←/→ keys and swipe.
- Produces: `frontend/lib/debounce.ts`: `export function debounce<A extends unknown[]>(fn: (...a: A) => void, ms: number): { call: (...a: A) => void; flush: () => void }`
- Book page `/book/[id]`:
  1. Find the book in `fetchBooks()`; if it isn't there, show "Book not found".
  2. Get a token with `getDriveToken(me.email, false)`. If that fails, show a "Connect Google Drive" button that retries with `interactive: true`.
  3. Render `PdfReader` with that token, or for EPUB `downloadBook` → `arrayBuffer()` → `EpubReader`. On `DriveAuthError`, get a fresh token once (Review Focus 4).
  4. `onLocation` goes through `debounce(saveProgress, 2000)`. On `pagehide` and on unmount, call `flush()` with `keepalive: true`.
  5. On `DriveMissingError` or `onMissing`, show "This book is no longer available in your Google Drive" plus "Remove from shelf", which calls `removeBook` and then goes to `/library`.
  6. "← Library" back link and the book title in the header.
  7. A "Mark as finished" button that calls `saveProgress(id, { position: current, percent: current %, finished: true })`.

- [ ] **Step 1: Write the failing test** `debounce.test.ts`, using node:test mock timers:
  - Three calls within 2000 ms run `fn` once with the last arguments.
  - `flush()` runs a pending call immediately.
  - `flush()` with nothing pending doesn't call `fn`.
- [ ] **Step 2: Run** `node --experimental-strip-types --test frontend/lib/debounce.test.ts`. Expected: FAIL.
- [ ] **Step 3: Add the dependency** with `npx -y pnpm@9.15.0 --filter frontend add epubjs`, then implement `debounce.ts`, `EpubReader.tsx` and the book page.
- [ ] **Step 4: Run** the debounce test (PASS), then `cd frontend && npx tsc --noEmit -p . && npx next build` (compiles).
- [ ] **Step 5: Manual check, local.** Run `pnpm dev` with the three `NEXT_PUBLIC_GOOGLE_*` values set and `http://localhost:4001` added as a JavaScript origin on the OAuth client. Then:
  - Add one PDF and one EPUB.
  - Read a few pages of each, reload, and confirm the reader reopens at the same spot.
  - Open the same book in a second browser profile signed in as the same user; it opens at the same spot.
  - Trash the PDF in Drive and reopen it; the "no longer available" message shows.
- [ ] **Step 6: Commit:** `git add frontend pnpm-lock.yaml && git commit -m "Add EPUB reader and book page with synced progress"`

### Task 7: Deploy config

**Files:**
- Modify: `frontend/Dockerfile` (accept `ARG NEXT_PUBLIC_GOOGLE_CLIENT_ID`, `NEXT_PUBLIC_GOOGLE_API_KEY` and `NEXT_PUBLIC_GOOGLE_APP_ID`, and expose them as `ENV` before `next build`)
- Modify: `docker-compose.yml` (pass the three values as `build.args` from `${...:-}`)
- Modify: `docker-compose.prod.yml` (header comment: the three values go in the server's `.env`)

**Interfaces:**
- Consumes: the env names from Global Constraints.

- [ ] **Step 1: Implement** the Dockerfile args and the compose build args.
- [ ] **Step 2: Verify:** `docker compose build frontend` with the three values set to dummy strings, then `docker run --rm --entrypoint sh <image> -c "grep -rl dummy-client-id /app/frontend/.next | head -1"`. Expected: one file is found, which shows the value was built in.
- [ ] **Step 3: Verify no regression:** start the stack on a DB copy, as in the earlier deploy check. `/api/books` with `X-Forwarded-Email` returns `[]`, and without the header returns 401.
- [ ] **Step 4: Commit:** `git add frontend/Dockerfile docker-compose.yml docker-compose.prod.yml && git commit -m "Pass Google Picker config into the frontend build"`

Deploying needs the user to finish the Google setup in the spec ("Google setup (user)"), on top of the pending sign-in deploy. On the server, run `backend/prisma/manual/2026-12-27-books.sql` after `2026-12-26-per-user-state.sql`.
