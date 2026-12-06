/**
 * Sinking fund balances (D13). A fund's planned amount is money set aside on
 * a payday; its actuals are money spent out of the fund.
 *
 * balance = opening + contributions (paydays that have happened) - spending
 *
 * Only activity after the opening date counts; the opening balance already
 * includes anything before it.
 */
import { addDays, addMonths, monthEnd, monthOf, monthStart, type ISODate, type YearMonth } from './dates'

export type FundMovement = { date: ISODate; month: YearMonth; cents: number }

export type FundMonth = {
  month: YearMonth
  contributedCents: number
  spentCents: number
  /** Balance after this month's activity (as of asOf for the current month). */
  endBalanceCents: number
}

export type FundSummary = {
  openingCents: number
  contributedCents: number
  spentCents: number
  /** As of `asOf`. */
  balanceCents: number
  /** Including contributions planned on paydays after `asOf` (in months already started). */
  projectedCents: number
  months: FundMonth[]
}

export function computeFund(
  opening: { cents: number; date: ISODate | null },
  contributions: FundMovement[],
  spending: FundMovement[],
  asOf: ISODate,
): FundSummary {
  const counts = (m: FundMovement) => !opening.date || m.date > opening.date
  const past = (m: FundMovement) => counts(m) && m.date <= asOf

  const byMonth = new Map<YearMonth, { contributedCents: number; spentCents: number }>()
  const bucket = (month: YearMonth) => {
    const b = byMonth.get(month) ?? { contributedCents: 0, spentCents: 0 }
    byMonth.set(month, b)
    return b
  }

  let contributedCents = 0
  let spentCents = 0
  let futureCents = 0
  for (const c of contributions) {
    if (!counts(c) || !c.cents) continue
    if (c.date <= asOf) {
      contributedCents += c.cents
      bucket(c.month).contributedCents += c.cents
    } else {
      futureCents += c.cents
    }
  }
  for (const s of spending.filter(past)) {
    if (!s.cents) continue
    spentCents += s.cents
    bucket(s.month).spentCents += s.cents
  }

  let running = opening.cents
  const months = [...byMonth.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, b]) => {
      running += b.contributedCents - b.spentCents
      return { month, ...b, endBalanceCents: running }
    })

  const balanceCents = opening.cents + contributedCents - spentCents
  return {
    openingCents: opening.cents,
    contributedCents,
    spentCents,
    balanceCents,
    projectedCents: balanceCents + futureCents,
    months,
  }
}

/**
 * The balance a fund carries into `month` (D78). Months before this one
 * use what really happened. When `month` is still ahead, the months in
 * between (this one included) are projected: each spends at least
 * `expectedSpend(month, contributedCents)`, or more if more is already logged.
 * The caller decides that: a rolling fund like Groceries spends a full month,
 * and a fund saving for a bill spends the bill in a month it's due.
 */
export function carriedInto(
  opening: { cents: number; date: ISODate | null },
  contributions: FundMovement[],
  spending: FundMovement[],
  month: YearMonth,
  today: ISODate,
  expectedSpend: (month: YearMonth, contributedCents: number) => number,
): number {
  const thisMonth = monthOf(today)
  const first = month <= thisMonth ? month : thisMonth
  let balance = computeFund(opening, contributions, spending, addDays(monthStart(first), -1)).balanceCents
  const counts = (m: FundMovement) => !opening.date || m.date > opening.date
  const inMonth = (list: FundMovement[], m: YearMonth) =>
    list.reduce((sum, x) => (x.month === m && counts(x) ? sum + x.cents : sum), 0)
  for (let m = first; m < month; m = addMonths(m, 1)) {
    // A month over before the fund started is already in its opening balance.
    if (opening.date && monthEnd(m) <= opening.date) continue
    const contributed = inMonth(contributions, m)
    balance += contributed - Math.max(inMonth(spending, m), expectedSpend(m, contributed))
  }
  return balance
}
