import { describe, expect, it, vi } from 'vitest'

// utils/transferAnalytics.ts's label needs i18n, which reaches for the browser (api/http -> window).
vi.mock('../../i18n', () => ({ t: (key: string) => key }))

import { exchangeGain, exchangeLeg, exchangeOf, exchangeShape, inEntryOrder, splitExchange, transferSides, worthIn, type SplitLeg } from '../exchange'
import type { Receipt, Transaction } from '../../types/models'

function transfer(overrides: Partial<Transaction>): Transaction {
  return {
    id: 'x',
    ownerId: 'u',
    participantIds: ['u'],
    type: 'transfer',
    date: 0,
    accountId: 'usd',
    toAccountId: 'eur',
    amount: 500,
    currency: 'USD',
    toAmount: 466.93,
    toCurrency: 'EUR',
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  }
}
const receipt = (overrides: Partial<Receipt>) => ({ id: 'r', total: null, chargedAmount: null, ...overrides }) as Receipt

// The day's rates, units per dollar.
const PER_USD: Record<string, number> = { USD: 1, EUR: 0.93236428, UAH: 44.96782826 }
const rateOf = (from: string, to: string) => (PER_USD[from] && PER_USD[to] ? PER_USD[to] / PER_USD[from] : null)
const leg = (amount: number, currency: string, overrides: Partial<SplitLeg> = {}): SplitLeg => ({ amount, currency, rate: rateOf(currency, 'EUR'), entered: null, ...overrides })
const sum = (values: (number | null)[]) => Math.round(values.reduce<number>((s, v) => s + (v ?? 0), 0) * 100) / 100

describe('exchangeShape', () => {
  it('takes several given for one received, and one given for several', () => {
    expect(exchangeShape([transfer({}), transfer({ accountId: 'uah' })])).toEqual({ sharedId: 'eur', direction: 'in' })
    expect(exchangeShape([transfer({}), transfer({ toAccountId: 'uah' })])).toEqual({ sharedId: 'usd', direction: 'out' })
    expect(exchangeShape([transfer({})])).toEqual({ sharedId: 'eur', direction: 'in' })
  })

  it('is null for anything else', () => {
    expect(exchangeShape([])).toBeNull()
    expect(exchangeShape([transfer({}), transfer({ accountId: 'uah', toAccountId: 'pln' })])).toBeNull()
    expect(exchangeShape([transfer({}), transfer({ accountId: 'eur', toAccountId: 'usd' })])).toBeNull()
    expect(exchangeShape([transfer({}), transfer({ type: 'expense', toAccountId: undefined })])).toBeNull()
    expect(exchangeShape([transfer({ participantIds: ['u', 'v'] })])).toBeNull()
  })

  it('leaves a receipt with only its change left a receipt', () => {
    expect(exchangeOf(receipt({ total: 350 }), [transfer({})])).toBeNull()
    expect(exchangeOf(receipt({ chargedAmount: 80 }), [transfer({})])).toBeNull()
    expect(exchangeOf(receipt({}), [transfer({})])).not.toBeNull()
  })
})

describe('inEntryOrder', () => {
  it('goes by creation, then by id', () => {
    const list = [transfer({ id: 'c', createdAt: 2 }), transfer({ id: 'b', createdAt: 1 }), transfer({ id: 'a', createdAt: 2 })]
    expect(inEntryOrder(list).map((t) => t.id)).toEqual(['b', 'a', 'c'])
  })
})

describe('exchangeLeg', () => {
  it('reads the leg’s own account and amount, and its share, either way round', () => {
    expect(exchangeLeg(transfer({}), 'in')).toEqual({ accountId: 'usd', amount: 500, share: 466.93 })
    expect(exchangeLeg(transfer({}), 'out')).toEqual({ accountId: 'eur', amount: 466.93, share: 500 })
    expect(exchangeLeg(transfer({ toAmount: undefined }), 'in').share).toBe(500)
  })
})

describe('transferSides', () => {
  const eur = { accountId: 'eur', currency: 'EUR' }

  it('writes a leg as a transfer that reads back the same, either way round', () => {
    const usd = { accountId: 'usd', currency: 'USD', amount: 500 }
    for (const direction of ['in', 'out'] as const) {
      const sides = transferSides(direction, eur, usd, 466.93)
      expect(exchangeLeg(transfer(sides), direction)).toEqual({ accountId: 'usd', amount: 500, share: 466.93 })
    }
    expect(transferSides('in', eur, usd, 466.93)).toMatchObject({ accountId: 'usd', toAccountId: 'eur', amount: 500, toAmount: 466.93, toCurrency: 'EUR' })
    expect(transferSides('out', eur, usd, 466.93)).toMatchObject({ accountId: 'eur', toAccountId: 'usd', amount: 466.93, toAmount: 500, toCurrency: 'USD' })
  })

  it('has no second amount within one currency', () => {
    const card = { accountId: 'card', currency: 'EUR', amount: 100 }
    expect(transferSides('in', eur, card, 100)).toMatchObject({ amount: 100, toAmount: undefined, toCurrency: null })
  })
})

