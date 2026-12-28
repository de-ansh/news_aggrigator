# Clean Reader

A distraction-free article reading platform. No ads, no trackers, no recommendations.

**Stack:** Next.js (frontend) + Fastify (backend) + SQLite

## Features

- **RSS feed ingestion** - Add any RSS/Atom feed
- **Clean content extraction** - Mozilla Readability removes all cruft
- **Chronological ordering** - Time-based, no algorithms
- **Minimal UI** - Single column, max 680px, system fonts
- **Keyboard navigation** - j/k to navigate, Enter to open, s to star
- **Search** - Full-text search across articles
- **Dark mode** - Automatic based on system preference

## Quick Start

```bash
# Use Node 22 and the root workspace lockfile (including security overrides).
corepack enable
pnpm install --frozen-lockfile

# Start both frontend and backend
pnpm run dev

# Frontend: http://localhost:4001
# Backend:  http://localhost:4000
```

## Usage

### 1. Add RSS Sources

Go to **Sources** page and add RSS feed URLs:

Example feeds:
- `https://hnrss.org/frontpage` (Hacker News)
- `https://feeds.arstechnica.com/arstechnica/index` (Ars Technica)
- `https://www.theverge.com/rss/index.xml` (The Verge)

### 2. Fetch and Extract Articles

```bash
# Fetch new articles from all feeds
pnpm run fetch

# Extract content from pending articles
pnpm run extract
```

### 3. Read

Open http://localhost:4001 and enjoy distraction-free reading.

## Keyboard Shortcuts

| Key | Action |
|-----|--------|
| `j` / `↓` | Next article |
| `k` / `↑` | Previous article |
| `Enter` | Open article |
| `Esc` | Back to list |
| `s` | Toggle star |

## Architecture

```
├── backend/
│   ├── src/
│   │   ├── server.js           # Fastify API server
│   │   ├── db/schema.js        # SQLite database + queries
│   │   └── jobs/
│   │       ├── fetch-feeds.js      # RSS ingestion
│   │       └── extract-content.js  # Article extraction
│   └── data/reader.db          # SQLite database
│
├── frontend/
│   ├── app/
│   │   ├── page.tsx            # Article list
│   │   ├── article/[id]/       # Article reader
│   │   └── sources/            # Source management
│   └── lib/api.ts              # API client
```

## API (Backend :4000)

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/api/articles` | GET | List articles (`?q=` for search) |
| `/api/articles/:id` | GET | Get article with content |
| `/api/articles/:id/read` | POST | Mark as read |
| `/api/articles/:id/star` | POST | Toggle star |
| `/api/articles/starred` | GET | List starred articles |
| `/api/sources` | GET/POST/DELETE | Manage sources |

## Scripts

```bash
pnpm run dev           # Run both frontend + backend
pnpm run dev:backend   # Backend only
pnpm run dev:frontend  # Frontend only
pnpm run fetch         # Fetch RSS feeds
pnpm run extract       # Extract article content
pnpm run build         # Build frontend for production
```

## License

MIT
