import type { PeriodGranularity } from '../stores/period'
import { endOfWeek, MONTHS, MONTHS_GENITIVE, MONTHS_SHORT, startOfWeek } from './format'
import { t } from '../i18n'

export interface PeriodRef {
  year: number
  // 0-11, read for 'month'.
  month: number
  // Any moment of the day, read for 'day' and 'week'.
  anchor: number
}

/**
 * The period's name as the header's period pill shows it ("Грудень 2026",
 * "1–7 гру"). `withYear` adds the year to a week, which the pill leaves out
 * to stay short. The period picker sets it, since there you can page to
 * another year.
 */
export function periodLabel(granularity: PeriodGranularity, ref: PeriodRef, opts: { withYear?: boolean } = {}): string {
  switch (granularity) {
    case 'day': {
      const d = new Date(ref.anchor)
      return `${d.getDate()} ${MONTHS_GENITIVE[d.getMonth()]} ${d.getFullYear()}`
    }
    case 'week': {
      const s = new Date(startOfWeek(ref.anchor))
      const e = new Date(endOfWeek(ref.anchor))
      const year = opts.withYear ? ` ${e.getFullYear()}` : ''
      if (s.getMonth() === e.getMonth()) return `${s.getDate()}–${e.getDate()} ${MONTHS_SHORT[s.getMonth()]}${year}`
      // Across New Year both ends need their own year.
      const startYear = opts.withYear && s.getFullYear() !== e.getFullYear() ? ` ${s.getFullYear()}` : ''
      return `${s.getDate()} ${MONTHS_SHORT[s.getMonth()]}${startYear} – ${e.getDate()} ${MONTHS_SHORT[e.getMonth()]}${year}`
    }
    case 'month':
      return `${MONTHS[ref.month]} ${ref.year}`
    case 'year':
      return String(ref.year)
    case 'all':
      return t('period.allTime')
  }
}
