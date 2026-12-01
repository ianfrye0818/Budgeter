/**
 * Calendar-date helpers working on 'YYYY-MM-DD' strings and 'YYYY-MM' months.
 *
 * Everything goes through UTC internally so time zones and daylight saving
 * can never shift a payday by a day.
 */

export type ISODate = string // 'YYYY-MM-DD'
export type YearMonth = string // 'YYYY-MM'

const DAY_MS = 86_400_000

export const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/
export const YEAR_MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/

const pad = (n: number, w = 2) => String(n).padStart(w, '0')

export function toISO(year: number, month: number, day: number): ISODate {
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`
}

function toUTC(iso: ISODate) {
  const [y, m, d] = iso.split('-').map(Number)
  return Date.UTC(y, m - 1, d)
}

function fromUTC(ms: number): ISODate {
  const dt = new Date(ms)
  return toISO(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate())
}

export function isValidISODate(s: string) {
  return ISO_DATE_RE.test(s) && fromUTC(toUTC(s)) === s
}

export function addDays(iso: ISODate, days: number): ISODate {
  return fromUTC(toUTC(iso) + days * DAY_MS)
}

/** Whole days from a to b (b - a). */
export function daysBetween(a: ISODate, b: ISODate) {
  return Math.round((toUTC(b) - toUTC(a)) / DAY_MS)
}

/** 0 = Sunday … 6 = Saturday. */
export function dayOfWeek(iso: ISODate) {
  return new Date(toUTC(iso)).getUTCDay()
}

export function monthOf(iso: ISODate): YearMonth {
  return iso.slice(0, 7)
}

export function daysInMonth(ym: YearMonth) {
  const [y, m] = ym.split('-').map(Number)
  return new Date(Date.UTC(y, m, 0)).getUTCDate()
}

export function monthStart(ym: YearMonth): ISODate {
  return `${ym}-01`
}

export function monthEnd(ym: YearMonth): ISODate {
  return `${ym}-${pad(daysInMonth(ym))}`
}

export function addMonths(ym: YearMonth, n: number): YearMonth {
  const [y, m] = ym.split('-').map(Number)
  const total = y * 12 + (m - 1) + n
  return `${pad(Math.floor(total / 12), 4)}-${pad((total % 12) + 1)}`
}

/** Today's date in the user's local time zone. */
export function todayISO(now = new Date()): ISODate {
  return toISO(now.getFullYear(), now.getMonth() + 1, now.getDate())
}

export function currentMonth(now = new Date()): YearMonth {
  return monthOf(todayISO(now))
}

/** "Fri, Nov 6" (or with options). */
export function formatDate(
  iso: ISODate,
  opts: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric' },
) {
  return new Intl.DateTimeFormat('en-US', { ...opts, timeZone: 'UTC' }).format(toUTC(iso))
}

/** "November 2026", or "Nov 2026" with short = true. */
export function formatMonth(ym: YearMonth, short = false) {
  return new Intl.DateTimeFormat('en-US', {
    month: short ? 'short' : 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(toUTC(monthStart(ym)))
}
