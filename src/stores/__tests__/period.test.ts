import { describe, expect, it, vi } from 'vitest'

// utils/format.ts (startOfMonth & co.) pulls in the http client and locale,
// which touch `window` on import — stub them, as useBaseCurrency.test.ts does.
vi.mock('../../api/http', () => ({ default: { patch: vi.fn() } }))
vi.mock('../../i18n/locale', async () => ({ locale: (await import('vue')).ref('uk'), BCP47: { uk: 'uk-UA' } }))

const { previousPeriodRange } = await import('../period')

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
