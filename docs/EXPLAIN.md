# Explain (private models only)

The article page's **Explain** button shows the article's main point and key terms; selecting text gives **Simpler**. Everything runs on the server:

- **Main point:** the embedding model already used by Find by meaning (`nomic-embed-text:v1.5`) ranks up to 24 sentences, sampled evenly through the article, and the 3 closest to the article's overall meaning are shown in article order.
- **Key terms:** acronyms and multi-word names that appear at least twice; tapping one opens Look up.
- **In plain words / Simpler:** a small writing model, [Qwen2.5 1.5B Instruct](https://ollama.com/library/qwen2.5:1.5b) (Apache-2.0; 986 MB weights), rewrites the main point or the selected passage (20–1500 characters, must be text from that article). Output goes through `tidy()` (drops "it's like" comparisons and repeated sentences). The panel says it was written by a small model.

Explanations are stored per article in `article_explanations` (shared by all readers; deleting the table loses nothing else). Passage answers are cached in memory only.

## Measured (Mac, same hardened container and CPU caps, 2026-12-29)

New article ~40 s (embedding ~0.85 s per sentence at 0.65 CPU dominates; the writer takes ~10 s), selected passage ~4 s, saved article instantly. Expect the server to be slower; measure there before relying on these.

## Turning it on

1. Main must include this change (compose service `reader-writer`, profile `reader-writer`).
2. Prepare the pinned model on the server: `sudo python3 -I scripts/prepare-private-reader-models.py /srv/news-reader-models --only writer` (verifies the manifest `65ec0654…c57b` and all 5 blobs before placing them).
3. In `/srv/news-reader/.env` add `reader-writer` to `COMPOSE_PROFILES` (comma-separated), `READER_WRITER_ENABLED=1`, `READER_WRITER_DIGEST=65ec06548149b04c096a120e4a6da9d4017ea809c91734ea5631e89f96ddc57b`.
4. `docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d` in `/srv/news-reader`.

The writer reuses the reviewed `READER_EMBEDDING_IMAGE_ID` image; only the bind-mounted `backend/scripts/private-writer-start.sh` (pinned hashes, verified on every start) and the model differ. It has its own internal-only network, no published port, 1 CPU and 2.5 GB memory caps. The backend checks the model's digest through `/api/tags` before sending any text. Without the writer, Explain still shows the main point and key terms (needs semantic search on); without either, the button is hidden.

To turn off: remove those `.env` lines (and `reader-writer` from the profiles) and run step 4 again.
