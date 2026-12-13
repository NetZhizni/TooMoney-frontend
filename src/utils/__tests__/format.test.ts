import { afterEach, describe, expect, it, vi } from 'vitest'
import { computed } from 'vue'
import type { CurrencyDisplayStyle, NumberFormatStyle } from '../format'

// utils/format.ts pulls in the http client and the locale module, which touch
// `window` on import — stub them, as the other format-dependent tests do.
vi.mock('../../api/http', () => ({ default: { patch: vi.fn(async () => ({})) } }))
vi.mock('../../i18n/locale', async () => ({ locale: (await import('vue')).ref('uk'), BCP47: { uk: 'uk-UA', en: 'en-US' } }))

const { locale } = await import('../../i18n/locale')
const { default: http } = await import('../../api/http')
const format = await import('../format')

/** A Map-backed localStorage (Node has none), for the tests that read or write saved settings. */
function stubStorage(saved: Map<string, string>) {
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => saved.set(key, value),
    removeItem: (key: string) => saved.delete(key),
  })
}

afterEach(() => {
  locale.value = 'uk'
})

// What format.ts did before it cached its formatters: a fresh one per call,
// with each currency's own number of decimals (none for JPY). Every cached
// call must keep returning exactly these strings.
const NativeNumberFormat = Intl.NumberFormat
const NativeDateTimeFormat = Intl.DateTimeFormat

