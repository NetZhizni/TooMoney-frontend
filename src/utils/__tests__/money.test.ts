import { describe, expect, test } from 'vitest'
import { currencyFractionDigits, isValidAmount, MAX_AMOUNT, roundMoney, storedFractionDigits } from '../money'
import { safeText } from '../csv'

describe('roundMoney', () => {
  test('rounds the decimal figure, not the binary one', () => {
    expect(roundMoney(1.005)).toBe(1.01)
    expect(roundMoney(2.675)).toBe(2.68)
    expect(roundMoney(-1.005)).toBe(-1.01)
    expect(roundMoney(0.1 + 0.2)).toBe(0.3)
  })

  test('takes a currency for the decimals its amounts are stored with', () => {
    expect(roundMoney(81.6, 'JPY')).toBe(82)
    expect(roundMoney(1.2345, 'UAH')).toBe(1.23)
    expect(roundMoney(1.2345, 'KWD')).toBe(1.23) // the server keeps cents at most
    expect(roundMoney(1.2345, 3)).toBe(1.235)
  })

  test('never returns -0', () => {
    expect(Object.is(roundMoney(-2.8e-17), 0)).toBe(true)
    expect(Object.is(roundMoney(-0.004), 0)).toBe(true)
  })

  test('handles amounts written with an exponent', () => {
    expect(roundMoney(1e-7)).toBe(0)
    expect(roundMoney(1.5e21)).toBe(1.5e21)
  })
})

describe('isValidAmount', () => {
  test('a finite number within what the server stores', () => {
    expect(isValidAmount(0)).toBe(true)
    expect(isValidAmount(-12.5)).toBe(true)
    expect(isValidAmount(MAX_AMOUNT - 0.01)).toBe(true)
  })

  test('not Infinity (a division by zero), NaN, or past the server’s numeric(14,2)', () => {
    expect(isValidAmount(Infinity)).toBe(false)
    expect(isValidAmount(-Infinity)).toBe(false)
    expect(isValidAmount(NaN)).toBe(false)
    expect(isValidAmount(MAX_AMOUNT)).toBe(false)
    expect(isValidAmount(-MAX_AMOUNT)).toBe(false)
  })
})

describe('fraction digits', () => {
  test('each currency’s own, cents at most when stored', () => {
    expect(currencyFractionDigits('USD')).toBe(2)
    expect(currencyFractionDigits('JPY')).toBe(0)
    expect(currencyFractionDigits('KWD')).toBe(3)
    expect(storedFractionDigits('KWD')).toBe(2)
    expect(storedFractionDigits('JPY')).toBe(0)
  })

  test('a code Intl doesn’t know gets cents', () => {
    expect(currencyFractionDigits('NOT-A-CODE')).toBe(2)
  })
})

describe('safeText (CSV)', () => {
  test('a value a spreadsheet would run as a formula is kept as text', () => {
    expect(safeText('=HYPERLINK("http://evil","x")')).toBe('\'=HYPERLINK("http://evil","x")')
    expect(safeText('+1')).toBe("'+1")
    expect(safeText('-2')).toBe("'-2")
    expect(safeText('@SUM(A1)')).toBe("'@SUM(A1)")
    expect(safeText('\tx')).toBe("'\tx")
  })

  test('anything else is left alone', () => {
    expect(safeText('Groceries')).toBe('Groceries')
    expect(safeText('a=b')).toBe('a=b')
    expect(safeText('')).toBe('')
  })
})
