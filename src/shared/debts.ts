/**
 * Debt snowball math: current balances from snapshots + payments, and a
 * smallest-balance-first payoff projection.
 */
import { addMonths, type ISODate, type YearMonth } from './dates'

export type Snapshot = { date: ISODate; balanceCents: number }
export type Payment = { date: ISODate; cents: number }

/**
 * Balance today = latest snapshot on/before asOf, minus payments dated after
 * that snapshot (and on/before asOf). Never below zero.
 */
export function currentBalance(snapshots: Snapshot[], payments: Payment[], asOf: ISODate) {
  const latest = [...snapshots].filter((s) => s.date <= asOf).sort((a, b) => b.date.localeCompare(a.date))[0]
  if (!latest) return { balanceCents: 0, asOf: null, paidSinceCents: 0 }
  const paidSinceCents = payments
    .filter((p) => p.date > latest.date && p.date <= asOf)
    .reduce((s, p) => s + p.cents, 0)
  return { balanceCents: Math.max(0, latest.balanceCents - paidSinceCents), asOf: latest.date, paidSinceCents }
}

export type SnowballDebt = { id: number; balanceCents: number; minPaymentCents: number; aprBps: number | null }

export type SnowballResult = {
  /** Payoff month per debt id (null if it never pays off within the horizon). */
  payoff: Map<number, YearMonth | null>
  /** Order debts are attacked in (smallest balance first). */
  order: number[]
  /** Total balance at the end of each month, starting with the first month paid. */
  timeline: { month: YearMonth; balanceCents: number }[]
  totalInterestCents: number
  debtFreeMonth: YearMonth | null
}

const HORIZON_MONTHS = 600

/**
 * Month by month: add interest, pay every minimum, then throw the extra amount
 * (plus minimums freed up by paid-off debts) at the smallest balance.
 */
export function projectSnowball(debts: SnowballDebt[], extraCents: number, startMonth: YearMonth): SnowballResult {
  const live = debts
    .filter((d) => d.balanceCents > 0)
    .map((d) => ({ ...d, balance: d.balanceCents }))
    .sort((a, b) => a.balanceCents - b.balanceCents || a.id - b.id)
  const order = live.map((d) => d.id)
  const payoff = new Map<number, YearMonth | null>(debts.map((d) => [d.id, d.balanceCents > 0 ? null : startMonth]))
  const budget = live.reduce((s, d) => s + d.minPaymentCents, 0) + Math.max(0, extraCents)
  const timeline: SnowballResult['timeline'] = []
  let totalInterestCents = 0

  for (let i = 0; i < HORIZON_MONTHS && live.some((d) => d.balance > 0); i++) {
    const month = addMonths(startMonth, i)
    for (const d of live) {
      if (d.balance <= 0 || !d.aprBps) continue
      const interest = Math.round((d.balance * d.aprBps) / 10000 / 12)
      d.balance += interest
      totalInterestCents += interest
    }
    let available = budget
    // Minimums first (never more than what's owed)
    for (const d of live) {
      if (d.balance <= 0) continue
      const pay = Math.min(d.minPaymentCents, d.balance, available)
      d.balance -= pay
      available -= pay
    }
    // Everything left goes to the smallest remaining balance, then the next
    for (const d of live) {
      if (available <= 0) break
      if (d.balance <= 0) continue
      const pay = Math.min(d.balance, available)
      d.balance -= pay
      available -= pay
    }
    for (const d of live) if (d.balance <= 0 && payoff.get(d.id) === null) payoff.set(d.id, month)
    timeline.push({ month, balanceCents: live.reduce((s, d) => s + Math.max(0, d.balance), 0) })
  }

  const allPaid = [...payoff.values()].every((m) => m !== null)
  return {
    payoff,
    order,
    timeline,
    totalInterestCents,
    debtFreeMonth: allPaid ? (timeline.at(-1)?.month ?? startMonth) : null,
  }
}
