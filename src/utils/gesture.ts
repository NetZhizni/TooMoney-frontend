/** One pointer position along the gesture's axis, at `time` (ms, e.g. an event's `timeStamp`). */
export interface Sample {
  pos: number
  time: number
}

/** How many recent samples a gesture keeps: enough to cover the velocity window at 60–120 Hz. */
export const SAMPLE_LIMIT = 6

/** Appends `sample`, keeping the last SAMPLE_LIMIT. Mutates and returns `samples`. */
export function pushSample(samples: Sample[], sample: Sample): Sample[] {
  samples.push(sample)
  if (samples.length > SAMPLE_LIMIT) samples.splice(0, samples.length - SAMPLE_LIMIT)
  return samples
}

/** Release speed (px/ms) over the last `windowMs` of samples, positive along the axis. */
export function releaseVelocity(samples: readonly Sample[], windowMs = 80): number {
  if (samples.length < 2) return 0
  const last = samples[samples.length - 1]
  const first = samples.find((s) => last.time - s.time <= windowMs) ?? samples[0]
  const dt = last.time - first.time
  return dt > 0 ? (last.pos - first.pos) / dt : 0
}

export interface CommitOptions {
  /** Travel (px) that commits on its own, however slow. */
  distance: number
  /** Release speed (px/ms) that makes a short drag a flick. */
  flickVelocity?: number
  /** A flick still has to travel this far (px), so a tap's jitter never counts. */
  flickMinDistance?: number
}

/** A drag commits when it travelled `distance`, or was a quick flick of at least `flickMinDistance`. */
export function shouldCommit(travelled: number, velocity: number, { distance, flickVelocity = 0.5, flickMinDistance = 12 }: CommitOptions): boolean {
  return travelled >= distance || (travelled >= flickMinDistance && velocity >= flickVelocity)
}

/** Release speed (px/ms) back toward the start that cancels a drag even past its distance: the finger changed its mind. */
const REVERSE_VELOCITY = 0.2

/**
 * Which way a drag of `delta` px released at `velocity` px/ms (both signed,
 * along the same axis) commits: the sign of `delta`, or 0 when it was too
 * short and too slow, or ended moving back toward where it started.
 */
export function swipeCommit(delta: number, velocity: number, opts: CommitOptions): -1 | 0 | 1 {
  if (delta === 0) return 0
  const dir = delta < 0 ? -1 : 1
  const along = velocity * dir
  if (along < -REVERSE_VELOCITY) return 0
  return shouldCommit(Math.abs(delta), along, opts) ? dir : 0
}

/** Follow-the-finger offset: 1:1 for small moves, then eases toward ±limit without passing it. */
export function rubberBand(delta: number, limit: number): number {
  return Math.sign(delta) * limit * (1 - Math.exp(-Math.abs(delta) / limit))
}