describe('splitExchange', () => {
  const given = [leg(500, 'USD'), leg(3000, 'UAH'), leg(1000, 'UAH')]

  it('divides what was received at the day’s rate, to the cent', () => {
    const { shares, problem } = splitExchange(550, 'EUR', given)
    expect(problem).toBeNull()
    expect(shares).toEqual([466.93, 62.3, 20.77])
    expect(sum(shares)).toBe(550)
  })

  it('keeps a corrected share and divides the rest', () => {
    const { shares, problem } = splitExchange(550, 'EUR', [leg(500, 'USD', { entered: 460 }), given[1], given[2]])
    expect(problem).toBeNull()
    expect(shares[0]).toBe(460)
    expect(sum(shares)).toBe(550)
    expect(shares[1]! / shares[2]!).toBeCloseTo(3000 / 1000, 2)
  })

  it('counts a leg in the received currency at its own amount', () => {
    expect(splitExchange(570, 'EUR', [leg(100, 'EUR'), leg(500, 'USD')])).toEqual({ shares: [100, 470], problem: null })
  })

  it('reproduces saved shares from the deal’s own rates, and scales them with the total', () => {
    const saved = [460, 67.51, 22.49]
    const legs = given.map((l, i) => ({ ...l, rate: saved[i] / l.amount }))
    expect(splitExchange(550, 'EUR', legs).shares).toEqual(saved)
    expect(splitExchange(1100, 'EUR', legs).shares).toEqual(saved.map((s) => s * 2))
  })

  it('needs no rate for one leg, or for legs in one currency', () => {
    expect(splitExchange(50, 'EUR', [leg(100, 'XXX', { rate: null })])).toEqual({ shares: [50], problem: null })
    expect(splitExchange(90, 'EUR', [leg(100, 'XXX', { rate: null }), leg(200, 'XXX', { rate: null })])).toEqual({ shares: [30, 60], problem: null })
  })

  it('says so when it can’t be divided', () => {
    expect(splitExchange(90, 'EUR', [leg(100, 'XXX', { rate: null }), leg(200, 'USD')]).problem).toBe('noRate')
    expect(splitExchange(550, 'EUR', [leg(500, 'USD', { entered: 550 }), given[1]]).problem).toBe('mismatch')
    expect(splitExchange(2950, 'UAH', [leg(1000, 'UAH'), leg(2000, 'UAH')]).problem).toBe('mismatch')
    expect(splitExchange(0.01, 'EUR', given).problem).toBe('mismatch')
  })

  it('divides whole yen, and no finer than the server keeps', () => {
    expect(sum(splitExchange(1000, 'JPY', given).shares)).toBe(1000)
    expect(splitExchange(1000, 'JPY', given).shares.every((s) => Number.isInteger(s))).toBe(true)
    expect(splitExchange(10, 'KWD', given).shares.every((s) => Math.round(s! * 100) / 100 === s)).toBe(true)
  })
})

describe('exchangeGain', () => {
  const given = [{ amount: 500, currency: 'USD' }, { amount: 4000, currency: 'UAH' }]

  it('is what was received against the day’s rate', () => {
    expect(worthIn(given, 'EUR', rateOf)).toBeCloseTo(549.12, 2)
    expect(exchangeGain(given, [{ amount: 550, currency: 'EUR' }], 'EUR', rateOf)).toBeCloseTo(0.16, 2)
    expect(exchangeGain([{ amount: 550, currency: 'EUR' }], given, 'EUR', rateOf)).toBeCloseTo(-0.16, 2)
  })

  it('is null without a rate, a received amount, or a second currency', () => {
    expect(exchangeGain([{ amount: 1, currency: 'XXX' }], [{ amount: 1, currency: 'EUR' }], 'EUR', rateOf)).toBeNull()
    expect(exchangeGain(given, [{ amount: 0, currency: 'EUR' }], 'EUR', rateOf)).toBeNull()
    expect(exchangeGain([{ amount: 5, currency: 'EUR' }], [{ amount: 5, currency: 'EUR' }], 'EUR', rateOf)).toBeNull()
  })
})
