import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CurrencyDisplayStyle, NumberFormatStyle } from '../format'

// utils/format.ts pulls in the http client and the locale module, which touch
// `window` on import — stub them, as the other format-dependent tests do.
vi.mock('../../api/http', () => ({ default: { patch: vi.fn() } }))
vi.mock('../../i18n/locale', async () => ({ locale: (await import('vue')).ref('uk'), BCP47: { uk: 'uk-UA', en: 'en-US' } }))

const { locale } = await import('../../i18n/locale')
const format = await import('../format')

afterEach(() => {
  locale.value = 'uk'
})

// What format.ts did before it cached its formatters: a fresh one per call.
// Every cached call must keep returning exactly these strings.
const NativeNumberFormat = Intl.NumberFormat
const NativeDateTimeFormat = Intl.DateTimeFormat

function uncachedMoney(amount: number, currency: string, tag: string, currencyDisplay: CurrencyDisplayStyle, signed = false): string {
  return new NativeNumberFormat(tag, {
    style: 'currency',
    currency,
    currencyDisplay,
    signDisplay: signed ? 'exceptZero' : 'auto',
    maximumFractionDigits: 2,
    trailingZeroDisplay: 'stripIfInteger',
  }).format(amount)
}

function uncachedCurrencyText(currency: string, tag: string, currencyDisplay: CurrencyDisplayStyle): string {
  const parts = new NativeNumberFormat(tag, { style: 'currency', currency, currencyDisplay }).formatToParts(0)
  return parts.find((p) => p.type === 'currency')?.value ?? currency
}

const CURRENCIES = ['UAH', 'USD', 'EUR', 'PLN', 'GBP', 'JPY']
const AMOUNTS = [0, 5, -81.6, 1234.5, 15612, -1234567.891]
const DISPLAYS: CurrencyDisplayStyle[] = ['symbol', 'narrowSymbol', 'code', 'name']
const STYLE_TAGS: Array<[NumberFormatStyle, string]> = [
  ['uk', 'uk-UA'],
  ['us', 'en-US'],
  ['eu', 'de-DE'],
]

describe('formatMoney', () => {
  it('matches a fresh Intl.NumberFormat for every currency, sign and currency display', () => {
    // Twice: the first pass builds each formatter, the second reads it back from the cache.
    for (let pass = 0; pass < 2; pass++) {
      for (const currency of CURRENCIES) {
        for (const amount of AMOUNTS) {
          for (const signed of [false, true]) {
            const byDefault = uncachedMoney(amount, currency, 'uk-UA', 'narrowSymbol', signed)
            expect(format.formatMoney(amount, currency, { signed })).toBe(byDefault)
            expect(format.formatMoney(amount, currency, { signed, currencyDisplay: null })).toBe(byDefault)
            for (const display of DISPLAYS) {
              expect(format.formatMoney(amount, currency, { signed, currencyDisplay: display })).toBe(
                uncachedMoney(amount, currency, 'uk-UA', display, signed),
              )
            }
          }
        }
      }
    }
  })

  it('uses the number format it is asked for, as the Settings preview does', () => {
    for (let pass = 0; pass < 2; pass++) {
      for (const [style, tag] of STYLE_TAGS) {
        for (const currency of CURRENCIES) {
          for (const amount of AMOUNTS) {
            for (const signed of [false, true]) {
              for (const display of DISPLAYS) {
                expect(format.formatMoneyAs(amount, currency, style, { signed, currencyDisplay: display })).toBe(
                  uncachedMoney(amount, currency, tag, display, signed),
                )
              }
            }
          }
        }
      }
    }
  })

  it('follows a language switch and back', () => {
    expect(format.formatMoney(-1234.5, 'USD', { signed: true })).toBe(uncachedMoney(-1234.5, 'USD', 'uk-UA', 'narrowSymbol', true))
    locale.value = 'en'
    expect(format.formatMoney(-1234.5, 'USD', { signed: true })).toBe(uncachedMoney(-1234.5, 'USD', 'en-US', 'narrowSymbol', true))
    expect(format.formatMoneyAs(15612, 'UAH', 'auto', { currencyDisplay: 'name' })).toBe(uncachedMoney(15612, 'UAH', 'en-US', 'name'))
    // A setting that names its own locale doesn't follow the language.
    expect(format.formatMoneyAs(15612, 'UAH', 'eu')).toBe(uncachedMoney(15612, 'UAH', 'de-DE', 'narrowSymbol'))
    locale.value = 'uk'
    expect(format.formatMoney(-1234.5, 'USD', { signed: true })).toBe(uncachedMoney(-1234.5, 'USD', 'uk-UA', 'narrowSymbol', true))
    expect(format.formatMoneyAs(15612, 'UAH', 'auto', { currencyDisplay: 'name' })).toBe(uncachedMoney(15612, 'UAH', 'uk-UA', 'name'))
  })

  it('builds one formatter per locale and options, then reuses it', () => {
    const constructed = vi.spyOn(Intl, 'NumberFormat')
    try {
      // Currencies no other test formats, so none of them is cached yet.
      for (let i = 0; i < 50; i++) {
        for (const currency of ['CHF', 'SEK', 'NOK']) format.formatMoney(i * 10.5, currency)
      }
      expect(constructed).toHaveBeenCalledTimes(3)
      format.formatMoney(1, 'CHF', { signed: true })
      format.formatMoney(1, 'CHF', { currencyDisplay: 'code' })
      format.formatMoneyAs(1, 'CHF', 'us')
      expect(constructed).toHaveBeenCalledTimes(6)
    } finally {
      constructed.mockRestore()
    }
  })

  it('caches nothing for a currency code Intl rejects', () => {
    expect(() => format.formatMoney(1, 'NOT-A-CODE')).toThrow(RangeError)
    expect(() => format.formatMoney(1, 'NOT-A-CODE')).toThrow(RangeError)
  })
})

