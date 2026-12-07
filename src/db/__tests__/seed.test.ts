import { beforeEach, describe, expect, test, vi, type Mock } from 'vitest'

vi.mock('../../api/http', () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }))
vi.mock('../../config/serverConfig', () => ({ hasConfiguredServer: () => true }))
vi.mock('../../i18n', () => ({ t: (key: string) => key }))
vi.mock('../syncStatus', () => ({ backendOnline: { value: true }, markSynced: vi.fn() }))
vi.mock('../../utils/baseCurrencyChoice', () => ({ getChosenBaseCurrency: () => null }))

import http from '../../api/http'
import { db } from '../schema'
import { clearPullCache } from '../sync/pull'
import { seedDefaultsIfEmpty } from '../seed'
import type { Category } from '../../types/models'

const api = http as unknown as { get: Mock; patch: Mock }

const category = (id: string): Category => ({
  id,
  ownerId: 'someone',
  name: id,
  kind: 'expense',
  icon: 'mdiCart',
  color: '#000000',
  parentId: null,
  archived: false,
  order: 0,
  createdAt: 0,
})

beforeEach(async () => {
  vi.resetAllMocks()
  clearPullCache()
  await Promise.all(db.tables.map((table) => table.clear()))
})

describe('seedDefaultsIfEmpty', () => {
  test('categories already on the device settle it without asking the server', async () => {
    await db.categories.put(category('c1'))

    await seedDefaultsIfEmpty('me')

    expect(api.get).not.toHaveBeenCalled()
    expect(api.patch).not.toHaveBeenCalled()
    expect((await db.categories.toArray()).map((c) => c.id)).toEqual(['c1'])
  })

  test('an empty device pulls first, and seeds nothing when the family already has categories', async () => {
    api.get.mockResolvedValue({ data: { items: [category('c1')], next: null, syncedAt: 1, serverNow: Date.now() } })

    await seedDefaultsIfEmpty('me')

    expect(api.get).toHaveBeenCalledWith('/categories', expect.anything())
    expect((await db.categories.toArray()).map((c) => c.id)).toEqual(['c1'])
    expect(await db.outbox.count()).toBe(0)
  })
})
