import { reactive, ref, watch } from 'vue'
import { locale, BCP47 } from '../i18n/locale'
import http from '../api/http'
import { currencyFractionDigits, roundMoney } from './money'

// Day keys live in their own dependency-free module (db/recurring.ts runs
// without the i18n and http modules this one pulls in), and are re-exported
// here for everything else.
export { dateKey, dateFromKey, dateKeyToTimestamp } from './dateKey'

// The BCP-47 tag of the app language. Read through `locale.value` on every
// call (not cached in a variable), so a render or computed that formats
// something also re-runs when the language changes.
function intlLocale(): string {
  return BCP47[locale.value]
}

/**
 * Best-effort mirror of a device-local preference (number/date/currency
 * format below) to the backend — same fire-and-forget PATCH /settings as
 * stores/settings.ts's own `persist()` for baseCurrency/theme, just called
 * from here instead since these three stay plain localStorage settings, not
 * part of that Pinia store (see the comment above each setting's own
 * section for why). Purely so the choice survives a fresh
 * login elsewhere — see `seedFormatSettingsFromBackend` below, which is what
 * actually reads it back; the value THIS device renders with always comes
 * from localStorage, never from this call's (or any network call's) result.
 */
function persistDeviceSetting(patch: Record<string, string>): void {
  void http.patch('/settings', patch).catch((error) => {
    console.warn('[format] settings PATCH failed, will retry on next change', error)
  })
}

// ---------- Intl formatter cache ----------
// Building an Intl formatter costs tens of microseconds (it resolves the
// locale's CLDR data); reusing a built one costs about one, and formatMoney
// runs for every amount on screen. Each formatter is cached under its locale
// plus every option that can differ between calls, so a language switch or a
// different format setting just looks up (or builds) another entry: nothing
// goes stale, so there is nothing to invalidate. The cache stays small (the
// locales and currencies actually used), and a constructor that throws (an
// unknown currency code) caches nothing.

const intlFormatters = new Map<string, Intl.NumberFormat | Intl.DateTimeFormat>()

function cachedFormatter<F extends Intl.NumberFormat | Intl.DateTimeFormat>(key: string, create: () => F): F {
  let formatter = intlFormatters.get(key) as F | undefined
  if (!formatter) {
    formatter = create()
    intlFormatters.set(key, formatter)
  }
  return formatter
}

/** `new Intl.DateTimeFormat(locale, options)`, built once per locale + options. */
function dateTimeFormat(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  let key = `date|${locale}`
  for (const [name, value] of Object.entries(options)) key += `|${name}:${value}`
  return cachedFormatter(key, () => new Intl.DateTimeFormat(locale, options))
}

// ---------- Number format (Settings → "Формат чисел") ----------
// A pure grouping/decimal-separator preference, independent of the app's
// text language (`locale` above) — someone reading the English UI may still
// want "1 234,56" amounts, or vice versa. 'auto' (the default) just follows
// the current `locale`, same as before this setting existed. Persisted in
// localStorage, and applied live like `i18n/locale.ts`'s own setting: each
// of the three settings in this file is a ref that formatMoney/formatDate
// read, so every render or computed that formats something re-runs when one
// changes. Code that formats outside a render (ECharts' formatter callbacks)
// watches `formatSettingsKey()` instead.

export type NumberFormatStyle = 'auto' | 'uk' | 'us' | 'eu'

/** One real BCP-47 locale per style, chosen only for the grouping/decimal punctuation its CLDR data produces — not tied to app text language. */
const NUMBER_FORMAT_LOCALE: Record<Exclude<NumberFormatStyle, 'auto'>, string> = {
  uk: 'uk-UA', // 1 234,56
  us: 'en-US', // 1,234.56
  eu: 'de-DE', // 1.234,56
}

const NUMBER_FORMAT_STORAGE_KEY = 'toomoney:numberFormat'

