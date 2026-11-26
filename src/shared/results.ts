/**
 * "How did the month come out?" — plan vs actual rollups for the Results page.
 */
import { allocationActual, summarizeActuals, summarizePlan } from './planning'
import type { MonthPlan, Transaction } from './types'

export type PayeeResult = {
  payeeId: number
  plannedCents: number
  /** null = nothing entered yet. */
  actualCents: number | null
  /** planned - actual over the cells that have an actual (positive = under). */
  differenceCents: number
}

export type CategoryResult = PayeeResult & { categoryId: number; payees: PayeeResult[] }

/** Per category (and payee within it), in display order. Empty rows are left out. */
export function categoryResults(plan: MonthPlan): CategoryResult[] {
  const planned = summarizePlan(plan)
  const actuals = summarizeActuals(plan)
  // Difference only counts cells that have an actual, so a half-entered month
  // doesn't look under budget (same rule as the grid's "vs. plan").
  const difference = new Map<number, number>()
  for (const a of plan.allocations) {
    const actual = allocationActual(a)
    if (actual !== null) difference.set(a.payeeId, (difference.get(a.payeeId) ?? 0) + a.plannedCents - actual)
  }
  const result = (payeeId: number): PayeeResult => ({
    payeeId,
    plannedCents: planned.payeePlanned.get(payeeId) ?? 0,
    actualCents: actuals.payeeActual.get(payeeId) ?? null,
    differenceCents: difference.get(payeeId) ?? 0,
  })

  return plan.categories
    .map((c) => {
      const payees = plan.payees
        .filter((p) => p.categoryId === c.id)
        .map((p) => result(p.id))
        .filter((r) => r.plannedCents !== 0 || r.actualCents !== null)
      const entered = payees.filter((p) => p.actualCents !== null)
      const plannedCents = payees.reduce((s, p) => s + p.plannedCents, 0)
      return {
        categoryId: c.id,
        payeeId: 0,
        plannedCents,
        actualCents: entered.length ? entered.reduce((s, p) => s + (p.actualCents ?? 0), 0) : null,
        differenceCents: payees.reduce((s, p) => s + p.differenceCents, 0),
        payees,
      }
    })
    .filter((c) => c.payees.length > 0)
}

/** Payees that spent more than planned (including unplanned spending), worst first. */
export function overBudget(plan: MonthPlan) {
  return categoryResults(plan)
    .flatMap((c) => c.payees)
    .filter((p) => p.differenceCents < 0)
    .sort((a, b) => a.differenceCents - b.differenceCents)
}

export type AccountResult = { accountId: number | null; plannedCents: number; actualCents: number }

/**
 * Planned and actual money by account. Transactions count toward their own
 * account; quick-entered actuals toward the cell's account (or the payee's).
 */
export function accountResults(plan: MonthPlan, transactions: Pick<Transaction, 'accountId' | 'amountCents'>[]) {
  const payeeById = new Map(plan.payees.map((p) => [p.id, p]))
  const rows = new Map<number | null, AccountResult>()
  const row = (accountId: number | null) => {
    const r = rows.get(accountId) ?? { accountId, plannedCents: 0, actualCents: 0 }
    rows.set(accountId, r)
    return r
  }

  for (const a of plan.allocations) {
    const accountId = a.accountId ?? payeeById.get(a.payeeId)?.defaultAccountId ?? null
    if (a.plannedCents) row(accountId).plannedCents += a.plannedCents
    // Quick actuals only; cells with transactions are counted from the transactions below.
    if (a.txnCount === 0 && a.actualCents !== null) row(accountId).actualCents += allocationActual(a) ?? 0
  }
  for (const t of transactions) row(t.accountId).actualCents += t.amountCents

  return [...rows.values()]
    .filter((r) => r.plannedCents || r.actualCents)
    .sort((x, y) => (x.accountId === null ? 1 : y.accountId === null ? -1 : y.plannedCents - x.plannedCents))
}

export type UnplannedPayee = {
  payeeId: number
  actualCents: number
  /** Transactions grouped by the source category they were imported with (null = typed in). */
  groups: { category: string | null; cents: number; transactions: Transaction[] }[]
  /** Part of the actual typed straight into the plan (no transaction behind it). */
  quickCents: number
}

/**
 * Spending on payees with nothing planned this month: where money went that
 * the plan didn't cover (e.g. the Quicken catch-all), biggest first.
 */
export function unplannedSpending(plan: MonthPlan, monthTransactions: Transaction[]) {
  const planned = summarizePlan(plan).payeePlanned
  const actual = summarizeActuals(plan).payeeActual
  const payees: UnplannedPayee[] = []

  for (const [payeeId, actualCents] of actual) {
    if ((planned.get(payeeId) ?? 0) !== 0 || actualCents === 0) continue
    const txns = monthTransactions.filter((t) => t.payeeId === payeeId)
    const byCategory = new Map<string | null, Transaction[]>()
    for (const t of txns) byCategory.set(t.sourceCategory, [...(byCategory.get(t.sourceCategory) ?? []), t])
    const groups = [...byCategory.entries()]
      .map(([category, list]) => ({ category, cents: list.reduce((s, t) => s + t.amountCents, 0), transactions: list }))
      .sort((a, b) => b.cents - a.cents)
    const txnCents = txns.reduce((s, t) => s + t.amountCents, 0)
    payees.push({ payeeId, actualCents, groups, quickCents: actualCents - txnCents })
  }

  payees.sort((a, b) => b.actualCents - a.actualCents)
  return { totalCents: payees.reduce((s, p) => s + p.actualCents, 0), payees }
}
