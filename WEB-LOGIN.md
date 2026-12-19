# Exam web access (Google OAuth)

## Current production

- On `exam.lrnr.jp`, Google OAuth is required for Exam browsing, search, settings, and printing. The sign-in entry is `/access/`; unauthenticated access to a protected API returns 401. The old direct REST route is not an unauthenticated fallback.
- The owner manages which verified Google accounts may use Exam, with viewer, editor, and administrator roles. Adding an address does not send an email. Works and Homes are separate, as is the existing ChatGPT/Exam MCP authorization.
- For the Web OAuth client, use the exact redirect URI `https://exam.lrnr.jp/api/auth/callback`. Keep runtime credentials in the Worker bindings `EXAM_GOOGLE_CLIENT_ID`, `EXAM_GOOGLE_CLIENT_SECRET`, and `EXAM_ADMIN_EMAIL`, not in source or the frontend. The Worker handles `exam.lrnr.jp/api/*`; GitHub Pages serves the HTML.
- Retain the authenticated reader paths below for the Mac app and automated booklets. Do not substitute a browser session, Google account credentials, or a legacy public route.

## Legacy migration

- Firebase remains only as a compatibility bridge for linking pre-existing account data, not as an alternate production sign-in. Linking requires a new Google session and an older Firebase session with the same verified identity. It binds the old UID rather than moving or deleting favorites, saved print sets, folders, or preferences. Confirm existing favorites and sets after linking.
- Pilot mode predates the production access gate. Never turn it on or reopen a legacy public path as routine troubleshooting; that would change the access boundary. Diagnose the authenticated path without weakening the gate.

## Access boundaries
- Google identity uses authorization code with PKCE, one-use state bound by a secure cookie, nonce and RS256 signature/issuer/audience/freshness/verified-address checks. No Google access or refresh token is stored. The Exam browser session is eight hours, HttpOnly, Secure, SameSite=Lax, host-only and stored only as a hash in D1.
- Administrator is fixed by server binding and enrolled by verified Google identity. Membership cannot change that account. Viewer can read and manage personal favorites/print sets, but cannot change shared Exam data. Editor can register and edit questions, not delete, move/merge exams, change shared configuration, or grant access. Role changes are checked on every protected call, and revoking access invalidates the person's sessions.
- Google-hosted addresses (Gmail or Google Workspace) are accepted, not consumer Google accounts bound to a third-party mailbox. State and token responses are not cached. Protected SVG is sandboxed. The browser, device reader, and MCP each use their own authorization.

## Editing from the viewer

- The Exam viewer's pencil and tag-edit tab require an administrator's Google cookie session. The new section API checks the same role on both reads and saves, and accepts writes only from the Exam origin. Delegated editors still use the existing settings page under its existing access rules.
- Saves replace just the selected section and keep all other text untouched. If the same section changed since it was opened, the server returns a conflict and the modal keeps the draft. Updates to other sections can be preserved without making the administrator review a diff.
- Where an embedded answer or explanation duplicates the dedicated field, both are kept synchronized; existing conflicting duplicates must be reviewed in the settings editor. The preview uses the viewer renderer. Drafts are kept while the page is open and are never used as print data.

## Verification
`npm ci --prefix panel`, `npm run build --prefix panel`, `node scripts/test-google-web-auth.cjs`. The test uses local SQLite, generated signing keys, intercepted Google endpoints, and no real credentials. It does not substitute for the production sign-in and Mac compatibility checks above.


## Authenticated readers

- Mac app 0.9 uses a read-only device grant issued by the Exam owner. The access page issues a ten-minute, one-use pairing code; the app exchanges it into a 180-day scoped credential, stored in the Mac Keychain. Management can revoke a device without signing out website sessions. Code and bearer material are stored only as digests in D1, never in UI list responses. A device can GET the catalog, a specific exam, exact print duration and its image route only. It cannot edit or read account settings, favorites, corpus, or admin controls.
- Authorized MCP `get_exam` now returns additive `print.duration` and `print.assets` alongside existing `exam` data. The latter maps original image paths to same-origin HMAC grants for only that image, expiring after 15 minutes. They are not reusable at other endpoints; do not store them in source or show them in notifications. Consume immediately for booklet preparation, use no legacy public fallback in a protected run, and keep PDF/SVG history free of grant URLs. This does not change connector scopes.