function isNumberFormatStyle(value: unknown): value is Exclude<NumberFormatStyle, 'auto'> {
  return value === 'uk' || value === 'us' || value === 'eu'
}

function readNumberFormatSetting(): NumberFormatStyle {
  try {
    const raw = localStorage.getItem(NUMBER_FORMAT_STORAGE_KEY)
    return isNumberFormatStyle(raw) ? raw : 'auto'
  } catch {
    return 'auto'
  }
}

const numberFormatSetting = ref<NumberFormatStyle>(readNumberFormatSetting())

export function getNumberFormatSetting(): NumberFormatStyle {
  return numberFormatSetting.value
}

export function setNumberFormatSetting(next: NumberFormatStyle): void {
  numberFormatSetting.value = next
  try {
    if (next === 'auto') localStorage.removeItem(NUMBER_FORMAT_STORAGE_KEY)
    else localStorage.setItem(NUMBER_FORMAT_STORAGE_KEY, next)
  } catch {
    // Storage unavailable — applies for this session, just won't be remembered.
  }
  persistDeviceSetting({ numberFormat: next })
}

function numberFormatLocale(style: NumberFormatStyle): string {
  return style === 'auto' ? intlLocale() : NUMBER_FORMAT_LOCALE[style]
}

/**
 * Whether amounts are written with a decimal comma under the current number
 * format — "1 234,56" in uk, de, pl, fr, ru, … — rather than a point
 * ("1,234.56" in en). Read off Intl for the language when the format follows
 * it ('auto'), so every one of the app's languages gets its own answer.
 */
export function usesDecimalComma(): boolean {
  const tag = numberFormatLocale(numberFormatSetting.value)
  const parts = cachedFormatter(`decimal|${tag}`, () => new Intl.NumberFormat(tag)).formatToParts(1.1)
  return parts.find((p) => p.type === 'decimal')?.value === ','
}

// ---------- Currency display (Settings → "Формат валюти") ----------
// How a currency itself is rendered next to the number — independent of the
// number format above (that's only the grouping/decimal punctuation). The
// four values mirror Intl.NumberFormatOptions#currencyDisplay exactly (see
// the `Intl.NumberFormat` call in moneyFormat below): 'symbol' (₴, but
// falls back to the bare ISO code for most currencies under this locale's
// CLDR data — e.g. "1 000 UAH"), 'narrowSymbol' (always the short glyph when
// one exists — ₴ $ € £ zł Kč — which is why it's the default), 'code'
// ("1 000 UAH"), 'name' ("1 000 hryvnias").

export type CurrencyDisplayStyle = 'symbol' | 'narrowSymbol' | 'code' | 'name'

const CURRENCY_DISPLAY_STORAGE_KEY = 'toomoney:currencyDisplay'

/** A stored (non-default) currency display; 'narrowSymbol' is the default, so it's never stored. */
function isStoredCurrencyDisplay(value: unknown): value is Exclude<CurrencyDisplayStyle, 'narrowSymbol'> {
  return value === 'symbol' || value === 'code' || value === 'name'
}

function readCurrencyDisplaySetting(): CurrencyDisplayStyle {
  try {
    const raw = localStorage.getItem(CURRENCY_DISPLAY_STORAGE_KEY)
    return isStoredCurrencyDisplay(raw) ? raw : 'narrowSymbol'
  } catch {
    return 'narrowSymbol'
  }
}

const currencyDisplaySetting = ref<CurrencyDisplayStyle>(readCurrencyDisplaySetting())

export function getCurrencyDisplaySetting(): CurrencyDisplayStyle {
  return currencyDisplaySetting.value
}

export function setCurrencyDisplaySetting(next: CurrencyDisplayStyle): void {
  currencyDisplaySetting.value = next
  try {
    if (next === 'narrowSymbol') localStorage.removeItem(CURRENCY_DISPLAY_STORAGE_KEY)
    else localStorage.setItem(CURRENCY_DISPLAY_STORAGE_KEY, next)
  } catch {
    // Storage unavailable — applies for this session, just won't be remembered.
  }
  persistDeviceSetting({ currencyDisplay: next })
}

