# Explain: AI help to understand an article

> **Changed 2026-12-29:** the user asked for the server's installed models plus a small local language model instead of Claude. What was built is in `docs/EXPLAIN.md`: main point from the embedding model, plain words from Qwen2.5 1.5B, nothing leaves the server. The Claude-specific rules below (feed-only, daily cap, API key) no longer apply.

**Why:** the user wants articles (technical blogs, postmortems) easier to understand while reading.

## What the reader gets
- An **Explain** button on the article page (only when the server has an Anthropic key and the article came from a feed).
- It opens a side panel (same look as Look up) with **The main point** (3 plain sentences) and **Key terms** (term + everyday meaning, up to 6).
- Selecting text gives an **Explain** button next to **Look up**: the selected passage in simpler words.
- Runs only when tapped. Explanations are saved per article, so a second open is free and instant.

## Rules
- Only articles whose source is a feed (`type` not `manual`): saved links, newsletters and pasted text are never sent. Notes and highlights are never sent.
- A selected passage is explained only if it is part of that article's text (so the endpoint can't be used as a general chatbot), 20–2000 characters.
- At most 100 new model calls per day across the server (cost bound); cached answers don't count.
- Model: `claude-opus-5-6` (needs 30-day retention at Anthropic), effort `low`, structured JSON output, server-side refusal fallback (`fallbacks: "default"`).
- Key lives in `/srv/news-reader/ai.env` (`ANTHROPIC_API_KEY`), optional; without it the feature is hidden.

## Approaches
1. **Claude API (picked):** fast (seconds) and good at plain explanations; costs about 2¢ per article; feed text goes to Anthropic.
2. Local small model on the server: private but 30–90 s per answer on 2 shared CPUs, basic quality.
3. Explain every article ahead of time: costs for articles never opened. Rejected.

## Left to the builder
Prompt wording, panel styling (reuse Look up's), how the daily cap is stored (in memory is fine).
