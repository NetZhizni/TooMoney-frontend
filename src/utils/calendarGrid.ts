import { isoWeekdayIndex } from './format'

export interface CalendarDay {
  // Local midnight of the day.
  ts: number
  day: number
  // Spills over from the month before or after the shown one.
  otherMonth: boolean
}

/** Always six: the most any month spans, so a calendar built on it never changes height. */
export const CALENDAR_WEEKS = 6

/**
 * The shown month as Monday-first weeks, padded with the neighbouring months'
 * days to a full CALENDAR_WEEKS rows.
 */
export function monthWeeks(year: number, month: number): CalendarDay[][] {
  const lead = isoWeekdayIndex(new Date(year, month, 1))
  const weeks: CalendarDay[][] = []
  for (let w = 0; w < CALENDAR_WEEKS; w++) {
    const week: CalendarDay[] = []
    for (let i = 0; i < 7; i++) {
      // Date's day overflow walks across month and year ends, and every
      // value stays a local midnight, DST days included.
      const d = new Date(year, month, 1 - lead + w * 7 + i)
      week.push({ ts: d.getTime(), day: d.getDate(), otherMonth: d.getMonth() !== month })
    }
    weeks.push(week)
  }
  return weeks
}
