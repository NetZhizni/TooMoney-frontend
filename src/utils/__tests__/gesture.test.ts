import { describe, expect, it } from 'vitest'
import { pushSample, releaseVelocity, rubberBand, SAMPLE_LIMIT, shouldCommit, swipeCommit, type Sample } from '../gesture'

/** Samples every 16 ms moving `speed` px/ms from `from`. */
function track(count: number, speed: number, from = 0, startTime = 0): Sample[] {
  return Array.from({ length: count }, (_, i) => ({ pos: from + speed * i * 16, time: startTime + i * 16 }))
}

describe('releaseVelocity', () => {
  it('reads a steady 1 px/ms move as about 1', () => {
    expect(releaseVelocity(track(6, 1))).toBeCloseTo(1, 5)
    expect(releaseVelocity(track(6, -0.5))).toBeCloseTo(-0.5, 5)
  })

  it('ignores samples older than the window', () => {
    // A slow start, then a quick last 64 ms: only the end counts.
    const samples: Sample[] = [
      { pos: 0, time: 0 },
      { pos: 2, time: 100 },
      { pos: 4, time: 150 },
      ...track(5, 2, 4, 216),
    ]
    expect(releaseVelocity(samples)).toBeCloseTo(2, 5)
  })

  it('is 0 without enough samples or time', () => {
    expect(releaseVelocity([])).toBe(0)
    expect(releaseVelocity([{ pos: 10, time: 5 }])).toBe(0)
    expect(releaseVelocity([{ pos: 0, time: 5 }, { pos: 10, time: 5 }])).toBe(0)
  })
})

describe('pushSample', () => {
  it('keeps only the most recent samples', () => {
    const samples: Sample[] = []
    for (let i = 0; i < 10; i++) pushSample(samples, { pos: i, time: i })
    expect(samples).toHaveLength(SAMPLE_LIMIT)
    expect(samples[0].pos).toBe(10 - SAMPLE_LIMIT)
  })
})

describe('shouldCommit', () => {
  const opts = { distance: 90 }

  it('commits a long slow drag on distance alone', () => {
    expect(shouldCommit(120, 0.05, opts)).toBe(true)
  })

  it('commits a short quick flick', () => {
    expect(shouldCommit(30, 0.9, opts)).toBe(true)
  })

  it('does not commit a short slow drag', () => {
    expect(shouldCommit(50, 0.1, opts)).toBe(false)
  })

  it('does not take a tap’s jitter for a flick', () => {
    expect(shouldCommit(5, 2, opts)).toBe(false)
  })
})

describe('swipeCommit (paging a period, closing a sheet)', () => {
  const opts = { distance: 60 }

  it('follows the direction of the drag', () => {
    expect(swipeCommit(-80, -0.1, opts)).toBe(-1)
    expect(swipeCommit(80, 0.1, opts)).toBe(1)
  })

  it('pages on a quick flick short of the threshold', () => {
    expect(swipeCommit(-25, -0.8, opts)).toBe(-1)
    expect(swipeCommit(25, 0.8, opts)).toBe(1)
  })

  it('springs back from a slow, uncertain move', () => {
    expect(swipeCommit(-40, -0.1, opts)).toBe(0)
    expect(swipeCommit(0, 0, opts)).toBe(0)
  })

  it('does not count a flick in the other direction', () => {
    expect(swipeCommit(-25, 0.8, opts)).toBe(0)
  })

  it('cancels a long drag that ends moving back toward the start', () => {
    expect(swipeCommit(-100, 0.6, opts)).toBe(0)
  })

  it('still pages a long drag released with the finger at rest', () => {
    expect(swipeCommit(-100, 0, opts)).toBe(-1)
  })
})

describe('rubberBand', () => {
  it('gives a little and never passes the limit', () => {
    expect(rubberBand(0, 40)).toBe(0)
    expect(rubberBand(5, 40)).toBeCloseTo(4.7, 1)
    expect(rubberBand(1000, 40)).toBeLessThan(40)
    expect(rubberBand(-1000, 40)).toBeGreaterThan(-40)
  })
})
