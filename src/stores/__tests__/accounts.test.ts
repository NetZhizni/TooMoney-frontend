import { beforeEach, describe, expect, test, vi } from 'vitest'

const view = vi.hoisted(() => ({ isReadOnly: false }))
vi.mock('../../api/http', () => ({ default: { get: vi.fn(), post: vi.fn(), delete: vi.fn() } }))
vi.mock('../../db/syncStatus', () => ({}))
vi.mock('../../config/serverConfig', () => ({ hasConfiguredServer: () => true }))
vi.mock('../../i18n', () => ({ t: (key: string) => key }))
vi.mock('../../utils/format', () => ({}))
vi.mock('../auth', () => ({ useAuthStore: () => ({ uid: 'me' }) }))
vi.mock('../viewAs', () => ({ useViewAsStore: () => ({ mode: 'self', effectiveUid: 'me', isReadOnly: view.isReadOnly }) }))
vi.mock('../settings', () => ({ useSettingsStore: () => ({ baseCurrency: 'UAH' }) }))
vi.mock('../transactions', () => ({ useTransactionsStore: () => ({}) }))
vi.mock('../templates', () => ({ useTemplatesStore: () => ({}) }))

import { createPinia, setActivePinia } from 'pinia'
import { db } from '../../db/schema'
import { ORDER_STEP } from '../../utils/reorder'
import { useAccountsStore } from '../accounts'
import type { Account } from '../../types/models'

const account = (id: string, order: number, rest: Partial<Account> = {}): Account => ({
  id,
  ownerId: 'me',
  name: id,
  type: 'regular',
  currency: 'UAH',
  icon: 'mdiWallet',
  color: '#000',
  initialBalance: 0,
  includeInTotal: true,
  archived: false,
  order,
  createdAt: 0,
  ...rest,
})

const savedIds = async () => (await db.accounts.where('ownerId').equals('me').toArray()).sort((a, b) => a.order - b.order).map((a) => a.id)

beforeEach(async () => {
  view.isReadOnly = false
  // Offline, so nothing is pushed behind the test's back.
  vi.stubGlobal('navigator', { onLine: false })
  setActivePinia(createPinia())
  await Promise.all(db.tables.map((table) => table.clear()))
})

describe('reorder', () => {
  test('saves and queues only the account that moved', async () => {
    await db.accounts.bulkPut([account('a', 0), account('b', ORDER_STEP), account('c', 2 * ORDER_STEP)])

    await useAccountsStore().reorder(['a', 'c', 'b'], 'c')

    expect(await savedIds()).toEqual(['a', 'c', 'b'])
    expect((await db.outbox.toArray()).map((e) => [e.entity, e.op, e.recordId])).toEqual([['accounts', 'upsert', 'c']])
  })

  test('two quick moves both count, though the list hasn’t caught up with the first', async () => {
    await db.accounts.bulkPut([account('a', 0), account('b', 1), account('c', 2)])
    const store = useAccountsStore()

    await Promise.all([store.reorder(['b', 'a', 'c'], 'a'), store.reorder(['b', 'c', 'a'], 'a')])

    expect(await savedIds()).toEqual(['b', 'c', 'a'])
  })

  test('renumbering leaves another member’s accounts alone, and the other tabs in their order', async () => {
    const theirs = account('x', 1, { ownerId: 'someone' })
    await db.accounts.bulkPut([account('a', 0), account('b', 1), account('s', 2, { type: 'savings' }), account('c', 3), theirs])

    await useAccountsStore().reorder(['a', 'c', 'b'], 'c')

    expect(await savedIds()).toEqual(['a', 'c', 's', 'b'])
    expect(await db.accounts.get('x')).toEqual(theirs)
  })

  test('refuses while another profile is shown', async () => {
    await db.accounts.bulkPut([account('a', 0), account('b', 1)])
    view.isReadOnly = true

    await expect(useAccountsStore().reorder(['b', 'a'], 'b')).rejects.toThrow('errors.readOnlyProfile')

    expect(await savedIds()).toEqual(['a', 'b'])
  })
})

describe('defaultId', () => {
  test('is the first regular account, wherever the user put the others', async () => {
    await db.accounts.bulkPut([account('s', 0, { type: 'savings' }), account('old', 1, { archived: true }), account('b', 2), account('c', 3)])
    const store = useAccountsStore()
    await store.load()
    expect(store.defaultId).toBe('b')
    store.reset()
  })

  test('falls back to the first one there is', async () => {
    await db.accounts.bulkPut([account('s', 0, { type: 'savings' })])
    const store = useAccountsStore()
    expect(store.defaultId).toBeUndefined()
    await store.load()
    expect(store.defaultId).toBe('s')
    store.reset()
  })
})
