# Bizmunity

Bizmunity is a React, Vite, Capacitor application with an Android wrapper.

## Download the Android app

Download the latest APK from the [latest GitHub Release](https://github.com/aryantiwari85/Bizmunity-/releases/latest). Choose the `app-debug.apk` asset, download it to an Android device, and allow installation from your browser or file manager if Android asks.

The downloadable APK is built automatically by GitHub Actions when a version tag beginning with `v` is pushed. To build an APK manually, open the **Actions → Android APK** workflow and select **Run workflow**; download the APK from that workflow's **Artifacts** section (available for 30 days).

> The automated public APK is debug-signed. It is suitable for direct installation/testing, but production distribution and upgrades for users already on a differently signed installation require a release keystore. Never commit the keystore or its passwords.

## Build locally

```sh
bun install --frozen-lockfile
bun run android:debug
```

The APK is written to `android/app/build/outputs/apk/debug/app-debug.apk`.
