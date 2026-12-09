# Auth end-to-end tests (v3.1)

Runs checklist a–j against the Firebase Auth + Firestore emulators with a headless Chromium in a phone viewport.

1. `firebase emulators:start --only auth,firestore --project demo-bizmunity`
2. `VITE_USE_EMULATORS=true npx vite build --outDir /tmp/dist-auth-e2e` and serve it on http://127.0.0.1:4173
   (e.g. `python3 -m http.server 4173 -d /tmp/dist-auth-e2e`)
3. `npm i playwright-core` here, set the Chromium path in lib.mjs (EXE), then `node auth_e2e.mjs`

Note: the Auth emulator wrongly refuses to link an email/password to an account that already uses that
same email (EMAIL_EXISTS); production Firebase allows it. Tests a, d and k were run on an emulator copy
patched for exactly that check (see TEST_REPORT.md).
