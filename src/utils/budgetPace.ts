/** Share (0..1) of [start, end] gone by at `now`, or null when `now` is outside it: a past or future period has no "today", and neither has an endless one ("all time"). */
export function elapsedShare(start: number, end: number, now: number): number | null {
  if (!Number.isFinite(start) || !Number.isFinite(end) || !(end > start) || now < start || now > end) return null
  return (now - start) / (end - start)
}

export type Pace = 'under' | 'onTrack' | 'over'

/** Spent `pct` (0..100) against the share of the period gone by, with a ±`tolerance` point dead zone. */
export function pace(pct: number, share: number, tolerance = 5): Pace {
  const expected = share * 100
  if (pct > expected + tolerance) return 'over'
  if (pct < expected - tolerance) return 'under'
  return 'onTrack'
}
