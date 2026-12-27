import { beforeEach, describe, expect, test, vi } from 'vitest'

const view = vi.hoisted(() => ({ isReadOnly: false }))
vi.mock('../../api/http', () => ({ default: { get: vi.fn(), post: vi.fn(), delete: vi.fn() } }))
vi.mock('../../db/syncStatus', () => ({}))
vi.mock('../../config/serverConfig', () => ({ hasConfiguredServer: () => true }))
vi.mock('../../i18n', () => ({ t: (key: string) => key, tFor: (_locale: string, key: string) => key, preloadLocale: vi.fn(), LOCALES: ['en'] }))
vi.mock('../../utils/format', () => ({}))
vi.mock('../../utils/currencies', () => ({ resolveCategoryCurrency: () => 'UAH' }))
vi.mock('../auth', () => ({ useAuthStore: () => ({ uid: 'me' }) }))
vi.mock('../viewAs', () => ({ useViewAsStore: () => ({ isReadOnly: view.isReadOnly }) }))
vi.mock('../settings', () => ({ useSettingsStore: () => ({ baseCurrency: 'UAH' }) }))
vi.mock('../transactions', () => ({ useTransactionsStore: () => ({}) }))
vi.mock('../budgets', () => ({ useBudgetsStore: () => ({}) }))

import { createPinia, setActivePinia } from 'pinia'
import { db } from '../../db/schema'
import { ORDER_STEP } from '../../utils/reorder'
import { useCategoriesStore } from '../categories'
import type { Category } from '../../types/models'

const category = (id: string, order: number, rest: Partial<Category> = {}): Category => ({
  id,
  ownerId: 'me',
  name: id,
  kind: 'expense',
  icon: 'mdiCart',
  color: '#000',
  parentId: null,
  currency: 'UAH',
  archived: false,
  order,
  createdAt: 0,
  ...rest,
})

const orders = async () => Object.fromEntries((await db.categories.toArray()).map((c) => [c.id, c.order]))
/** The ids of one numbering (the top level of a kind, or a parent's subcategories) in their saved order. */
const savedIds = async (parentId: string | null = null, kind = 'expense') =>
  (await db.categories.filter((c) => c.parentId === parentId && c.kind === kind).toArray()).sort((a, b) => a.order - b.order).map((c) => c.id)

beforeEach(async () => {
  view.isReadOnly = false
  // Offline, so nothing is pushed behind the test's back.
  vi.stubGlobal('navigator', { onLine: false })
  setActivePinia(createPinia())
  await Promise.all(db.tables.map((table) => table.clear()))
})

describe('reorder', () => {
  test('saves and queues only the category that moved, whoever in the family made it', async () => {
    await db.categories.bulkPut([category('a', 0), category('b', ORDER_STEP), category('c', 2 * ORDER_STEP, { ownerId: 'someone' })])

    await useCategoriesStore().reorder(['a', 'c', 'b'], 'c')

    expect(await savedIds()).toEqual(['a', 'c', 'b'])
    expect((await db.categories.get('c'))?.ownerId).toBe('someone')
    expect((await db.outbox.toArray()).map((e) => [e.entity, e.op, e.recordId])).toEqual([['categories', 'upsert', 'c']])
  })

  test('renumbering keeps to its own kind and level, and leaves archived ones where they were', async () => {
    const others = [category('income', 0, { kind: 'income' }), category('sub', 1, { parentId: 'a' })]
    await db.categories.bulkPut([category('a', 0), category('b', 1), category('old', 2, { archived: true }), category('c', 3), ...others])

    await useCategoriesStore().reorder(['a', 'c', 'b'], 'c')

    expect(await savedIds()).toEqual(['a', 'c', 'old', 'b'])
    expect(await db.categories.bulkGet(['income', 'sub'])).toEqual(others)
  })

  test('puts one category’s subcategories in order', async () => {
    await db.categories.bulkPut([
      category('p', 0),
      category('q', 1),
      category('p1', 0, { parentId: 'p' }),
      category('p2', 1, { parentId: 'p' }),
      category('p3', 2, { parentId: 'p' }),
      category('q1', 1, { parentId: 'q' }),
    ])

    await useCategoriesStore().reorder(['p1', 'p3', 'p2'], 'p3')

    expect(await savedIds('p')).toEqual(['p1', 'p3', 'p2'])
    expect(await orders()).toMatchObject({ p: 0, q: 1, q1: 1 })
  })

  test('does nothing for a category deleted meanwhile, and refuses while another profile is shown', async () => {
    await db.categories.bulkPut([category('a', 0), category('b', 1)])
    await useCategoriesStore().reorder(['gone', 'a', 'b'], 'gone')
    view.isReadOnly = true
    await expect(useCategoriesStore().reorder(['b', 'a'], 'b')).rejects.toThrow('errors.readOnlyProfile')

    expect(await savedIds()).toEqual(['a', 'b'])
    expect(await db.outbox.count()).toBe(0)
  })
})
