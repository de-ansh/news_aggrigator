# Explain actual-model qualification (2026-12-30)

Tested only fictional articles in disposable SQLite on a Mac using the same previously reviewed ARM64 CPU runtime image, isolated containers with no network or published ports, non-root user, read-only root/model mounts, CPU and memory caps. The Qwen2.5 1.5B writer manifest `65ec06548149b04c096a120e4a6da9d4017ea809c91734ea5631e89f96ddc57b` and Nomic embedding manifest `0a109f422b47e3a30ba2b10eca18548e944e8a23073ee3f3e947efcf3c45e59f` and every expected blob were hash-verified. No production or private reading data was used.

The original 3-sentence free-form rewrite lost technical facts or confused causality. A broader generated prose candidate kept more details but introduced unsupported causal statements. The final implementation instead uses the model to choose sentence IDs, validates the selection and renders only exact source sentences. Invalid selections fall back to a bounded deterministic source-only organization, not model prose.

| Fictional article | Expected fact checks met, final | Final response time |
| --- | ---: | ---: |
| Connection pool rollout | 7/7 | 12 s |
| Two-stage retrieval | 7/7 | 41 s (one 202 pending response) |
| Atomic index version upgrade | 7/7 | 9 s |

All 21 predetermined fact checks passed; every factual line and linked evidence excerpt in all three final answers was an exact source match. These small synthetic fixtures are not a universal quality benchmark, and the measured Mac latency is not a VPS latency guarantee. Individual selected-passage explanations remain model-generated and numerically checked, not guaranteed factual; the article-level explanation is source-led and precise even when the writer returns invalid selections.

The final regression suite also tested changed source revisions, bounded pending polling, owner boundaries, idempotent duplicate requests, separate Simplify/Detail modes, invalid ID/prose rejection, exact source rendering, and deterministic fallback.
