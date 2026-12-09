/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_USE_EMULATORS?: string;
  readonly VITE_EMULATOR_HOST?: string;
  /** Web Push certificate key pair (Firebase Console > Project settings > Cloud Messaging). */
  readonly VITE_FIREBASE_VAPID_KEY?: string;
  /** Public web address used inside community invite links, e.g. https://bizmunity.web.app */
  readonly VITE_PUBLIC_APP_URL?: string;
  readonly VITE_EMULATOR_PROJECT?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
