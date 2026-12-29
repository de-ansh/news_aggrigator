# Explain (private models only)

The article page's **Explain** button shows the article's main point and key terms; selecting text gives **Simpler**. Everything runs on the server:

- **Main point:** the embedding model already used by Find by meaning (`nomic-embed-text:v1.5`) ranks up to 24 sentences, sampled evenly through the article, and the 3 closest to the article's overall meaning are shown in article order.
- **Key terms:** acronyms and multi-word names that appear at least twice; tapping one opens Look up.
- **In plain words / Simpler:** a small writing model, [Qwen2.5 1.5B Instruct](https://ollama.com/library/qwen2.5:1.5b) (Apache-2.0; 986 MB weights), explains the full text when it fits a 3,000-byte evidence budget, otherwise representative chronological excerpts including the opening, conclusion, central claims and concrete details. It asks for 4–6 informative bullets covering the actual mechanism, evidence and limitations, and preserves technical terminology. Selected passages (20–1500 characters) use matching stored text, including digits. Unsupported literal numerical claims are rejected; this check cannot verify every generated fact. Bullet breaks are preserved. The panel says it was written by a small model.

Explanations are stored per article in `article_explanations`. A versioned SHA-256 fingerprint of the title and extracted text invalidates outdated summaries lazily on next open, including older cached explanations. No articles or previous rows are deleted by the migration. Passage answers are cached in memory only.

## Measured (Mac, same hardened container and CPU caps, 2026-12-29)

Previous 3-sentence implementation: new article ~40 s (embedding ~0.85 s per sentence at 0.65 CPU dominates; the writer takes ~10 s), selected passage ~4 s, saved article instantly. The new broader input/output budget has not been timed on the VPS; expect slower fresh answers, and measure on the server before relying on them.

## Turning it on

1. Main must include this change (compose service `reader-writer`, profile `reader-writer`).
2. Prepare the pinned model on the server: `sudo python3 -I scripts/prepare-private-reader-models.py /srv/news-reader-models --only writer` (verifies the manifest `65ec0654…c57b` and all 5 blobs before placing them).
3. In `/srv/news-reader/.env` add `reader-writer` to `COMPOSE_PROFILES` (comma-separated), `READER_WRITER_ENABLED=1`, `READER_WRITER_DIGEST=65ec06548149b04c096a120e4a6da9d4017ea809c91734ea5631e89f96ddc57b`.
4. `docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d` in `/srv/news-reader`.

The writer reuses the reviewed `READER_EMBEDDING_IMAGE_ID` image; only the bind-mounted `backend/scripts/private-writer-start.sh` (pinned hashes, verified on every start) and the model differ. It has its own internal-only network, no published port, 1 CPU and 2.5 GB memory caps. The backend checks the model's digest through `/api/tags` before sending any text. Without the writer, Explain still shows the main point and key terms (needs semantic search on); without either, the button is hidden.

To turn off: remove those `.env` lines (and `reader-writer` from the profiles) and run step 4 again.