/**
 * The cached formatter behind formatMoneyAs. Its key spells out the locale and
 * every option that varies; the other options are constants here, the same
 * under every key. Spelled out rather than derived from an options object
 * (as dateTimeFormat does) because this is the app's hottest Intl call, and
 * building a key from an object costs about as much as the formatting itself.
 */
function moneyFormat(locale: string, currency: string, currencyDisplay: CurrencyDisplayStyle, signed: boolean): Intl.NumberFormat {
  return cachedFormatter(`money|${locale}|${currency}|${currencyDisplay}|${signed}`, () =>
    new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      currencyDisplay,
      signDisplay: signed ? 'exceptZero' : 'auto',
      // The currency's own number of decimals (Intl's default for it): two
      // for most, none for JPY, three for KWD.
      trailingZeroDisplay: 'stripIfInteger',
    }),
  )
}

/**
 * "15 612 ₴" / "-81,60 ₴" style formatting matching the reference app.
 *
 * `style` overrides the current number-format setting, same preview role as
 * `formatDateAs`; `opts.currencyDisplay` similarly overrides the current
 * currency-display setting — used both by the Settings picker (to preview
 * every option without applying it) and by callers with a per-account/
 * per-category override (see Account.currencyDisplay/Category.currencyDisplay
 * — `undefined`/`null` there means "use the base Settings choice", which is
 * exactly what leaving this opt out already does).
 */
export function formatMoneyAs(
  amount: number,
  currency: string,
  style: NumberFormatStyle,
  opts: { signed?: boolean; currencyDisplay?: CurrencyDisplayStyle | null } = {},
): string {
  // Rounded on the decimal figure first: Intl rounds the binary one, which
  // turns 1.005 into "1,00" and a float tail like −2.8e-17 into "-0 ₴".
  const value = roundMoney(amount, currencyFractionDigits(currency))
  const locale = numberFormatLocale(style)
  try {
    return moneyFormat(locale, currency, opts.currencyDisplay ?? currencyDisplaySetting.value, !!opts.signed).format(value)
  } catch {
    // Not a currency code Intl knows (a hand-edited backup, say): the number
    // and the code as they are, rather than an exception that takes down
    // the whole list it's rendered in.
    const number = cachedFormatter(`plain|${locale}|${opts.signed}`, () =>
      new Intl.NumberFormat(locale, { maximumFractionDigits: 2, signDisplay: opts.signed ? 'exceptZero' : 'auto' }),
    ).format(value)
    return `${number} ${currency}`
  }
}

export function formatMoney(amount: number, currency: string, opts: { signed?: boolean; currencyDisplay?: CurrencyDisplayStyle | null } = {}): string {
  return formatMoneyAs(amount, currency, numberFormatSetting.value, opts)
}

/**
 * formatMoney, with a leading "≈" when `approximate` — a total that had to
 * count an amount without a rate for its currency (see
 * db/exchangeRates.ts's convertLatestOrNull, composables/useBaseCurrency.ts).
 */
export function formatMoneyApprox(
  amount: number,
  currency: string,
  approximate: boolean,
  opts: { signed?: boolean; currencyDisplay?: CurrencyDisplayStyle | null } = {},
): string {
  const text = formatMoney(amount, currency, opts)
  return approximate ? `≈ ${text}` : text
}

/**
 * "1 lei = 9,2618 ₴" — what one unit of `from` came to in `to`, to four
 * decimals (a rate in whole cents would hide most of a bank's markup). The
 * currencies are shown the way formatMoney shows them. `unit` quotes it per
 * that many units of `from` instead ("1 000 ₫ = 1,6123 ₴", see rateUnit).
 */
