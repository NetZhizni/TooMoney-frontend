import { describe, expect, test, vi } from 'vitest'

// Only nativeSignedAmount needs it, and its own imports reach for the
// browser (i18n -> api/http -> window) — nothing tested here touches it.
vi.mock('../transferAnalytics', () => ({ isCrossProfileTransfer: () => false }))
// Same for utils/currencies.ts's locale-aware labels — currencyChoices needs none of them.
vi.mock('../../i18n/locale', () => ({ locale: { value: 'uk' } }))

import { currencyChoices } from '../currencies'
import {
  categorySideAmount,
  otherCurrencyAmount,
  recentCategorySideCurrencies,
  recordedCategorySideCurrency,
  toAmountCurrency,
  type Convert,
} from '../transactionAmounts'
import { budgetAmountIn } from '../budget'
import type { Transaction } from '../../types/models'

const tx = (overrides: Partial<Transaction> = {}): Transaction => ({
  id: 't1',
  ownerId: 'u1',
  participantIds: ['u1'],
  type: 'expense',
  date: Date.UTC(2026, 10, 1),
  accountId: 'a1',
  categoryId: 'c1',
  amount: 410,
  currency: 'UAH',
  createdAt: 0,
  updatedAt: 0,
  ...overrides,
})

// Fixed rates per 1 USD — enough to tell which figure got converted from what.
const PER_USD: Record<string, number> = { USD: 1, UAH: 41, PLN: 4, EUR: 0.9 }
const convert: Convert = (amount, from, to) => (amount / PER_USD[from]) * PER_USD[to]

describe('toAmountCurrency', () => {
  test('is the recorded one when there is one, the current one for a legacy record, none without a second amount', () => {
    const current = () => 'PLN'
    expect(toAmountCurrency({ toAmount: 10, toCurrency: 'USD' }, current)).toBe('USD')
    expect(toAmountCurrency({ toAmount: 10 }, current)).toBe('PLN')
    expect(toAmountCurrency({ toCurrency: 'USD' }, current)).toBeUndefined()
  })
})

describe('categorySideAmount', () => {
  const category = () => 'PLN'

  test('is the second amount in the currency it was recorded in — the price paid abroad', () => {
    expect(categorySideAmount(tx({ toAmount: 38.5, toCurrency: 'RON' }), category)).toEqual({ amount: 38.5, currency: 'RON' })
  })

  test('a legacy second amount is in the category’s currency, as it always meant', () => {
    expect(categorySideAmount(tx({ toAmount: 40 }), category)).toEqual({ amount: 40, currency: 'PLN' })
  })

  test('is the account side for a single-currency operation, or a redundant second amount in the account’s currency', () => {
    expect(categorySideAmount(tx(), category)).toEqual({ amount: 410, currency: 'UAH' })
    expect(categorySideAmount(tx({ toAmount: 410, toCurrency: 'UAH' }), category)).toEqual({ amount: 410, currency: 'UAH' })
  })
})

describe('otherCurrencyAmount', () => {
  const destination = () => 'EUR'
  const category = () => 'PLN'

  test('shows the second amount in the currency it was recorded in, not the category’s current one', () => {
    expect(otherCurrencyAmount(tx({ toAmount: 10, toCurrency: 'USD' }), destination, category)).toEqual({ amount: 10, currency: 'USD' })
  })

  test('falls back to the destination’s / category’s currency for a legacy record', () => {
    expect(otherCurrencyAmount(tx({ toAmount: 40 }), destination, category)).toEqual({ amount: 40, currency: 'PLN' })
    expect(otherCurrencyAmount(tx({ type: 'transfer', toAccountId: 'a2', toAmount: 9 }), destination, category)).toEqual({
      amount: 9,
      currency: 'EUR',
    })
  })

  test('is none without a second amount, or with one in the account’s own currency', () => {
    expect(otherCurrencyAmount(tx(), destination, category)).toBeNull()
    expect(otherCurrencyAmount(tx({ toAmount: 410, toCurrency: 'UAH' }), destination, category)).toBeNull()
  })
})

describe('recordedCategorySideCurrency', () => {
  test('is the second amount’s currency, the account’s for a single-currency operation, and none for a transfer', () => {
    expect(recordedCategorySideCurrency(tx({ toAmount: 10, toCurrency: 'USD' }))).toBe('USD')
    expect(recordedCategorySideCurrency(tx())).toBe('UAH')
    expect(recordedCategorySideCurrency(tx({ toAmount: 10 }))).toBeUndefined()
    expect(recordedCategorySideCurrency(tx({ type: 'transfer', toAmount: 10, toCurrency: 'EUR' }))).toBeUndefined()
  })
})

describe('recentCategorySideCurrencies', () => {
  const newestFirst = [
    tx({ id: 'a', toAmount: 32.76, toCurrency: 'RON' }),
    tx({ id: 'b', categoryId: 'other', toAmount: 10, toCurrency: 'EUR' }),
    tx({ id: 'c', type: 'transfer', toAmount: 5, toCurrency: 'USD' }),
    tx({ id: 'd' }),
    tx({ id: 'e', toAmount: 20, toCurrency: 'RON' }),
    tx({ id: 'f', toAmount: 3, toCurrency: 'USD' }),
    tx({ id: 'g', toAmount: 4, toCurrency: 'PLN' }),
  ]

  test('lists this category’s recorded currencies, most recent first, without repeats, up to the limit', () => {
    expect(recentCategorySideCurrencies(newestFirst, 'c1', () => 'UAH')).toEqual(['RON', 'UAH', 'USD'])
    expect(recentCategorySideCurrencies(newestFirst, 'c1', () => 'UAH', 5)).toEqual(['RON', 'UAH', 'USD', 'PLN'])
  })

  test('is empty without a category', () => {
    expect(recentCategorySideCurrencies(newestFirst, '', () => 'UAH')).toEqual([])
  })
})

describe('currencyChoices', () => {
  const base = { main: 'RON', recent: ['RON', 'UAH'], account: 'UAH', favorites: ['UAH', 'USD', 'EUR'], active: 'RON' }

  test('main first, then recent, the account’s own and favourites — no repeats', () => {
    expect(currencyChoices(base)).toEqual(['RON', 'UAH', 'USD', 'EUR'])
  })

  test('caps the list, and keeps a currency picked through “Інша…” visible right after the main one', () => {
    const many = { ...base, favorites: ['USD', 'EUR', 'GBP', 'CHF', 'PLN'] }
    expect(currencyChoices({ ...many, active: 'JPY' })).toEqual(['RON', 'JPY', 'UAH', 'USD', 'EUR', 'GBP'])
    // Already shown: stays where it is, so tapping a chip never moves it.
    expect(currencyChoices({ ...many, active: 'EUR' })).toEqual(['RON', 'UAH', 'USD', 'EUR', 'GBP', 'CHF'])
  })
})

describe('budgetAmountIn', () => {
  test('is as set in its own currency, converted (to cents) once the category has moved to another', () => {
    expect(budgetAmountIn({ amount: 8000, currency: 'UAH' }, 'UAH', convert)).toBe(8000)
    expect(budgetAmountIn({ amount: 8000, currency: 'UAH' }, 'PLN', convert)).toBe(780.49)
  })
})
