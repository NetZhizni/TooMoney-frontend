import { beforeEach, describe, expect, test, vi, type Mock } from 'vitest'

vi.mock('../../api/http', () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }))
vi.mock('../../config/serverConfig', () => ({ hasConfiguredServer: () => true }))
vi.mock('../../i18n', () => ({ t: (key: string) => key }))
vi.mock('../syncStatus', () => ({ backendOnline: { value: true }, markSynced: vi.fn() }))
vi.mock('../../utils/baseCurrencyChoice', () => ({ getChosenBaseCurrency: () => null }))

import http from '../../api/http'
import { db } from '../schema'
import { clearPullCache } from '../sync/pull'
import { hasNoOwnDataYet } from '../onboarding'
import type { Account, Transaction } from '../../types/models'

const api = http as unknown as { get: Mock; patch: Mock }

const account = (id: string, ownerId: string) => ({ id, ownerId, name: id, currency: 'UAH' }) as unknown as Account
const transaction = (id: string, ownerId: string) => ({ id, ownerId, type: 'expense', amount: 1, date: 0 }) as unknown as Transaction

/** What GET /<entity>?scope=all answers: `rows` for the entity named in `byPath`, nothing for the rest. */
function serverHas(byPath: Record<string, unknown[]>) {
  api.get.mockImplementation(async (url: string) => ({
    data: { items: byPath[url] ?? [], next: null, syncedAt: 1, serverNow: Date.now() },
  }))
}

beforeEach(async () => {
  vi.resetAllMocks()
  clearPullCache()
  api.patch.mockResolvedValue({ data: {} })
  await Promise.all(db.tables.map((table) => table.clear()))
})

describe('hasNoOwnDataYet', () => {
  test('a profile already marked onboarded is settled at once', async () => {
    await db.settings.put({ id: 'me', baseCurrency: 'UAH', theme: 'system', onboarded: true })

    expect(await hasNoOwnDataYet('me')).toBe(false)
    expect(api.get).not.toHaveBeenCalled()
  })

  test('own accounts on the device settle it without the network, and mark the profile onboarded for next time', async () => {
    await db.accounts.put(account('a1', 'me'))

    expect(await hasNoOwnDataYet('me')).toBe(false)
    expect(api.get).not.toHaveBeenCalled()
    expect((await db.settings.get('me'))?.onboarded).toBe(true)
    expect(api.patch).toHaveBeenCalledWith('/settings', { onboarded: true })
  })

  test('own operations count too, even with no account of their own', async () => {
    await db.transactions.put(transaction('t1', 'me'))

    expect(await hasNoOwnDataYet('me')).toBe(false)
    expect(api.get).not.toHaveBeenCalled()
  })

  test('only another member’s data on the device: asks the server, and a profile with nothing anywhere is new', async () => {
    await db.accounts.put(account('a1', 'someone-else'))
    serverHas({})

    expect(await hasNoOwnDataYet('me')).toBe(true)
    expect(api.get).toHaveBeenCalledWith('/accounts', expect.anything())
    expect(api.get).toHaveBeenCalledWith('/transactions', expect.anything())
    expect(await db.settings.get('me')).toBeUndefined()
  })

  test('a new device for an active profile finds its data on the server', async () => {
    serverHas({ '/accounts': [account('a1', 'me')] })

    expect(await hasNoOwnDataYet('me')).toBe(false)
    expect((await db.settings.get('me'))?.onboarded).toBe(true)
  })
})
