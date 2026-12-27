import { describe, expect, it, vi } from 'vitest'

// utils/transferAnalytics.ts's label needs i18n, which reaches for the browser (api/http -> window).
vi.mock('../../i18n', () => ({ t: (key: string) => key }))

import { isMergeable, mergeBlocker, mergeKind } from '../receiptMerge'
import type { Transaction } from '../../types/models'

const DAY = new Date('2026-12-07T12:00:00').getTime()

function tx(overrides: Partial<Transaction>): Transaction {
  return {
    id: 'x',
    ownerId: 'u',
    type: 'expense',
    date: DAY,
    accountId: 'cash',
    categoryId: 'food',
    amount: 40,
    currency: 'EUR',
    ...overrides,
  } as Transaction
}

const expense = tx({ id: 'e1' })
const expense2 = tx({ id: 'e2', amount: 5 })
const change = tx({ id: 't1', type: 'transfer', categoryId: undefined, toAccountId: 'ron', amount: 10, toAmount: 50, toCurrency: 'RON' })

describe('isMergeable', () => {
  it('takes a transfer, as part of a receipt’s payment', () => {
    expect(isMergeable([change], change)).toBe(true)
  })

  it('leaves out anything already in a receipt of two or more', () => {
    const inReceipt = [tx({ id: 'a', receiptId: 'r' }), tx({ id: 'b', receiptId: 'r', type: 'transfer' })]
    expect(isMergeable(inReceipt, inReceipt[1])).toBe(false)
    expect(isMergeable([inReceipt[0]], inReceipt[0])).toBe(true)
  })
})

describe('mergeBlocker', () => {
  it('lets a purchase and its change become one receipt', () => {
    expect(mergeBlocker([expense, change])).toBeNull()
    expect(mergeBlocker([expense, expense2, change])).toBeNull()
  })

  it('takes any number of transfers: change in two currencies, a part paid from elsewhere', () => {
    const euroChange = { ...change, id: 't2', toAccountId: 'eur', toAmount: undefined, toCurrency: null }
    const bonuses = tx({ id: 't3', type: 'transfer', categoryId: undefined, accountId: 'bonus', toAccountId: 'cash', amount: 5 })
    expect(mergeBlocker([expense, change, euroChange])).toBeNull()
    expect(mergeBlocker([change, expense, bonuses])).toBeNull()
  })

  it('needs two operations', () => {
    expect(mergeBlocker([expense])).toBe('tooFew')
  })

  it('makes an exchange of transfers alone, all into one account or all out of it', () => {
    const usd = tx({ id: 'g1', type: 'transfer', categoryId: undefined, participantIds: ['u'], accountId: 'usd', toAccountId: 'eur' })
    const uah = { ...usd, id: 'g2', accountId: 'uah' }
    expect(mergeBlocker([usd, uah])).toBeNull()
    expect(mergeBlocker([usd, { ...usd, id: 'g3', toAccountId: 'uah' }])).toBeNull()
    expect(mergeKind([usd, uah])).toBe('exchange')
    expect(mergeKind([usd, expense])).toBe('receipt')
  })

  it('makes no exchange of transfers with no account in common, on two days, or to another profile', () => {
    const usd = tx({ id: 'g1', type: 'transfer', categoryId: undefined, participantIds: ['u'], accountId: 'usd', toAccountId: 'eur' })
    expect(mergeBlocker([usd, { ...usd, id: 'g2', accountId: 'uah', toAccountId: 'pln' }])).toBe('notExchange')
    expect(mergeBlocker([usd, { ...usd, id: 'g2', accountId: 'uah', date: DAY + 86_400_000 }])).toBe('notExchange')
    expect(mergeBlocker([usd, { ...usd, id: 'g2', accountId: 'uah', participantIds: ['u', 'v'] }])).toBe('notExchange')
  })

  it('needs one account and one day — a transfer has to leave that account or come into it', () => {
    expect(mergeBlocker([expense, tx({ id: 'e3', accountId: 'card' })])).toBe('accountOrDay')
    expect(mergeBlocker([expense, tx({ id: 'e4', date: DAY + 86_400_000 })])).toBe('accountOrDay')
    expect(mergeBlocker([expense, { ...change, accountId: 'ron', toAccountId: 'eur' }])).toBe('accountOrDay')
    expect(mergeBlocker([expense, { ...change, date: DAY + 86_400_000 }])).toBe('accountOrDay')
  })
})
