import { describe, expect, it } from 'vitest'
import { isMergeable, mergeBlocker } from '../receiptMerge'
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

  it('needs a purchase — transfers alone are no receipt', () => {
    expect(mergeBlocker([change, { ...change, id: 't2' }])).toBe('noPurchase')
  })

  it('needs one account and one day — a transfer has to leave that account or come into it', () => {
    expect(mergeBlocker([expense, tx({ id: 'e3', accountId: 'card' })])).toBe('accountOrDay')
    expect(mergeBlocker([expense, tx({ id: 'e4', date: DAY + 86_400_000 })])).toBe('accountOrDay')
    expect(mergeBlocker([expense, { ...change, accountId: 'ron', toAccountId: 'eur' }])).toBe('accountOrDay')
    expect(mergeBlocker([expense, { ...change, date: DAY + 86_400_000 }])).toBe('accountOrDay')
  })
})
