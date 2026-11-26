import { Capacitor } from '@capacitor/core';

type HapticKind = 'light' | 'medium' | 'heavy' | 'success' | 'warning';

/**
 * Native haptics on Android/iOS, vibration fallback on the web.
 * Failures are always swallowed — haptics are a bonus, never a blocker.
 */
export async function haptic(kind: HapticKind): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    try {
      const { Haptics, ImpactStyle, NotificationType } = await import('@capacitor/haptics');
      if (kind === 'success') {
        await Haptics.notification({ type: NotificationType.Success });
        return;
      }
      if (kind === 'warning') {
        await Haptics.notification({ type: NotificationType.Warning });
        return;
      }
      const style =
        kind === 'heavy'
          ? ImpactStyle.Heavy
          : kind === 'medium'
            ? ImpactStyle.Medium
            : ImpactStyle.Light;
      await Haptics.impact({ style });
      return;
    } catch {
      /* ignore */
    }
  }
  try {
    if ('vibrate' in navigator) {
      const activation = navigator.userActivation;
      if (activation && !activation.hasBeenActive) return;
      const ms = kind === 'heavy' ? 40 : kind === 'medium' ? 22 : 10;
      navigator.vibrate(ms);
    }
  } catch {
    /* ignore */
  }
}
