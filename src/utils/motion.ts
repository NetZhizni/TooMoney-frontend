/** Mirrors of the --dur-* tokens in styles/_tokens.scss, for timers that wait out a CSS transition. motion.test.ts keeps them equal. */
export const DUR_FAST_MS = 160
export const DUR_BASE_MS = 220
export const DUR_SLOW_MS = 320
export const DUR_EMPHASIS_MS = 500

const query =
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null

/** The OS asked for less motion (read live, so a change in the OS settings applies at once). */
export function prefersReducedMotion(): boolean {
  return query?.matches ?? false
}

/** `ms`, or 0 when the user asked the OS for less motion. */
export function motionMs(ms: number): number {
  return prefersReducedMotion() ? 0 : ms
}
