/**
 * Pay schedule math: which dates does each income source pay on?
 */
import { addDays, daysBetween, monthEnd, monthStart, type ISODate, type YearMonth } from './dates'

export type Frequency = 'weekly' | 'biweekly' | 'none'

export type PaySchedule = {
  frequency: Frequency
  /** Any one real pay date; the schedule repeats forwards and backwards from it. */
  anchorDate: ISODate | null
}

export type ScheduledSource = PaySchedule & { id: number; amountCents: number }

const STEP: Record<Frequency, number> = { weekly: 7, biweekly: 14, none: 0 }

/** Every date any active paycheck lands between two dates (inclusive), once each, in order. */
export function activePayDates(sources: (PaySchedule & { active: boolean })[], from: ISODate, to: ISODate): ISODate[] {
  return [...new Set(sources.filter((s) => s.active).flatMap((s) => payDatesBetween(s, from, to)))].sort()
}

/** Pay dates for one schedule that fall between `from` and `to`, inclusive. */
export function payDatesBetween(schedule: PaySchedule, from: ISODate, to: ISODate): ISODate[] {
  const step = STEP[schedule.frequency]
  if (!step || !schedule.anchorDate) return []

  // Jump to the first pay date on or after `from`.
  const offset = daysBetween(schedule.anchorDate, from)
  const stepsToFirst = Math.ceil(offset / step)
  let date = addDays(schedule.anchorDate, stepsToFirst * step)

  const dates: ISODate[] = []
  while (date <= to) {
    dates.push(date)
    date = addDays(date, step)
  }
  return dates
}

export function payDatesInMonth(schedule: PaySchedule, ym: YearMonth): ISODate[] {
  return payDatesBetween(schedule, monthStart(ym), monthEnd(ym))
}

/** The next `count` pay dates on or after `from`. */
export function nextPayDates(schedule: PaySchedule, from: ISODate, count: number): ISODate[] {
  const step = STEP[schedule.frequency]
  if (!step || !schedule.anchorDate) return []
  return payDatesBetween(schedule, from, addDays(from, step * count - 1)).slice(0, count)
}

export type GeneratedPayday = {
  date: ISODate
  income: { incomeSourceId: number; expectedCents: number }[]
}

/**
 * A month's paydays = every date any active source pays in that month,
 * each with the expected income from the sources paying that day.
 */
export function generatePaydays(sources: ScheduledSource[], ym: YearMonth): GeneratedPayday[] {
  const byDate = new Map<ISODate, GeneratedPayday>()
  for (const source of sources) {
    for (const date of payDatesInMonth(source, ym)) {
      const payday = byDate.get(date) ?? { date, income: [] }
      payday.income.push({ incomeSourceId: source.id, expectedCents: source.amountCents })
      byDate.set(date, payday)
    }
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date))
}
