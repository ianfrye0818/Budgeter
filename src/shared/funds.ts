/**
 * Sinking fund balances (D13). A fund's planned amount is money set aside on
 * a payday; its actuals are money spent out of the fund.
 *
 * balance = opening + contributions (paydays that have happened) - spending
 *
 * Only activity after the opening date counts; the opening balance already
 * includes anything before it.
 */
import type { ISODate, YearMonth } from './dates'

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
