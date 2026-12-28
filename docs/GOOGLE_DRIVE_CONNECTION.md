# Persistent Google Drive connection (private owner setup)

The browser opens selected EPUB, PDF, MOBI and CBZ files directly from Google Drive. The backend needs only a narrow `drive.file` grant (files opened/shared with this app through Picker); it never downloads the owner's books or requests all of Drive. The app still requires its existing owner sign-in. Server-kept refresh tokens are encrypted with AES-256-GCM; access tokens are short-lived and held in memory for this mode. Losing the encryption key requires reconnecting.

## Before enabling

1. In the existing Google Cloud project used by this app's Picker, enable the Google Drive API and Google Picker API. Keep the existing website-restricted API key (restrict to the app and Google Picker origin and required APIs) and numeric project ID. Do not create a broader Drive grant.
2. Confirm that the Web OAuth client used for the book library has `https://news.signalworklabs.dev` as an authorized JavaScript origin and **exactly** `https://news.signalworklabs.dev/drive/callback` as an additional authorized redirect URI for Drive. Keep the existing sign-in callback and sign-in configuration unchanged. The Picker client and numeric App ID must use the same Cloud project; keep the frontend client ID consistent with the Drive client ID. Separate sign-in and Drive clients/projects may be chosen deliberately if isolation from sign-in revocation is needed; doing so can require reselecting previously shared books.
3. Check the consent-screen publishing state. With an External app in Google's Testing state, a Drive refresh token expires in seven days; if eligible, complete the appropriate production publishing/verification steps in Google Cloud. Do not change the app's private owner boundary or broaden scopes just to avoid this limitation. The owner must personally approve the consent screen and can revoke access later. Read Google's [OAuth lifecycle](https://developers.google.com/identity/protocols/oauth2#expiration) and [Drive scopes](https://developers.google.com/workspace/drive/api/guides/api-specific-auth).
4. Take the normal tested server/database backup before changing deployment settings. Confirm the app and encrypted backup are private. Create `drive.env` beside the production Compose files using a local secret-management channel, with permission `0600`. **Never commit or share the values in chat.** Include these names, with actual values configured on the server only:

   ```dotenv
   GOOGLE_CLIENT_ID=<existing book-library Web OAuth client ID>
   GOOGLE_CLIENT_SECRET=<corresponding client secret>
   DRIVE_TOKEN_KEY=<32 securely generated random bytes encoded as base64>
   DRIVE_REDIRECT_URI=https://news.signalworklabs.dev/drive/callback
   ```

   Generate the key once using a local secure random generator such as `openssl rand -base64 32`, store it directly in the protected environment file, and retain a protected backup separately from the database. Do not regenerate it on each deployment. `drive.env` is not part of the Docker build context or git; it is a runtime environment file for the backend only. Validate without printing secrets (for example, `docker compose -p news-reader -f docker-compose.yml -f docker-compose.prod.yml config --quiet`). Do not use `docker compose config` or `docker inspect` with unrestricted output in a shared session.
5. Verify the existing owner-only auth and private routes still reject unauthenticated requests. Use the ordinary approved release workflow to restart/recreate the backend with the new environment; no changes to Caddy or the sign-in proxy are required just to enable this feature. The startup migration creates `drive_logins` if absent. Avoid copying a real database or credentials to CI/local development.

## Acceptance checks after the approved release

- Signed-in Library shows **Connect Google Drive**, even if a temporary browser token exists. The owner opens the consent popup and grants access only to app-picked files. A denied/cancelled popup does not create a login.
- Pick a small non-sensitive test book with Google Picker, open it, reload, then open it again in a new browser tab; use a second authenticated device to confirm it does not ask for consent again.
- Test once after an hour (or after a normal backend restart) with the same key. The server should refresh without asking the owner to sign in to Drive again. Do not inspect or print the token response. Revocation, Google account policies and expiry can still require a new consent flow.
- Unpicked Drive files should not become accessible. Signed-out, wrong-owner and cross-site mutations should remain denied. The selected book is fetched by the browser, never the app backend.
- If you choose to test Disconnect, it revokes the grant in Google and removes the local encrypted login. Google's revocation may also invalidate sign-in grants in a shared OAuth project; be ready to sign in again. On a transient revocation error the app asks to retry rather than pretending it disconnected. If the local key/token was lost or corrupted, remove Clean Reader access manually from the Google Account permissions page. Existing offline copies are separate; Disconnect stops Drive access, not offline reading.

The normal browser-only 1-hour flow remains available when the server settings are absent. For rollback to an older version that predates scope-bound stored grants, disable the optional feature configuration during the approved rollback; the older code cannot use the new encrypted grant format. Preserve the key and backup, and reconnect if needed when returning to the hardened build. No schema change beyond the existing `drive_logins` migration is required by the hardened flow.
