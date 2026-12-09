import { describe, expect, it } from 'vitest'
import { settlePayment, type PaymentInput } from '../receiptPayment'

const base: PaymentInput = { accountCurrency: 'USD', receiptCurrency: 'RON', total: 350, legs: [], paid: null, marketRate: null, cost: null }

describe('settlePayment', () => {
  it('change in two currencies: one at the deal’s rate, one at its own worth', () => {
    const result = settlePayment({
      ...base,
      paid: 100,
      legs: [
        { direction: 'out', currency: 'RON', amount: 20, worth: null },
        { direction: 'out', currency: 'EUR', amount: 5, worth: 5.4 },
      ],
    })
    expect(result.rate).toBeCloseTo(94.6 / 370, 10)
    expect(result.worths).toEqual([5.11, 5.4])
    expect(result.cost).toBe(89.49)
    // The purchase and the change add back up to what was handed over.
    expect(result.cost! + 5.11 + 5.4).toBeCloseTo(100, 10)
    expect(result.invalid).toBe(false)
  })

  it('one change in the receipt’s currency — the taxi: 200 lei, 50 € handed over, 50 lei back', () => {
    const result = settlePayment({ ...base, accountCurrency: 'EUR', total: 200, paid: 50, legs: [{ direction: 'out', currency: 'RON', amount: 50, worth: null }] })
    expect(result.rate).toBe(0.2)
    expect(result.worths).toEqual([10])
    expect(result.cost).toBe(40)
  })

  it('change back in the paying account’s own currency is just its amount', () => {
    const result = settlePayment({ ...base, total: 350, paid: 100, legs: [{ direction: 'out', currency: 'USD', amount: 10, worth: null }] })
    expect(result.worths).toEqual([10])
    expect(result.cost).toBe(90)
  })

  it('store bonuses in the account’s own currency: the card charged the rest', () => {
    const result = settlePayment({ ...base, accountCurrency: 'UAH', receiptCurrency: 'UAH', total: 500, cost: 500, legs: [{ direction: 'in', currency: 'UAH', amount: 50, worth: null }] })
    expect(result.paid).toBe(450)
    expect(result.cost).toBe(500)
    expect(result.rate).toBeNull()
  })

  it('bonuses on a card in another currency raise what the purchase cost', () => {
    const result = settlePayment({ ...base, accountCurrency: 'UAH', total: 100, paid: 900, legs: [{ direction: 'in', currency: 'UAH', amount: 50, worth: null }] })
    expect(result.rate).toBe(9.5)
    expect(result.cost).toBe(950)
  })

  it('estimates at the day’s rate until the outflow is known', () => {
    const result = settlePayment({ ...base, accountCurrency: 'EUR', total: 200, marketRate: 0.2, legs: [{ direction: 'out', currency: 'RON', amount: 50, worth: null }] })
    expect(result.cost).toBe(40)
    expect(result.worths).toEqual([10])
    expect(result.paid).toBe(50)
  })

  it('leaves P open while a leg’s worth is unknown, and C with it once P is entered', () => {
    const legs = [{ direction: 'out' as const, currency: 'EUR', amount: 5, worth: null }]
    expect(settlePayment({ ...base, marketRate: 0.25, legs })).toMatchObject({ cost: 87.5, paid: null })
    expect(settlePayment({ ...base, paid: 100, legs })).toMatchObject({ cost: null, paid: 100, invalid: false })
  })

  it('flags change worth more than was handed over', () => {
    const result = settlePayment({ ...base, paid: 10, legs: [{ direction: 'out', currency: 'EUR', amount: 20, worth: 21 }] })
    expect(result).toMatchObject({ cost: null, invalid: true })
  })

  it('flags parts paid elsewhere worth more than the purchase', () => {
    const result = settlePayment({ ...base, accountCurrency: 'UAH', receiptCurrency: 'UAH', cost: 100, legs: [{ direction: 'in', currency: 'UAH', amount: 150, worth: null }] })
    expect(result).toMatchObject({ paid: -50, invalid: true })
  })

  it('without legs, P is C', () => {
    expect(settlePayment({ ...base, paid: 1113.55, total: 120.23, accountCurrency: 'UAH' })).toMatchObject({ cost: 1113.55, paid: 1113.55 })
  })
})