export function formatRate(rate: number, from: string, to: string, unit = 1): string {
  const locale = numberFormatLocale(numberFormatSetting.value)
  const number = cachedFormatter(`rate|${locale}`, () => new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 4 }))
  const units = cachedFormatter(`units|${locale}`, () => new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }))
  return `${units.format(unit)} ${currencyDisplayText(from)} = ${number.format(rate * unit)} ${currencyDisplayText(to)}`
}

/**
 * How many units of a currency to quote `rate` per (1, 10, 100, …), so a
 * small one keeps its digits within formatRate's four decimals: one dong is
 * 0,0016 ₴ and one rupiah 0,00006 $, but 1 000 ₫ is 1,6123 ₴. The fewest
 * that come to at least 1.
 */
export function rateUnit(rate: number): number {
  let unit = 1
  while (rate > 0 && rate * unit < 1 && unit < 1e9) unit *= 10
  return unit
}

/** "+1,8 %" — a signed percentage difference, to one decimal. */
export function formatPercentDelta(percent: number): string {
  const locale = numberFormatLocale(numberFormatSetting.value)
  return cachedFormatter(`percentDelta|${locale}`, () =>
    new Intl.NumberFormat(locale, { style: 'percent', signDisplay: 'exceptZero', maximumFractionDigits: 1 }),
  ).format(percent / 100)
}

/**
 * Just the currency glyph/code/name `Intl.NumberFormat` would render next to
 * an amount — e.g. "₴" or "UAH" or "hryvnias" — for UI that shows the number
 * and the currency as two separate pieces instead of one formatted string
 * (AmountKeypad.vue's calculator: a big typed number with the currency
 * printed beside it). Resolves the style exactly like `formatMoney` does
 * (`opts.currencyDisplay` overrides the current Settings → "Формат валюти"
 * choice), so this always matches what `formatMoney` would have printed for
 * the same currency/opts.
 */
export function currencyDisplayText(currency: string, opts: { currencyDisplay?: CurrencyDisplayStyle | null } = {}): string {
  const locale = numberFormatLocale(numberFormatSetting.value)
  const currencyDisplay = opts.currencyDisplay ?? currencyDisplaySetting.value
  const parts = cachedFormatter(`currency|${locale}|${currency}|${currencyDisplay}`, () =>
    new Intl.NumberFormat(locale, { style: 'currency', currency, currencyDisplay }),
  ).formatToParts(0)
  return parts.find((p) => p.type === 'currency')?.value ?? currency
}

// ---------- Date format (Settings → "Формат дат") ----------
// Applies only where a bare numeric date is actually rendered as text (the
// CSV export's date column) — every other date in the app is either a
// grammatical label built from MONTHS/WEEKDAYS below (fullDateLabel,
// dayHeader — "5 квітня" isn't expressible as a dd/mm/yyyy template) or a
// native `<input type="date">`, whose displayed format the browser controls
// and no amount of JS/CSS can override.

export type DateFormatStyle = 'iso' | 'dmy' | 'mdy'

const DATE_FORMAT_STORAGE_KEY = 'toomoney:dateFormat'

function isStoredDateFormat(value: unknown): value is Exclude<DateFormatStyle, 'iso'> {
  return value === 'dmy' || value === 'mdy'
}

function readDateFormatSetting(): DateFormatStyle {
  try {
    const raw = localStorage.getItem(DATE_FORMAT_STORAGE_KEY)
    return isStoredDateFormat(raw) ? raw : 'iso'
  } catch {
    return 'iso'
  }
}

const dateFormatSetting = ref<DateFormatStyle>(readDateFormatSetting())

export function getDateFormatSetting(): DateFormatStyle {
  return dateFormatSetting.value
}

