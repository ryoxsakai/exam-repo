# Exam web access (Google OAuth)
 
The existing ChatGPT/MCP OAuth application is not the Exam browser login. It is left intact by this change. The pilot does not revoke existing Firebase sessions or change Works or Homes.

## Pilot and rollout
- Register a dedicated Web OAuth client with the exact redirect URI `https://exam.lrnr.jp/api/auth/callback`. Runtime credentials are encrypted Worker bindings `EXAM_GOOGLE_CLIENT_ID`, `EXAM_GOOGLE_CLIENT_SECRET`, and `EXAM_ADMIN_EMAIL`. Do not commit credentials or set them in the frontend. Manage the route in the Cloudflare dashboard, not the Worker build's API-token scope. Keep it limited to `exam.lrnr.jp/api/*`; GitHub Pages still serves the HTML. Do not modify shared project publishing settings just to run a pilot.
- Open `/access/` to test sign-in. This page opens the existing Exam UI with the guarded same-origin API; it is separate from the normal entry while piloting. The admin can add or remove specific addresses. No email is sent. Google project audience/test-user restrictions apply separately.
- While piloting, the old Worker URL remains reachable for compatibility, so this is not yet an account-only deployment.
- The ‘既存のお気に入りを引き継ぐ’ action requires the same browser with an authenticated Firebase session and the same verified Google subject and email on both sides. It binds the already existing UID rather than moving or deleting favorites, saved print sets, folders, or preferences. Link first, before creating data in the new account namespace. Check the existing favorites and print sets after linking.
- Before setting `EXAM_WEB_AUTH_MODE=required`, verify real Google login, outline/image rendering and native print, the owner's existing saved data, one approved viewer and one editor (using designated accounts), an unapproved account, and the Mac 過去問印刷 and recurring booklet jobs. Those external consumers currently use the direct Worker API. They need a separately authenticated read channel; do not insert the owner's browser session or Google credentials into a native app, task, or repository. Only then switch the mode. In required mode, the direct legacy REST API is denied instead of silently bypassing the new gate.
- To roll back a rollout without losing data, remove only the mode setting to return to pilot. Existing Firebase data, credentials, and MCP connection are retained throughout the pilot.

## Access boundaries
- Google identity uses authorization code with PKCE, one-use state bound by a secure cookie, nonce and RS256 signature/issuer/audience/freshness/verified-address checks. No Google access or refresh token is stored. The Exam browser session is eight hours, HttpOnly, Secure, SameSite=Lax, host-only and stored only as a hash in D1.
- Administrator is fixed by server binding and enrolled by verified Google identity. Membership cannot change that account. Viewer can read and manage personal favorites/print sets, but cannot change shared Exam data. Editor can register and edit questions, not delete, move/merge exams, change shared configuration, or grant access. Role changes are checked on every protected call, and revoking access invalidates the person's sessions.
- Google-hosted addresses (Gmail or Google Workspace) are accepted, not consumer Google accounts bound to a third-party mailbox. State and token responses are not cached. Protected SVG is sandboxed; direct Worker/MCP behavior is unchanged during the pilot.

## Verification
`npm ci --prefix panel`, `npm run build --prefix panel`, `node scripts/test-google-web-auth.cjs`. The test uses local SQLite, generated signing keys, intercepted Google endpoints, and no real credentials. It does not substitute for the production sign-in and Mac compatibility checks above.


## Authenticated readers

- Mac app 0.9 uses a read-only device grant issued by the Exam owner. The access page issues a ten-minute, one-use pairing code; the app exchanges it into a 180-day scoped credential, stored in the Mac Keychain. Management can revoke a device without signing out website sessions. Code and bearer material are stored only as digests in D1, never in UI list responses. A device can GET the catalog, a specific exam, exact print duration and its image route only. It cannot edit or read account settings, favorites, corpus, or admin controls.
- Authorized MCP `get_exam` now returns additive `print.duration` and `print.assets` alongside existing `exam` data. The latter maps original image paths to same-origin HMAC grants for only that image, expiring after 15 minutes. They are not reusable at other endpoints; do not store them in source or show them in notifications. Consume immediately for booklet preparation, use no legacy public fallback in a protected run, and keep PDF/SVG history free of grant URLs. This does not change connector scopes.
