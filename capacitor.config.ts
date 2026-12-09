import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.bizmunity.app',
  appName: 'Bizmunity',
  webDir: 'dist',
  plugins: {
    SplashScreen: {
      launchShowDuration: 600,
      launchAutoHide: true,
      launchFadeOutDuration: 200,
      backgroundColor: '#FFFFFF',
      showSpinner: false,
      androidScaleType: 'CENTER_CROP',
    },
    SystemBars: {
      // Web content sits between the status bar and the navigation bar.
      insetsHandling: 'css',
      style: 'DEFAULT',
    },
    FirebaseAuthentication: {
      // Native Google account picker only; the Firebase JS SDK stays the source of
      // truth for the signed-in user (signInWithCredential), exactly like the web app.
      skipNativeAuth: true,
      providers: ['google.com'],
    },
  },
};

export default config;
