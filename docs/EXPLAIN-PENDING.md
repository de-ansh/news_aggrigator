# Explain while private models are working

The reader's proxy limits a request to about 30 seconds, while private inference can take longer. Article and passage Explain requests wait no more than 20 seconds for a shared background job and otherwise return HTTP 202 with a pending marker. The panel retries every four seconds (bounded to ten calls); closing it, choosing a different passage mode, or retrying cancels that browser poll, not the server job. A completed result is reused when the owner reopens the panel.

Job identity includes the authenticated owner, article ID and the exact versioned source fingerprint for article explanations. Passage jobs use the owner, article ID, requested mode and canonical passage from the stored source; Simplify and Explain further never share a job with different inputs. The server does not publish a late result for a changed article or write it over the newer source's cache. Outstanding jobs and uncollected results are bounded, background failures are handled, and HTTP responses are not cached by browsers or intermediaries.

The article-level explanation uses validated sentence IDs and exact source wording; passage numerical checks, pinned local model digest, owner-only routes, exact evidence jumps and source-bound passage controls remain. No production configuration or credentials are changed by this reconciliation.