function uncachedMoney(amount: number, currency: string, tag: string, currencyDisplay: CurrencyDisplayStyle, signed = false): string {
  return new NativeNumberFormat(tag, {
    style: 'currency',
    currency,
    currencyDisplay,
    signDisplay: signed ? 'exceptZero' : 'auto',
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
      // One formatter each, plus one lookup of each currency's decimals (utils/money.ts).
      expect(constructed).toHaveBeenCalledTimes(6)
      format.formatMoney(1, 'CHF', { signed: true })
      format.formatMoney(1, 'CHF', { currencyDisplay: 'code' })
      format.formatMoneyAs(1, 'CHF', 'us')
      expect(constructed).toHaveBeenCalledTimes(9)
    } finally {
      constructed.mockRestore()
    }
  })

  it('shows the number and the code for a currency code Intl rejects, rather than throwing', () => {
    expect(format.formatMoney(1, 'NOT-A-CODE')).toBe('1 NOT-A-CODE')
    expect(format.formatMoney(-2.5, 'XX', { signed: true })).toBe('-2,5 XX')
  })

  it('rounds on the decimal figure, in the currency’s own decimals, and never shows -0', () => {
    expect(format.formatMoneyAs(1.005, 'USD', 'us')).toBe('$1.01')
    expect(format.formatMoneyAs(-2.8e-17, 'USD', 'us')).toBe('$0')
    expect(format.formatMoneyAs(81.6, 'JPY', 'us')).toBe('¥82')
    expect(format.formatMoneyAs(1.2345, 'KWD', 'us', { currencyDisplay: 'code' })).toBe(uncachedMoney(1.235, 'KWD', 'en-US', 'code'))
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

describe('rates', () => {
  const nbsp = ' '

  it('rateUnit is the fewest of 1, 10, 100, … that bring a rate to at least 1', () => {
    expect(format.rateUnit(47.12)).toBe(1)
    expect(format.rateUnit(1)).toBe(1)
    expect(format.rateUnit(0.27)).toBe(10)
    expect(format.rateUnit(0.1)).toBe(10)
    expect(format.rateUnit(0.0016)).toBe(1000)
    expect(format.rateUnit(0.0000625)).toBe(100000)
  })

  it('formatRate quotes per `unit`, grouped like any number', () => {
    const symbol = (currency: string) => uncachedCurrencyText(currency, 'uk-UA', 'narrowSymbol')
    const thousand = new NativeNumberFormat('uk-UA').format(1000)
    expect(format.formatRate(46.66667, 'EUR', 'UAH')).toBe(`1${nbsp}${symbol('EUR')} = 46,6667${nbsp}${symbol('UAH')}`)
    expect(format.formatRate(0.0016123, 'VND', 'UAH', 1000)).toBe(`${thousand}${nbsp}${symbol('VND')} = 1,6123${nbsp}${symbol('UAH')}`)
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

describe('format settings', () => {
  afterEach(() => {
    format.setNumberFormatSetting('auto')
    format.setCurrencyDisplaySetting('narrowSymbol')
    format.setDateFormatSetting('iso')
    vi.unstubAllGlobals()
    vi.mocked(http.patch).mockClear()
  })

  it('apply live, with no page reload, and are saved and mirrored to the backend', () => {
    const reload = vi.fn()
    vi.stubGlobal('location', { reload })
    const saved = new Map<string, string>()
    stubStorage(saved)
    // Computeds stand in for any render that formats an amount or a date.
    const amount = computed(() => format.formatMoney(-1234.5, 'EUR', { signed: true }))
    const symbol = computed(() => format.currencyDisplayText('EUR'))
    const date = computed(() => format.formatDate(new Date(2026, 3, 5)))
    expect(amount.value).toBe(uncachedMoney(-1234.5, 'EUR', 'uk-UA', 'narrowSymbol', true))
    expect(date.value).toBe('2026-04-05')

    format.setNumberFormatSetting('us')
    expect(amount.value).toBe(uncachedMoney(-1234.5, 'EUR', 'en-US', 'narrowSymbol', true))
    format.setCurrencyDisplaySetting('code')
    expect(amount.value).toBe(uncachedMoney(-1234.5, 'EUR', 'en-US', 'code', true))
    expect(symbol.value).toBe(uncachedCurrencyText('EUR', 'en-US', 'code'))
    format.setDateFormatSetting('dmy')
    expect(date.value).toBe('05.04.2026')

    expect(reload).not.toHaveBeenCalled()
    expect(format.getNumberFormatSetting()).toBe('us')
    expect([...saved]).toEqual([
      ['toomoney:numberFormat', 'us'],
      ['toomoney:currencyDisplay', 'code'],
      ['toomoney:dateFormat', 'dmy'],
    ])
    expect(http.patch).toHaveBeenCalledWith('/settings', { numberFormat: 'us' })
    expect(http.patch).toHaveBeenCalledWith('/settings', { currencyDisplay: 'code' })
    expect(http.patch).toHaveBeenCalledWith('/settings', { dateFormat: 'dmy' })
  })

  it("follows a language switch under 'auto'", () => {
    const amount = computed(() => format.formatMoney(1234.5, 'USD'))
    expect(amount.value).toBe(uncachedMoney(1234.5, 'USD', 'uk-UA', 'narrowSymbol'))
    locale.value = 'en'
    expect(amount.value).toBe(uncachedMoney(1234.5, 'USD', 'en-US', 'narrowSymbol'))
  })

  it('changes formatSettingsKey with each setting and the language', () => {
    const keys = new Set([format.formatSettingsKey()])
    format.setNumberFormatSetting('eu')
    keys.add(format.formatSettingsKey())
    format.setCurrencyDisplaySetting('name')
    keys.add(format.formatSettingsKey())
    format.setDateFormatSetting('mdy')
    keys.add(format.formatSettingsKey())
    locale.value = 'en'
    keys.add(format.formatSettingsKey())
    expect(keys.size).toBe(5)
  })

  it("adopts the profile's settings from the backend live, only where this device has none saved", () => {
    const saved = new Map([['toomoney:dateFormat', 'iso-by-hand']])
    stubStorage(saved)
    const amount = computed(() => format.formatMoney(1234.5, 'EUR'))
    format.seedFormatSettingsFromBackend({ numberFormat: 'eu', dateFormat: 'dmy', currencyDisplay: 'code' })
    expect(amount.value).toBe(uncachedMoney(1234.5, 'EUR', 'de-DE', 'code'))
    expect(saved.get('toomoney:numberFormat')).toBe('eu')
    // A key this device already has is its own choice, and wins.
    expect(format.getDateFormatSetting()).toBe('iso')
    expect(saved.get('toomoney:dateFormat')).toBe('iso-by-hand')
  })
})

describe('saved format settings', () => {
  it('are read when the app loads', async () => {
    stubStorage(
      new Map([
        ['toomoney:numberFormat', 'us'],
        ['toomoney:currencyDisplay', 'code'],
      ]),
    )
    try {
      // A fresh module load stands in for opening the app.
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

describe('dates in words', () => {
  it('fullDateLabel follows the language, Intl doing the grammar', () => {
    const day = new Date(2026, 11, 12)
    locale.value = 'en'
    expect(format.fullDateLabel(day)).toBe('Saturday, December 12, 2026')
    locale.value = 'uk'
    expect(format.fullDateLabel(day)).toBe(new NativeDateTimeFormat('uk-UA', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(day).replace(/^./, (c) => c.toUpperCase()))
  })

  it('relativeTime is worded by Intl, and a moment ahead reads as now', () => {
    const now = new Date(2026, 11, 12, 12).getTime()
    locale.value = 'en'
    expect(format.relativeTime(now - 2 * 3600_000, now)).toBe('2 hours ago')
    expect(format.relativeTime(now - 26 * 3600_000, now)).toBe('yesterday')
    expect(format.relativeTime(now + 60_000, now)).toBe('now')
  })
})
