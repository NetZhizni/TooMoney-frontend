import { describe, expect, it, vi } from 'vitest'

// utils/format.ts pulls in the http client and locale, which touch `window`
// on import — stub them, as period.test.ts does.
vi.mock('../../api/http', () => ({ default: { patch: vi.fn() } }))
vi.mock('../../i18n/locale', async () => ({ locale: (await import('vue')).ref('uk'), BCP47: { uk: 'uk-UA' } }))

const { CALENDAR_WEEKS, monthWeeks } = await import('../calendarGrid')

const at = (y: number, m: number, d: number) => new Date(y, m, d).getTime()

describe('monthWeeks', () => {
  it('starts on the Monday on or before the 1st and pads with the neighbouring months', () => {
    // 1 Dec 2026 is a Tuesday.
    const weeks = monthWeeks(2026, 11)
    expect(weeks[0][0]).toEqual({ ts: at(2026, 10, 30), day: 30, otherMonth: true })
    expect(weeks[0][1]).toEqual({ ts: at(2026, 11, 1), day: 1, otherMonth: false })
    const last = weeks[CALENDAR_WEEKS - 1][6]
    expect(last).toEqual({ ts: at(2027, 0, 10), day: 10, otherMonth: true })
  })

  it('always has six full weeks, each starting on a Monday', () => {
    for (let m = 0; m < 12; m++) {
      const weeks = monthWeeks(2026, m)
      expect(weeks).toHaveLength(6)
      for (const week of weeks) {
        expect(week).toHaveLength(7)
        expect(new Date(week[0].ts).getDay()).toBe(1)
      }
    }
  })

  it('has no leading days when the month starts on a Monday', () => {
    // 1 Feb 2027 is a Monday, and February 2027 fills exactly four weeks.
    const weeks = monthWeeks(2027, 1)
    expect(weeks[0][0]).toEqual({ ts: at(2027, 1, 1), day: 1, otherMonth: false })
    expect(weeks[4][0]).toEqual({ ts: at(2027, 2, 1), day: 1, otherMonth: true })
  })

  it('lists every day of the month once, in order', () => {
    const inMonth = monthWeeks(2024, 1)
      .flat()
      .filter((d) => !d.otherMonth)
      .map((d) => d.day)
    expect(inMonth).toEqual(Array.from({ length: 29 }, (_, i) => i + 1))
  })
})
