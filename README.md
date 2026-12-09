# Bizmunity

Bizmunity is a React, Vite, Capacitor application with an Android wrapper.

## Download the Android app

Download the latest APK from the [latest GitHub Release](https://github.com/aryantiwari85/Bizmunity-/releases/latest). Choose the `app-debug.apk` asset, download it to an Android device, and allow installation from your browser or file manager if Android asks.

The APK is published automatically when a version tag beginning with `v` is pushed. To build manually, open **Actions → Android build → Run workflow**, then download the APK from the run’s **Artifacts** section (available for 30 days).

> The automated public APK is debug-signed, suitable for direct installation/testing. Production distribution and upgrades for users already on an APK signed with another key require a release keystore. Never commit the keystore or its passwords.

## Build locally

```sh
bun install --frozen-lockfile
bun run android:debug
```

The APK is written to `android/app/build/outputs/apk/debug/app-debug.apk`.
