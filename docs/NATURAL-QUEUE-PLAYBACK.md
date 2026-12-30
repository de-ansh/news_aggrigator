# Natural listening queue

The synced listening list can now start at any article. The queue defaults to the existing private neural voice when the authenticated voice endpoint reports availability. If it is unavailable, the reader must explicitly select basic narration; a failed neural request is never silently re-synthesized with another voice.

Playback uses a fixed in-memory queue snapshot, not the live reordered list. The player displays the current article, position in the snapshot, upcoming article, previous/next/restart controls, playback speed and native audio controls. Advancing between articles is automatic when continuous playback is enabled. The server prepares short bounded neural sections, with at most one next section in memory. Sections never combine the end of one article with the start of another. Missing articles are announced and skipped; authentication denial closes the session. Stop, sign-out, account scope change and route unmount discard pending work. A finished session does not change saved/read state or delete queue entries.

Only the authenticated article API and existing private speech endpoint are used. Stored plain text is narrated directly; HTML is not parsed or used to load publisher assets. The media session still uses deliberately generic lock-screen metadata. No new dependencies, external service, persisted audio, database migration, or permission change. A true background/lock-screen experience depends on the platform; physical phone acceptance remains outstanding.

## Verification

- Frontend unit tests exercise bounded neural/basic section splits, including per-article boundaries and retry of the exact text.
- `tools/verify-queue-player-ui.mjs` exercises the production frontend with fictional API responses and short WAV fixtures in clean Chromium profiles. It validates actual media transitions, selection and skipping, missing content, queue reordering during playback, private voice failure and explicit retry, authentication rejection, sign-out, and account scope change at 320/390/768/1440px. No third-party requests or queue mutation are permitted by the harness.
- Existing server-side neural synthesis and queue API remain unchanged; the browser fixture tests player behavior, not voice quality or actual mobile lock-screen behavior.
