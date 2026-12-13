import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { dateFromKey, dateKey, dateKeyToTimestamp } from '../dateKey'

// West of Greenwich, `new Date('2026-12-12')` is UTC midnight, which is still
// the 11th locally: a date picked there used to be saved as the day before.
const originalTz = process.env.TZ
beforeAll(() => {
  process.env.TZ = 'America/Toronto'
})
afterAll(() => {
  process.env.TZ = originalTz
})

describe('day keys in a time zone behind UTC', () => {
  test('the time zone applies (what the old code did goes wrong here)', () => {
    expect(new Date('2026-12-12').getDate()).toBe(11)
  })

  test('dateFromKey is local midnight of that very day', () => {
    const d = dateFromKey('2026-12-12')
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()]).toEqual([2026, 11, 12, 0])
    expect(dateKey(d)).toBe('2026-12-12')
  })

  test('round trip on a daylight-saving day', () => {
    expect(dateKey(dateFromKey('2026-03-08'))).toBe('2026-03-08')
    expect(dateKey(dateFromKey('2026-11-01'))).toBe('2026-11-01')
  })

  test('dateKeyToTimestamp keeps the day and takes the time of day', () => {
    const lateEvening = new Date(2026, 0, 5, 23, 30).getTime()
    const ms = dateKeyToTimestamp('2026-12-12', lateEvening)
    const d = new Date(ms)
    expect(dateKey(ms)).toBe('2026-12-12')
    expect([d.getHours(), d.getMinutes()]).toEqual([23, 30])
  })
})