export function setDateFormatSetting(next: DateFormatStyle): void {
  dateFormatSetting.value = next
  try {
    if (next === 'iso') localStorage.removeItem(DATE_FORMAT_STORAGE_KEY)
    else localStorage.setItem(DATE_FORMAT_STORAGE_KEY, next)
  } catch {
    // Storage unavailable — applies for this session, just won't be remembered.
  }
  persistDeviceSetting({ dateFormat: next })
}

/**
 * Changes whenever any setting the formatters in this file read does: the
 * app language, the number format, the currency display or the date format.
 * Renders and computeds pick those changes up on their own; this is for code
 * that formats outside of them and has to redraw itself, such as ECharts'
 * formatter callbacks (see composables/useECharts.ts).
 */
export function formatSettingsKey(): string {
  return `${locale.value}|${numberFormatSetting.value}|${currencyDisplaySetting.value}|${dateFormatSetting.value}`
}

/**
 * One-time adoption of this profile's backend-synced number/date/currency
 * format preferences on a device that has never customized any of them
 * locally — called once from stores/auth.ts right after every successful
 * GET /api/auth/me (so also on a plain page load with an already-cached
 * Firebase session, not just a fresh sign-in). Only ever touches a key
 * that's currently ABSENT from localStorage, so a device's own explicit
 * choice always wins — including one that happens to equal the default,
 * since choosing a setting's default value also clears its key (see each
 * setter above), the same ambiguity `i18n/locale.ts`'s own setting already
 * accepts. An adopted value applies live, like a choice made in Settings.
 */
export function seedFormatSettingsFromBackend(settings: {
  numberFormat?: string | null
  dateFormat?: string | null
  currencyDisplay?: string | null
}): void {
  try {
    if (isNumberFormatStyle(settings.numberFormat) && localStorage.getItem(NUMBER_FORMAT_STORAGE_KEY) === null) {
      localStorage.setItem(NUMBER_FORMAT_STORAGE_KEY, settings.numberFormat)
      numberFormatSetting.value = settings.numberFormat
    }
    if (isStoredDateFormat(settings.dateFormat) && localStorage.getItem(DATE_FORMAT_STORAGE_KEY) === null) {
      localStorage.setItem(DATE_FORMAT_STORAGE_KEY, settings.dateFormat)
      dateFormatSetting.value = settings.dateFormat
    }
    if (isStoredCurrencyDisplay(settings.currencyDisplay) && localStorage.getItem(CURRENCY_DISPLAY_STORAGE_KEY) === null) {
      localStorage.setItem(CURRENCY_DISPLAY_STORAGE_KEY, settings.currencyDisplay)
      currencyDisplaySetting.value = settings.currencyDisplay
    }
  } catch {
    // Storage unavailable — nothing to seed, this device just keeps its defaults.
  }
}

/** `style` overrides the current date-format setting — same preview role as `formatMoneyAs`. */
export function formatDateAs(date: Date | number, style: DateFormatStyle): string {
  const d = typeof date === 'number' ? new Date(date) : date
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  if (style === 'dmy') return `${day}.${m}.${y}`
  if (style === 'mdy') return `${m}/${day}/${y}`
  return `${y}-${m}-${day}`
}

export function formatDate(date: Date | number): string {
  return formatDateAs(date, dateFormatSetting.value)
}

const MONTH_REF_DATES = Array.from({ length: 12 }, (_, i) => new Date(2020, i, 1))
const WEEKDAY_REF_DATES = Array.from({ length: 7 }, (_, i) => new Date(2020, 0, 5 + i)) // 5 Jan 2020 was a Sunday — Sunday-first, index = Date#getDay()

function buildMonths(): string[] {
  const formatter = dateTimeFormat(intlLocale(), { month: 'long' })
  return MONTH_REF_DATES.map((d) => formatter.format(d))
}

/**
 * Intl's `month: 'short'` comes back with a trailing dot for most uk months ("січ.",
 * "квіт.") — stripped and capitalized here to match the compact, dot-free look used
 * in charts and pills. Lengths still vary since that's the real CLDR abbreviation,
 * just undotted (a no-op for locales, like en, whose short months have no dot).
 */
