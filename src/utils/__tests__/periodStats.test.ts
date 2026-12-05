import { describe, expect, it } from 'vitest'
import { changePct, periodStats } from '../periodStats'
import type { Transaction } from '../../types/models'

function tx(id: string, amount: number, categoryId: string): Transaction {
  return {
    id,
    ownerId: 'alex',
    participantIds: ['alex'],
    type: 'expense',
    date: 0,
    accountId: 'card',
    categoryId,
    amount,
    currency: 'UAH',
    createdAt: 0,
    updatedAt: 0,
  }
}

const list = [tx('a', 100, 'food'), tx('b', 300, 'food'), tx('c', 50, 'fun'), tx('d', 200, 'food')]

describe('periodStats', () => {
  it('sums, counts and averages only the matching operations, and finds the largest', () => {
    const stats = periodStats(list, (t) => t.categoryId === 'food', (t) => t.amount)
    expect(stats.total).toBe(600)
    expect(stats.count).toBe(3)
    expect(stats.average).toBe(200)
    expect(stats.largest?.tx.id).toBe('b')
    expect(stats.largest?.amount).toBe(300)
  })

  it('takes amounts from amountOf (the shown currency), not the raw amount', () => {
    const stats = periodStats(list, (t) => t.categoryId === 'fun', (t) => t.amount * 2)
    expect(stats.total).toBe(100)
    expect(stats.largest?.amount).toBe(100)
  })

  it('is all zeros with no largest when nothing matches', () => {
    expect(periodStats(list, () => false, (t) => t.amount)).toEqual({ total: 0, count: 0, average: 0, largest: null })
  })
})

describe('changePct', () => {
  it('gives the rounded change in percent', () => {
    expect(changePct(150, 100)).toBe(50)
    expect(changePct(50, 100)).toBe(-50)
    expect(changePct(100, 300)).toBe(-67)
  })

  it('has nothing to compare with when there was no previous period or nothing in it', () => {
    expect(changePct(100, null)).toBeNull()
    expect(changePct(100, 0)).toBeNull()
  })
})