describe('currencyDisplayText', () => {
  it('matches the currency part of a fresh Intl.NumberFormat', () => {
    for (let pass = 0; pass < 2; pass++) {
      for (const currency of CURRENCIES) {
        expect(format.currencyDisplayText(currency)).toBe(uncachedCurrencyText(currency, 'uk-UA', 'narrowSymbol'))
        for (const display of DISPLAYS) {
          expect(format.currencyDisplayText(currency, { currencyDisplay: display })).toBe(uncachedCurrencyText(currency, 'uk-UA', display))
        }
      }
    }
  })
})

describe('date labels', () => {
  const monthDates = Array.from({ length: 12 }, (_, i) => new Date(2020, i, 1))
  const weekdayDates = Array.from({ length: 7 }, (_, i) => new Date(2020, 0, 5 + i))
  const undotted = (s: string) => {
    const raw = s.replace('.', '')
    return raw.charAt(0).toUpperCase() + raw.slice(1)
  }

  it('match a fresh Intl.DateTimeFormat, across a language switch and back', () => {
    const thisYear = new Date(new Date().getFullYear(), 9, 31)
    const lastYear = new Date(new Date().getFullYear() - 1, 9, 31)
    const steps: Array<['uk' | 'en', string]> = [
      ['uk', 'uk-UA'],
      ['en', 'en-US'],
      ['uk', 'uk-UA'],
    ]
    for (const [loc, tag] of steps) {
      locale.value = loc
      const fmt = (options: Intl.DateTimeFormatOptions, d: Date) => new NativeDateTimeFormat(tag, options).format(d)
      expect([...format.MONTHS]).toEqual(monthDates.map((d) => fmt({ month: 'long' }, d)))
      expect([...format.MONTHS_SHORT]).toEqual(monthDates.map((d) => undotted(fmt({ month: 'short' }, d))))
      expect([...format.MONTHS_GENITIVE]).toEqual(
        monthDates.map((d) => new NativeDateTimeFormat(tag, { day: 'numeric', month: 'long' }).formatToParts(d).find((p) => p.type === 'month')!.value),
      )
      expect([...format.WEEKDAYS]).toEqual(weekdayDates.map((d) => fmt({ weekday: 'long' }, d)))
      expect([...format.WEEKDAYS_SHORT]).toEqual(weekdayDates.map((d) => undotted(fmt({ weekday: 'short' }, d))))
      expect(format.dayMonthShort(thisYear)).toBe(fmt({ day: 'numeric', month: 'short' }, thisYear))
      expect(format.dayMonthShort(lastYear.getTime())).toBe(fmt({ day: 'numeric', month: 'short', year: 'numeric' }, lastYear))
    }
  })
})

describe('saved format settings', () => {
  it('apply after the reload that saving them triggers', async () => {
    const saved = new Map([
      ['toomoney:numberFormat', 'us'],
      ['toomoney:currencyDisplay', 'code'],
    ])
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => saved.set(key, value),
      removeItem: (key: string) => saved.delete(key),
    })
    try {
      // A fresh module load stands in for the page reload.
      vi.resetModules()
      const reloaded = await import('../format')
      expect(reloaded.getNumberFormatSetting()).toBe('us')
      expect(reloaded.formatMoney(-81.6, 'UAH', { signed: true })).toBe(uncachedMoney(-81.6, 'UAH', 'en-US', 'code', true))
      expect(reloaded.formatMoney(1234.5, 'EUR', { currencyDisplay: 'name' })).toBe(uncachedMoney(1234.5, 'EUR', 'en-US', 'name'))
      expect(reloaded.currencyDisplayText('UAH')).toBe(uncachedCurrencyText('UAH', 'en-US', 'code'))
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
