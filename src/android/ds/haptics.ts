import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle } from '@capacitor/haptics';

/** Light haptic tick for important taps (like, follow, join, scan, send, create account). Never throws. */
export function haptic(kind: 'light' | 'medium' | 'success' = 'light') {
  try {
    if (Capacitor.isNativePlatform()) {
      if (kind === 'success') {
        Haptics.notification({ type: 'SUCCESS' as any }).catch(() => undefined);
      } else {
        Haptics.impact({ style: kind === 'medium' ? ImpactStyle.Medium : ImpactStyle.Light }).catch(() => undefined);
      }
      return;
    }
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate(kind === 'medium' ? 16 : 10);
  } catch {
    /* haptics are a nicety */
  }
}
