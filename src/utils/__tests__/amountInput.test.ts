import { describe, expect, it } from 'vitest'
import { amountToTyped, canTypeDecimal, fitTyped, MAX_TYPED_LENGTH, parseTyped, typeDecimal, typeDigit } from '../amountInput'

function typeKeys(keys: string, fractionDigits: number): string {
  let text = ''
  for (const key of keys) text = key === ',' ? typeDecimal(text, fractionDigits) : typeDigit(text, key, fractionDigits)
  return text
}

describe('typing an amount', () => {
  it('stops at the cents of a currency that has them', () => {
    expect(typeKeys('0,1888', 2)).toBe('0,18')
    expect(typeKeys('12,5', 2)).toBe('12,5')
  })

  it('takes no comma, and so no fraction, for a currency without one', () => {
    expect(canTypeDecimal('12', 0)).toBe(false)
    expect(typeKeys('12,34', 0)).toBe('1234')
  })

  it('takes one comma only, and starts a bare one from 0', () => {
    expect(typeKeys(',5', 2)).toBe('0,5')
    expect(typeKeys('1,,2', 2)).toBe('1,2')
    expect(canTypeDecimal('1,2', 2)).toBe(false)
  })

  it('replaces a lone 0 rather than putting a digit after it', () => {
    expect(typeKeys('05', 2)).toBe('5')
    expect(typeKeys('0,05', 2)).toBe('0,05')
  })

  it('stops at the longest number the keypad shows', () => {
    expect(typeKeys('1234567890123', 2)).toHaveLength(MAX_TYPED_LENGTH)
  })

  it('reads the typed text as a number', () => {
    expect(parseTyped('')).toBe(0)
    expect(parseTyped('0,')).toBe(0)
    expect(parseTyped('1250,5')).toBe(1250.5)
  })
})

describe('amountToTyped', () => {
  it('rounds to the digits the currency keeps', () => {
    expect(amountToTyped(10 / 3, 2)).toBe('3,33')
    expect(amountToTyped(1.005, 2)).toBe('1,01')
    expect(amountToTyped(1234.5, 0)).toBe('1235')
    expect(amountToTyped(-0.001, 2)).toBe('0')
  })
})

describe('fitTyped', () => {
  it('keeps text that already fits as typed', () => {
    expect(fitTyped('12', 0)).toBe('12')
    expect(fitTyped('12,', 2)).toBe('12,')
    expect(fitTyped('12,50', 2)).toBe('12,50')
  })

  it('rounds a fraction longer than the new currency keeps', () => {
    expect(fitTyped('12,5', 0)).toBe('13')
    expect(fitTyped('12,49', 0)).toBe('12')
    expect(fitTyped('0,125', 2)).toBe('0,13')
  })

  it('drops a trailing comma for a currency without a fraction', () => {
    expect(fitTyped('12,', 0)).toBe('12')
    expect(fitTyped('0,', 0)).toBe('0')
  })
})
