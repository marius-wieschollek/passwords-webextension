# Signing in with a KeePassXC passkey

This experimental Chromium MV3 integration uses a private, active password entry with KeePassXC KPEX fields in its notes. The original notes and their encryption settings remain unchanged. The extension must already have access to the decrypted record. Use only a disposable test account for development.

1. Open a matching HTTPS site in the active tab. Click the login field. In a normal browser window the extension offers matching private passkeys automatically, once per document. If no popup appears, open the extension from the toolbar. Choose **Passkey** for the intended account if multiple credentials match. If prompted, either grant access to this specific HTTPS host or open the toolbar icon manually for temporary access.
2. Check the site and choose **Prepare sign-in**. Start the website’s passkey sign-in in the same document.
3. The extension requests confirmation automatically. If necessary, reopen the entry within 60 seconds. Check the displayed origin and select **Approve sign-in** or **Cancel**. Check the website for the final outcome.
4. Requests requiring verification or PRF need a local platform authenticator. The explicit setup button creates a separate verification credential for the extension origin. Only its public ID is retained in local extension storage. This does not enroll a credential on the website.

## Passwords and passkeys

The **Fill** button fills one visible password on the exact saved HTTPS origin without submitting the form. It refuses conflicting usernames. Clicking the original password label still uses the configured submit setting. KPEX records and labels ending in (Passkey) open the details view and are excluded from password paste, context-menu suggestions and automatic login. To use a regular password from a different entry, search for it by name.

Programmatic popup opening requires a supported Chromium version and a browser toolbar. It does not add a credential to the native browser chooser. The optional host permission is requested only on a user action for the specific matching site. A host grant may persist until revoked in extension settings. No host access is granted by the suggestion itself.

## Boundaries for review

- Only an explicit top-level WebAuthn get request is handled. No account creation, iframe sign-in, silent or conditional mediation, AppID, payment authentication or global proxy. A navigation or timeout ends the session. A website that caches the original get method or checks native object internals may require the browser's own authenticator.
- The activeTab and scripting permissions allow a temporary page-world adapter. Treat everything returned by that adapter as untrusted. The extension independently checks the active top-frame document ID, HTTPS origin, RP ID with private suffixes, credential allowlist and fresh request before approval. Only public WebAuthn requests and the resulting assertion cross the page boundary. Page scripts can see the response, including requested PRF results, as with other site code.
- A session record in extension session storage holds a tab/document binding, public credential ID, origin, nonce and deadline. It is rejected after expiry. No private keys or OTP seeds are placed there. Signing uses non-exportable WebCrypto keys imported in extension UI. The source KPEX data still exists in the underlying password record.
- Explicit user approval supplies presence. The UV flag requires a fresh verified platform assertion. Signature counters are zero. Supported algorithms are ES256 and Ed25519 where available in WebCrypto.
- TOTP codes can be displayed and copied. Do not rely on clipboard clearing. HOTP counter updates are out of scope. The editor still exposes the original fields.

## Checks

Run `node --test tests/*.mjs` with Node 22 or later after `npm ci`. Build with `npm run build:chrome`. Verify with a test vault, synthetic credentials and an isolated browser. Test a valid signature, an alternate origin, an incorrect allow list, cancellation, navigation to a different document and required verification. Real platform prompts, native popup focus and site compatibility require manual testing before release.
