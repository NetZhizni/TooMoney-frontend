// Money arithmetic on plain JS numbers. Amounts are stored as decimal
// figures in binary floating point, so a sum of them carries tails
// (0.30 − 0.10 − 0.20 = −2.8e-17), a "half" can sit just below .5
// (1.005 is 1.00499…), and a product can run past anything the server keeps.
// The helpers here put a figure back on its currency's minor unit and keep
// amounts in the range the server stores. Pure, no Vue or Dexie.

/**
 * Amounts are kept below this, in any currency: the server stores them as
 * numeric(14,2), whose largest value is 999 999 999 999.99.
 */
export const MAX_AMOUNT = 1e12

/** Whether `n` is an amount the server can keep: finite and below MAX_AMOUNT either way. */
export function isValidAmount(n: number): boolean {
  return Number.isFinite(n) && Math.abs(n) < MAX_AMOUNT
}

const fractionDigitsCache = new Map<string, number>()

/** How many digits after the point an amount in `currency` is written with: 2 for most, 0 for JPY, 3 for KWD. */
export function currencyFractionDigits(currency: string): number {
  let digits = fractionDigitsCache.get(currency)
  if (digits === undefined) {
    try {
      digits = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2
    } catch {
      digits = 2 // not a code Intl knows: cents, like most currencies
    }
    fractionDigitsCache.set(currency, digits)
  }
  return digits
}

/** How many of those digits an amount in `currency` is stored with — the server keeps cents at most (see MAX_AMOUNT). */
export function storedFractionDigits(currency: string): number {
  return Math.min(currencyFractionDigits(currency), 2)
}

/**
 * `n` rounded half away from zero to `digits` decimals (a currency code: its
 * stored minor unit, see storedFractionDigits; cents when left out), on the
 * decimal figure rather than the binary one — 1.005 and 3 × 0.335 both come
 * to 1.01 — and never a negative zero, so a balance that sums to nothing
 * reads "0 ₴" and isn't below zero.
 */
export function roundMoney(n: number, digits: number | string = 2): number {
  if (!Number.isFinite(n)) return n
  const places = typeof digits === 'string' ? storedFractionDigits(digits) : digits
  const abs = Math.abs(n)
  const text = String(abs)
  // Shifting the decimal point in the text scales by an exact power of ten,
  // where `abs * 100` would round in binary first. A number that prints in
  // exponent form is either tiny (a float tail) or past MAX_AMOUNT: plain
  // multiplication does for it.
  const scaled = text.includes('e') ? Math.round(abs * 10 ** places) : Math.round(Number(`${text}e${places}`))
  // Same the other way, unless the scaled figure itself prints with an exponent.
  const scaledText = String(scaled)
  const rounded = scaledText.includes('e') ? scaled / 10 ** places : Number(`${scaledText}e-${places}`)
  return n < 0 && rounded !== 0 ? -rounded : rounded
}
