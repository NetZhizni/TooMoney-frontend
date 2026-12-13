import { describe, expect, it } from 'vitest'
import { elapsedShare, pace } from '../budgetPace'

const at = (y: number, m: number, d: number, h = 0, min = 0, s = 0, ms = 0) => new Date(y, m, d, h, min, s, ms).getTime()

describe('elapsedShare', () => {
  // October 2026: 31 days
  const start = at(2026, 9, 1)
  const end = at(2026, 9, 31, 23, 59, 59, 999)

  it('0 at the start of the period, 1 at its end', () => {
    expect(elapsedShare(start, end, start)).toBe(0)
    expect(elapsedShare(start, end, end)).toBe(1)
  })

  it('the end of the first day is one day of the month', () => {
    // June: no DST switch to make one of its days 23 or 25 hours long
    const juneStart = at(2026, 5, 1)
    const juneEnd = at(2026, 5, 30, 23, 59, 59, 999)
    expect(elapsedShare(juneStart, juneEnd, at(2026, 5, 1, 23, 59, 59, 999))).toBeCloseTo(1 / 30, 5)
  })

  it('halfway through', () => {
    expect(elapsedShare(0, 100, 50)).toBe(0.5)
  })

  it('a past or a future period has no "today"', () => {
    expect(elapsedShare(start, end, at(2026, 10, 1))).toBeNull()
    expect(elapsedShare(start, end, at(2026, 8, 30, 23, 59))).toBeNull()
  })

  it('an empty or reversed period has none either', () => {
    expect(elapsedShare(start, start, start)).toBeNull()
    expect(elapsedShare(end, start, start)).toBeNull()
    expect(elapsedShare(Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY, start)).toBeNull()
  })
})

describe('pace', () => {
  it('spending ahead of the days gone by is over', () => {
    expect(pace(60, 0.5)).toBe('over')
  })

  it('behind them is under', () => {
    expect(pace(40, 0.5)).toBe('under')
  })

  it('within the dead zone is on track, both edges included', () => {
    expect(pace(50, 0.5)).toBe('onTrack')
    expect(pace(55, 0.5)).toBe('onTrack')
    expect(pace(45, 0.5)).toBe('onTrack')
  })

  it('the dead zone can be changed', () => {
    expect(pace(52, 0.5, 1)).toBe('over')
    expect(pace(60, 0.5, 10)).toBe('onTrack')
  })

  it('nothing spent on the first day is on track', () => {
    expect(pace(0, 1 / 31)).toBe('onTrack')
  })
})