function buildMonthsShort(): string[] {
  const formatter = dateTimeFormat(intlLocale(), { month: 'short' })
  return MONTH_REF_DATES.map((d) => {
    const raw = formatter.format(d).replace('.', '')
    return raw.charAt(0).toUpperCase() + raw.slice(1)
  })
}

/** Genitive case in uk ("5 квітня"); same as `buildMonths` for locales (like en) with no genitive month form. */
function buildMonthsGenitive(): string[] {
  const formatter = dateTimeFormat(intlLocale(), { day: 'numeric', month: 'long' })
  return MONTH_REF_DATES.map((d) => formatter.formatToParts(d).find((p) => p.type === 'month')!.value)
}

function buildWeekdays(): string[] {
  const formatter = dateTimeFormat(intlLocale(), { weekday: 'long' })
  return WEEKDAY_REF_DATES.map((d) => formatter.format(d))
}

/** Dot-stripped like `buildMonthsShort`. */
function buildWeekdaysShort(): string[] {
  const formatter = dateTimeFormat(intlLocale(), { weekday: 'short' })
  return WEEKDAY_REF_DATES.map((d) => {
    const raw = formatter.format(d).replace('.', '')
    return raw.charAt(0).toUpperCase() + raw.slice(1)
  })
}

// `reactive()` (not plain arrays) so every consumer — `MONTHS[i]`,
// `v-for="… in WEEKDAYS_SHORT"`, a `computed()` built on top of either —
// updates live when the `watch(locale, …)` near `pluralRules` below
// replaces their contents on a language switch, with zero changes needed at
// any of those call sites: a reactive array's index reads and iteration are
// tracked exactly like a plain array's, just not (as here) its own
// in-place `.splice()` replacement from outside this module, which nothing does.

/** Nominative, lowercase in uk ("січень"/"January") — apply caps at the call site (CSS `text-transform`) where the design wants them. */
export const MONTHS = reactive(buildMonths())
export const MONTHS_SHORT = reactive(buildMonthsShort())
export const MONTHS_GENITIVE = reactive(buildMonthsGenitive())
/** Sunday-first (index = Date#getDay()), long form, lowercase in uk — apply caps at the call site. */
export const WEEKDAYS = reactive(buildWeekdays())
export const WEEKDAYS_SHORT = reactive(buildWeekdaysShort())

/** `Date#getDay()` (Sunday=0) re-based so Monday=0…Sunday=6 — shared by `startOfWeek` and any Monday-first calendar grid. */
export function isoWeekdayIndex(date: Date): number {
  return (date.getDay() + 6) % 7
}

export function dayHeader(date: Date): { day: number; weekday: string; monthYear: string } {
  return {
    day: date.getDate(),
    weekday: WEEKDAYS[date.getDay()],
    monthYear: `${MONTHS[date.getMonth()]} ${date.getFullYear()}`,
  }
}

/**
 * "Пʼятниця, 12 грудня 2026 р." / "Saturday, December 12, 2026" — the full
 * date in the app's language, in that language's own order and grammar
 * (Intl's, so ja/zh/hu read right too), with the first letter capitalized
 * for locales that write weekdays in lowercase.
 */
