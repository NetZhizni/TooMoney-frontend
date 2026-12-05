import { describe, expect, it, vi } from 'vitest'

// utils/format.ts pulls in the http client and locale, which touch `window`
// on import — stub them, as period.test.ts does.
vi.mock('../../api/http', () => ({ default: { patch: vi.fn() } }))
vi.mock('../../i18n/locale', async () => ({ locale: (await import('vue')).ref('uk'), BCP47: { uk: 'uk-UA' } }))
vi.mock('../../i18n', () => ({ t: (key: string) => key }))

const { periodLabel } = await import('../periodLabel')
const { MONTHS, MONTHS_GENITIVE, MONTHS_SHORT } = await import('../format')

const at = (y: number, m: number, d: number) => new Date(y, m, d, 15).getTime()

describe('periodLabel', () => {
  it('names a day, a month, a year and all time', () => {
    expect(periodLabel('day', { year: 0, month: 0, anchor: at(2026, 11, 5) })).toBe(`5 ${MONTHS_GENITIVE[11]} 2026`)
    expect(periodLabel('month', { year: 2026, month: 11, anchor: 0 })).toBe(`${MONTHS[11]} 2026`)
    expect(periodLabel('year', { year: 2026, month: 0, anchor: 0 })).toBe('2026')
    expect(periodLabel('all', { year: 2026, month: 0, anchor: 0 })).toBe('period.allTime')
  })

  it('names a week by the Monday–Sunday it falls in, the year only on request', () => {
    // Saturday 5 Dec 2026 → Mon 30 Nov – Sun 6 Dec.
    const ref = { year: 0, month: 0, anchor: at(2026, 11, 5) }
    expect(periodLabel('week', ref)).toBe(`30 ${MONTHS_SHORT[10]} – 6 ${MONTHS_SHORT[11]}`)
    expect(periodLabel('week', ref, { withYear: true })).toBe(`30 ${MONTHS_SHORT[10]} – 6 ${MONTHS_SHORT[11]} 2026`)
    // Wednesday 9 Dec 2026 → 7–13 Dec, inside one month.
    expect(periodLabel('week', { ...ref, anchor: at(2026, 11, 9) }, { withYear: true })).toBe(`7–13 ${MONTHS_SHORT[11]} 2026`)
  })

  it('gives both years to a week across New Year', () => {
    // Thursday 31 Dec 2026 → Mon 28 Dec 2026 – Sun 3 Jan 2027.
    const ref = { year: 0, month: 0, anchor: at(2026, 11, 31) }
    expect(periodLabel('week', ref, { withYear: true })).toBe(`28 ${MONTHS_SHORT[11]} 2026 – 3 ${MONTHS_SHORT[0]} 2027`)
  })
})
