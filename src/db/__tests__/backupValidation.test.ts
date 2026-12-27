import { beforeEach, describe, expect, test, vi } from 'vitest'

// Only the checks made before anything is written are under test: the sync
// layer and the stores are stand-ins, so a call to any of them would show.
const sync = vi.hoisted(() => ({ atomically: vi.fn(), deleteAndQueue: vi.fn(), pullEntity: vi.fn(), putAndQueue: vi.fn() }))
vi.mock('../sync', () => sync)
vi.mock('../../api/http', () => ({ default: { get: vi.fn(), post: vi.fn() } }))
vi.mock('../../i18n', () => ({ t: (key: string) => key }))
vi.mock('../../utils/download', () => ({ downloadFile: vi.fn() }))
vi.mock('../../stores/auth', () => ({ useAuthStore: () => ({ uid: 'u', profile: { email: 'me@example.com' } }) }))
vi.mock('../../stores/viewAs', () => ({ useViewAsStore: () => ({ isReadOnly: false }) }))
vi.mock('../../stores/categories', () => ({ useCategoriesStore: () => ({}) }))
vi.mock('../../stores/tags', () => ({ useTagsStore: () => ({}) }))
vi.mock('../../stores/templates', () => ({ useTemplatesStore: () => ({}) }))
vi.mock('../../stores/settings', () => ({ useSettingsStore: () => ({}) }))

import { importData, mergeBackupFile, mergeData, validateBackup, type BackupPayload } from '../backup'

const T = new Date(2026, 0, 15).getTime()

function validBackup(): BackupPayload {
  return {
    version: 1,
    exportedAt: T,
    accounts: [{ id: 'a1', ownerId: 'u', name: 'Card', type: 'card', currency: 'UAH', initialBalance: 100, color: '#000', icon: 'mdiWallet', order: 0, createdAt: T, updatedAt: T }],
    categories: [{ id: 'c1', name: 'Food', kind: 'expense', parentId: null, color: '#000', icon: 'mdiFood', order: 0, createdAt: T, updatedAt: T }],
    transactions: [{ id: 't1', ownerId: 'u', type: 'expense', accountId: 'a1', categoryId: 'c1', amount: 25.5, currency: 'UAH', date: T, createdAt: T, updatedAt: T }],
    templates: [],
    budgets: [],
  } as unknown as BackupPayload
}

/** validBackup() with one record changed by `edit`. */
function broken(edit: (payload: Record<string, any>) => void): unknown {
  const payload = validBackup() as unknown as Record<string, any>
  edit(payload)
  return payload
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('validateBackup', () => {
  test('accepts a well-formed personal backup', () => {
    expect(() => validateBackup(validBackup())).not.toThrow()
  })

  test.each([
    ['not an object', () => 'hello'],
    ['another format version', () => broken((p) => (p.version = 2))],
    ['a list missing', () => broken((p) => delete p.transactions)],
    ['a currency Intl can’t format', () => broken((p) => (p.accounts[0].currency = 'XX'))],
    ['an amount given as text', () => broken((p) => (p.transactions[0].amount = '100'))],
    ['an amount past what the server stores', () => broken((p) => (p.transactions[0].amount = 1e15))],
    ['an amount that isn’t a number', () => broken((p) => (p.transactions[0].amount = NaN))],
    ['an operation of an unknown type', () => broken((p) => (p.transactions[0].type = 'gift'))],
    ['an operation without a date', () => broken((p) => delete p.transactions[0].date)],
    ['a record without an id', () => broken((p) => delete p.accounts[0].id)],
  ])('refuses %s', (_name, make) => {
    expect(() => validateBackup(make())).toThrow('sync.unsupportedBackupFormat')
  })
})

describe('restoring a file that fails the checks', () => {
  test('importData writes nothing — no wipe, no rows', async () => {
    const bad = broken((p) => (p.transactions[0].currency = 'XX')) as BackupPayload

    await expect(importData(bad)).rejects.toThrow('sync.unsupportedBackupFormat')

    expect(sync.atomically).not.toHaveBeenCalled()
    expect(sync.deleteAndQueue).not.toHaveBeenCalled()
    expect(sync.putAndQueue).not.toHaveBeenCalled()
  })

  test('mergeData writes nothing either', async () => {
    const bad = broken((p) => (p.accounts[0].initialBalance = 'lots')) as BackupPayload

    await expect(mergeData(bad)).rejects.toThrow('sync.unsupportedBackupFormat')

    expect(sync.atomically).not.toHaveBeenCalled()
    expect(sync.putAndQueue).not.toHaveBeenCalled()
  })
})

describe('importing accounts', () => {
  test('keeps the order the user gave them, whatever order the file lists them in', async () => {
    sync.atomically.mockImplementationOnce((write: () => Promise<void>) => write())
    const backup = broken((p) => {
      const [account] = p.accounts
      p.accounts = [
        { ...account, id: 'a1', name: 'Third', order: 2048 },
        { ...account, id: 'a2', name: 'First', order: -1024 },
        { ...account, id: 'a3', name: 'Second', order: 0 },
      ]
    }) as BackupPayload

    await mergeData(backup)

    const [, , accounts] = sync.putAndQueue.mock.calls.find(([entity]) => entity === 'accounts')!
    expect(accounts.map((a: { name: string; order: number }) => [a.name, a.order])).toEqual([['First', 0], ['Second', 1], ['Third', 2]])
  })
})

describe('importing one member’s part of a family backup', () => {
  test('keeps the order of the family’s categories', async () => {
    sync.atomically.mockImplementationOnce((write: () => Promise<void>) => write())
    const family = broken((p) => {
      const [category] = p.categories
      p.version = 'family-1'
      p.users = [{ id: 'u', email: 'Me@example.com' }]
      p.receipts = []
      p.tags = []
      p.transactions = []
      p.categories = [
        { ...category, id: 'c1', name: 'Third', order: 2048 },
        { ...category, id: 'c2', name: 'First', order: -1024 },
        { ...category, id: 'c3', name: 'Second', order: 0 },
      ]
    })

    await mergeBackupFile(family)

    const categories = sync.putAndQueue.mock.calls.filter(([entity]) => entity === 'categories').flatMap(([, , rows]) => rows)
    expect(categories.map((c: { name: string; order: number }) => [c.name, c.order])).toEqual([['First', 0], ['Second', 1], ['Third', 2]])
  })
})
