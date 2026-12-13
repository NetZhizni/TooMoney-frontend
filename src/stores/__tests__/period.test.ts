import { describe, expect, it, vi } from 'vitest'

// utils/format.ts (startOfMonth & co.) pulls in the http client and locale,
// which touch `window` on import — stub them, as useBaseCurrency.test.ts does.
vi.mock('../../api/http', () => ({ default: { patch: vi.fn() } }))
vi.mock('../../i18n/locale', async () => ({ locale: (await import('vue')).ref('uk'), BCP47: { uk: 'uk-UA' } }))

const { previousPeriodRange, usePeriodStore } = await import('../period')
const { createPinia, setActivePinia } = await import('pinia')

const at = (y: number, m: number, d: number, h = 0, min = 0, s = 0, ms = 0) => new Date(y, m, d, h, min, s, ms).getTime()

describe('previousPeriodRange', () => {
  it('month: the whole previous calendar month, not "31 days before"', () => {
    // October has 31 days, September 30 — the old fixed-span shift started on 31 Aug
    expect(previousPeriodRange('month', 2026, 9, 0)).toEqual({
      start: at(2026, 8, 1),
      end: at(2026, 8, 30, 23, 59, 59, 999),
    })
  })

  it('month: January rolls back to December of the previous year', () => {
    expect(previousPeriodRange('month', 2027, 0, 0)).toEqual({
      start: at(2026, 11, 1),
      end: at(2026, 11, 31, 23, 59, 59, 999),
    })
  })

  it('month: March compares against all of February', () => {
    expect(previousPeriodRange('month', 2026, 2, 0)).toEqual({
      start: at(2026, 1, 1),
      end: at(2026, 1, 28, 23, 59, 59, 999),
    })
  })

  it('week: the previous Mon–Sun week, even across a DST switch', () => {
    // 2026-10-28 (Wed) — the week before is 19–25 Oct, which ends on the DST-change Sunday
    expect(previousPeriodRange('week', 2026, 9, at(2026, 9, 28))).toEqual({
      start: at(2026, 9, 19),
      end: at(2026, 9, 25, 23, 59, 59, 999),
    })
  })

  it('day: the whole previous calendar day', () => {
    expect(previousPeriodRange('day', 2026, 9, at(2026, 9, 26))).toEqual({
      start: at(2026, 9, 25),
      end: at(2026, 9, 25, 23, 59, 59, 999),
    })
  })

  it('year: the whole previous calendar year', () => {
    expect(previousPeriodRange('year', 2026, 0, 0)).toEqual({
      start: at(2025, 0, 1),
      end: at(2025, 11, 31, 23, 59, 59, 999),
    })
  })

  it('all: nothing precedes it', () => {
    expect(previousPeriodRange('all', 2026, 0, 0)).toBeNull()
  })
})

describe('goToDate / directionTo', () => {
  const store = (granularity: 'day' | 'week' | 'month' | 'year' | 'all', anchor = at(2026, 9, 14)) => {
    setActivePinia(createPinia())
    const period = usePeriodStore()
    period.setGranularity(granularity)
    if (granularity === 'day') period.setDay(anchor)
    else if (granularity === 'week') period.setWeek(anchor)
    else if (granularity === 'month') period.set(2026, 9)
    else if (granularity === 'year') period.setYear(2026)
    return period
  }

  it('day: moves to the day of the date, either way', () => {
    const period = store('day')
    expect(period.directionTo(at(2026, 9, 14, 18))).toBeNull()
    expect(period.directionTo(at(2026, 9, 13, 23, 59))).toBe('prev')
    expect(period.directionTo(at(2026, 9, 15))).toBe('next')
    period.goToDate(at(2026, 9, 3, 12))
    expect(period.granularity).toBe('day')
    expect(period.start).toBe(at(2026, 9, 3))
    expect(period.end).toBe(at(2026, 9, 3, 23, 59, 59, 999))
  })

  it('week: moves to the Mon–Sun week of the date', () => {
    const period = store('week') // Wed 14 Oct 2026 → 12–18 Oct
    expect(period.directionTo(at(2026, 9, 12))).toBeNull()
    expect(period.directionTo(at(2026, 9, 18, 23))).toBeNull()
    expect(period.directionTo(at(2026, 9, 11, 23))).toBe('prev')
    expect(period.directionTo(at(2026, 9, 19))).toBe('next')
    period.goToDate(at(2026, 9, 22))
    expect(period.granularity).toBe('week')
    expect(period.start).toBe(at(2026, 9, 19))
  })

  it('month: moves to the month of the date, across a year boundary', () => {
    const period = store('month')
    expect(period.directionTo(at(2026, 9, 31, 22))).toBeNull()
    expect(period.directionTo(at(2026, 8, 30))).toBe('prev')
    expect(period.directionTo(at(2026, 10, 1))).toBe('next')
    period.goToDate(at(2027, 0, 5))
    expect(period.granularity).toBe('month')
    expect([period.year, period.month]).toEqual([2027, 0])
  })

  it('year: moves to the year of the date', () => {
    const period = store('year')
    expect(period.directionTo(at(2026, 0, 1))).toBeNull()
    expect(period.directionTo(at(2025, 11, 31))).toBe('prev')
    expect(period.directionTo(at(2027, 0, 1))).toBe('next')
    period.goToDate(at(2024, 5, 1))
    expect(period.granularity).toBe('year')
    expect(period.year).toBe(2024)
  })

  it('all: every date is already shown', () => {
    const period = store('all')
    expect(period.directionTo(at(1990, 0, 1))).toBeNull()
    period.goToDate(at(1990, 0, 1))
    expect(period.granularity).toBe('all')
  })
})
