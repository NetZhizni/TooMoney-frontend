import { beforeEach, describe, expect, test, vi } from 'vitest'

// Real Dexie (fake-indexeddb), no network: the outbox only queues.
vi.mock('../../api/http', () => ({ default: { get: vi.fn(), post: vi.fn(), delete: vi.fn() } }))
vi.mock('../../config/serverConfig', () => ({ hasConfiguredServer: () => true }))
vi.mock('../syncStatus', () => ({ backendOnline: { value: false }, markSynced: vi.fn() }))
vi.mock('../../i18n', () => ({ t: (key: string) => key }))

import { db } from '../schema'
import { occurrenceId, runDueRecurring } from '../recurring'

const DAY = 86_400_000
const at = (year: number, month: number, day: number, hours = 10) => new Date(year, month - 1, day, hours).getTime()

beforeEach(async () => {
  vi.stubGlobal('navigator', { onLine: false })
  await Promise.all(db.tables.map((table) => table.clear()))
})

describe('occurrenceId', () => {
  test('the same template and day give the same id, whatever the time of day', () => {
    expect(occurrenceId('t1', at(2026, 3, 1, 0))).toBe(occurrenceId('t1', at(2026, 3, 1, 23)))
    expect(occurrenceId('t1', at(2026, 3, 1))).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  })

  test('another day or another template gives another id', () => {
    expect(occurrenceId('t1', at(2026, 3, 1))).not.toBe(occurrenceId('t1', at(2026, 3, 2)))
    expect(occurrenceId('t1', at(2026, 3, 1))).not.toBe(occurrenceId('t2', at(2026, 3, 1)))
  })
})

describe('runDueRecurring', () => {
  const now = Date.now()
  const template = {
    id: 'r',
    ownerId: 'u',
    type: 'expense',
    accountId: 'acc',
    categoryId: 'cat',
    amount: 50,
    currency: 'UAH',
    frequency: 'daily',
    interval: 1,
    startDate: now - 3 * DAY,
    nextDate: now - 2.5 * DAY,
    active: true,
    createdAt: now - 3 * DAY,
  }

  test('books each occurrence under its derived id', async () => {
    await db.table('recurringTemplates').put(template)

    expect(await runDueRecurring('u', now)).toBe(3)

    const ids = (await db.transactions.toArray()).map((tx) => tx.id).sort()
    const expected = [0, 1, 2].map((i) => occurrenceId('r', template.nextDate + i * DAY)).sort()
    expect(ids).toEqual(expected)
  })

  test('an occurrence another device already booked is left as it is, not booked again', async () => {
    await db.table('recurringTemplates').put(template)
    const firstId = occurrenceId('r', template.nextDate)
    // Booked and then edited on another device, pulled before this one got round to it.
    await db.transactions.put({ id: firstId, ownerId: 'u', type: 'expense', accountId: 'acc', categoryId: 'cat', amount: 75, currency: 'UAH', date: template.nextDate, templateId: 'r', createdAt: now, updatedAt: now } as never)

    expect(await runDueRecurring('u', now)).toBe(2)

    expect(await db.transactions.count()).toBe(3)
    expect((await db.transactions.get(firstId))?.amount).toBe(75)
    const queued = await db.outbox.where('entity').equals('transactions').toArray()
    expect(queued.map((entry) => entry.recordId)).not.toContain(firstId)
    expect((await db.recurringTemplates.get('r'))?.nextDate).toBeGreaterThan(now)
  })

  test('running again books nothing more', async () => {
    await db.table('recurringTemplates').put(template)
    await runDueRecurring('u', now)

    expect(await runDueRecurring('u', now)).toBe(0)
    expect(await db.transactions.count()).toBe(3)
  })
})
