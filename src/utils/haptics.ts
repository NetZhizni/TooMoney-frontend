/**
 * Light vibration on meaningful actions, through the Vibration API: Android
 * Chrome, Samsung Internet and a TWA. iOS Safari has no such API, so there
 * (and on desktops) every call simply does nothing. Chrome vibrates only once
 * the user has interacted with the page, which every caller here follows.
 */
export type HapticKind = 'tick' | 'success' | 'warning'

const PATTERNS: Record<HapticKind, number | number[]> = {
  tick: 8,
  success: [10, 40, 14],
  warning: [24, 60, 24],
}

// Per device, not per account: the phone vibrates, the laptop can't, and they share one profile.
const STORAGE_KEY = 'toomoney:haptics'

export function hapticsSupported(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function'
}

export function hapticsEnabled(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== 'off'
  } catch {
    return true
  }
}

export function setHapticsEnabled(on: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEY, on ? 'on' : 'off')
  } catch {
    // Storage unavailable (private mode): the choice just doesn't stick.
  }
}

export function haptic(kind: HapticKind): void {
  if (!hapticsSupported() || !hapticsEnabled()) return
  try {
    navigator.vibrate(PATTERNS[kind])
  } catch {
    // Some WebViews throw instead of returning false: vibration is never worth an error.
  }
}
