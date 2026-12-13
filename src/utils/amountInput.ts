// The text an amount is typed as on AmountKeypad: digits with a decimal comma
// ("1250,5"), no grouping. Never more digits after the comma than the
// currency's amounts are stored with (money.ts's storedFractionDigits: 2 for
// most, 0 for JPY), so what's shown is what gets saved. Pure, no Vue.

import { roundMoney } from './money'

/** The most characters one number on the keypad may run to, comma included. */
export const MAX_TYPED_LENGTH = 12

/** The number `text` reads as: 0 for nothing typed yet. */
export function parseTyped(text: string): number {
  if (text === '' || text === ',') return 0
  return parseFloat(text.replace(',', '.')) || 0
}

function fractionLength(text: string): number | null {
  const comma = text.indexOf(',')
  return comma === -1 ? null : text.length - comma - 1
}

/** `text` with `digit` typed after it, or unchanged when the number has no room for it: as long as it may be, or all `fractionDigits` taken. */
export function typeDigit(text: string, digit: string, fractionDigits: number): string {
  if (text.length >= MAX_TYPED_LENGTH) return text
  if ((fractionLength(text) ?? -1) >= fractionDigits) return text
  return text === '0' ? digit : text + digit
}

/** Whether a decimal comma can go after `text`: the currency has a fraction, and the number no comma yet. */
export function canTypeDecimal(text: string, fractionDigits: number): boolean {
  return fractionDigits > 0 && !text.includes(',')
}

/** `text` with a decimal comma typed after it ("0," on nothing), or unchanged when it can't take one. */
export function typeDecimal(text: string, fractionDigits: number): string {
  if (!canTypeDecimal(text, fractionDigits)) return text
  return text === '' ? '0,' : `${text},`
}

/** `n` as the keypad shows it, rounded to `fractionDigits`. */
export function amountToTyped(n: number, fractionDigits: number): string {
  return String(roundMoney(n, fractionDigits)).replace('.', ',')
}

/**
 * `text` fitted to a currency with `fractionDigits` (another one was picked
 * while it was being typed): rounded when it has more digits after the comma,
 * and without a comma at all for a currency that has no fraction. Text that
 * already fits is kept as typed, trailing comma or zeros included.
 */
export function fitTyped(text: string, fractionDigits: number): string {
  const fraction = fractionLength(text)
  if (fraction === null) return text
  if (fractionDigits > 0 && fraction <= fractionDigits) return text
  if (fraction === 0) return text.slice(0, -1)
  return amountToTyped(parseTyped(text), fractionDigits)
}