export function fullDateLabel(date: Date): string {
  const text = dateTimeFormat(intlLocale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(date)
  return text.charAt(0).toUpperCase() + text.slice(1)
}

type PluralForms = Partial<Record<Intl.LDMLPluralRule, string>>

let pluralRules = new Intl.PluralRules(intlLocale())

/** Picks the right plural form for `n` under the current locale's CLDR rules (uk: one/few/many; en: one/other). */
export function pluralize(n: number, forms: PluralForms): string {
  return forms[pluralRules.select(n)] ?? forms.other ?? ''
}

// Re-derives every locale-dependent constant above the instant the app
// language changes — `flush: 'sync'` so it runs immediately on
// `locale.value = …` (i18n/locale.ts's `setLocaleSetting`), not batched
// into the next microtask, closing any gap where a render could read a
// stale MONTHS/pluralRules between the assignment and this update.
watch(
  locale,
  () => {
    pluralRules = new Intl.PluralRules(intlLocale())
    MONTHS.splice(0, MONTHS.length, ...buildMonths())
    MONTHS_SHORT.splice(0, MONTHS_SHORT.length, ...buildMonthsShort())
    MONTHS_GENITIVE.splice(0, MONTHS_GENITIVE.length, ...buildMonthsGenitive())
    WEEKDAYS.splice(0, WEEKDAYS.length, ...buildWeekdays())
    WEEKDAYS_SHORT.splice(0, WEEKDAYS_SHORT.length, ...buildWeekdaysShort())
  },
  { flush: 'sync' },
)

const relativeTimeFormats = new Map<string, Intl.RelativeTimeFormat>()

/**
 * Coarse "N minutes ago" label for status timestamps (sync status, "last
 * seen" etc.) — not for transaction dates. Worded by Intl in whichever of
 * the app's languages is on, so every one of them gets its own grammar. A
 * moment ahead of `now` (another device's clock) reads as "now".
 */
export function relativeTime(ms: number, now: number = Date.now()): string {
  const tag = intlLocale()
  let rtf = relativeTimeFormats.get(tag)
  if (!rtf) {
    rtf = new Intl.RelativeTimeFormat(tag, { numeric: 'auto' })
    relativeTimeFormats.set(tag, rtf)
  }
  const diffSec = Math.max(0, Math.round((now - ms) / 1000))
  if (diffSec < 5) return rtf.format(0, 'second')
  if (diffSec < 60) return rtf.format(-diffSec, 'second')
  const diffMin = Math.round(diffSec / 60)
  if (diffMin < 60) return rtf.format(-diffMin, 'minute')
  const diffHour = Math.round(diffMin / 60)
  if (diffHour < 24) return rtf.format(-diffHour, 'hour')
  return rtf.format(-Math.round(diffHour / 24), 'day')
}

/** "31 жовт." — day and abbreviated month in the app's language, for compact date lists; the year only when it isn't the current one. */
export function dayMonthShort(date: Date | number): string {
  const d = typeof date === 'number' ? new Date(date) : date
  const withYear = d.getFullYear() !== new Date().getFullYear()
  return dateTimeFormat(intlLocale(), { day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}) }).format(d)
}

/** "12 листопада" — dayMonthShort with the month in full, for a date in running text (a toast, an aria-label). */
export function dayMonthLong(date: Date | number): string {
  const d = typeof date === 'number' ? new Date(date) : date
  const withYear = d.getFullYear() !== new Date().getFullYear()
  return dateTimeFormat(intlLocale(), { day: 'numeric', month: 'long', ...(withYear ? { year: 'numeric' } : {}) }).format(d)
}

export function startOfMonth(year: number, month: number): number {
  return new Date(year, month, 1, 0, 0, 0, 0).getTime()
}

export function endOfMonth(year: number, month: number): number {
  return new Date(year, month + 1, 0, 23, 59, 59, 999).getTime()
}

export function startOfDay(ts: number): number {
  const d = new Date(ts)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

export function endOfDay(ts: number): number {
  const d = new Date(ts)
  d.setHours(23, 59, 59, 999)
  return d.getTime()
}

/** Monday-based week start. */
export function startOfWeek(ts: number): number {
  const d = new Date(ts)
  d.setDate(d.getDate() - isoWeekdayIndex(d))
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

export function endOfWeek(ts: number): number {
  const d = new Date(startOfWeek(ts))
  d.setDate(d.getDate() + 6)
  d.setHours(23, 59, 59, 999)
  return d.getTime()
}
