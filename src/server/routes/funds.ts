import { count, eq, inArray } from 'drizzle-orm'
import { Hono } from 'hono'

import { isValidISODate, todayISO, YEAR_MONTH_RE } from '@shared/dates'
import { carriedInto, computeFund, type FundMovement } from '@shared/funds'
import { expectedForMonth, isDueMonth } from '@shared/planning'
import type { Fund, FundCarried } from '@shared/types'
import type { DB } from '../db'
import { allocations, paydays, payees, transactions } from '../db/schema'
import { badRequest } from './helpers'

/** /api/funds — sinking fund balances carried across months. ?asOf=YYYY-MM-DD (default today). */
export function fundRoutes(db: DB) {
  const r = new Hono()

  /** Each fund's opening balance and dated movements (contributions in, spending out). */
  function loadFunds() {
    const funds = db.select().from(payees).where(eq(payees.isFund, true)).all()
    if (!funds.length) return []
    const ids = funds.map((f) => f.id)

    const allocs = db
      .select({
        payeeId: allocations.payeeId,
        paydayId: allocations.paydayId,
        planned: allocations.plannedCents,
        actual: allocations.actualCents,
        date: paydays.date,
        month: paydays.monthId,
      })
      .from(allocations)
      .innerJoin(paydays, eq(paydays.id, allocations.paydayId))
      .where(inArray(allocations.payeeId, ids))
      .all()
    const txns = db
      .select({
        payeeId: transactions.payeeId,
        paydayId: transactions.paydayId,
        date: transactions.date,
        cents: transactions.amountCents,
        month: paydays.monthId,
      })
      .from(transactions)
      .innerJoin(paydays, eq(paydays.id, transactions.paydayId))
      .where(inArray(transactions.payeeId, ids))
      .all()

    // Cells with transactions use the transactions; others use the quick actual (dated on the payday).
    const hasTxns = new Set(txns.map((t) => `${t.paydayId}:${t.payeeId}`))

    return funds.map((f) => {
      const contributions: FundMovement[] = allocs
        .filter((a) => a.payeeId === f.id)
        .map((a) => ({ date: a.date, month: a.month, cents: a.planned }))
      const spending: FundMovement[] = [
        ...txns.filter((t) => t.payeeId === f.id).map((t) => ({ date: t.date, month: t.month, cents: t.cents })),
        ...allocs
          .filter((a) => a.payeeId === f.id && a.actual !== null && !hasTxns.has(`${a.paydayId}:${a.payeeId}`))
          .map((a) => ({ date: a.date, month: a.month, cents: a.actual! })),
      ]
      return { payee: f, opening: { cents: f.fundOpeningCents, date: f.fundOpeningDate }, contributions, spending }
    })
  }

  r.get('/', (c) => {
    const asOf = c.req.query('asOf') ?? todayISO()
    if (!isValidISODate(asOf)) badRequest('asOf must be a YYYY-MM-DD date')

    const result: Fund[] = loadFunds().map(({ payee: f, opening, contributions, spending }) => {
      const summary = computeFund(opening, contributions, spending, asOf)
      return {
        payeeId: f.id,
        name: f.name,
        categoryId: f.categoryId,
        archived: f.archived,
        openingCents: summary.openingCents,
        openingDate: f.fundOpeningDate,
        contributedCents: summary.contributedCents,
        spentCents: summary.spentCents,
        balanceCents: summary.balanceCents,
        projectedCents: summary.projectedCents,
        months: summary.months,
      }
    })
    return c.json(result.sort((a, b) => a.name.localeCompare(b.name)))
  })

  /**
   * /api/funds/carried?month=YYYY-MM — what each fund carries into that month (D78).
   * For a month still ahead, rolling funds are assumed to spend a full month
   * (so planning less to use up a leftover clears it), funds saving for a
   * bill to pay it in the month it's due, and savings goals to spend only
   * what's already logged.
   */
  r.get('/carried', (c) => {
    const month = c.req.query('month') ?? ''
    if (!YEAR_MONTH_RE.test(month)) badRequest('month must be YYYY-MM')
    const today = todayISO()
    const paydayCount = new Map(
      db
        .select({ month: paydays.monthId, n: count() })
        .from(paydays)
        .groupBy(paydays.monthId)
        .all()
        .map((r) => [r.month, r.n]),
    )
    const result: FundCarried[] = loadFunds().map(({ payee: f, opening, contributions, spending }) => ({
      payeeId: f.id,
      carriedCents: carriedInto(opening, contributions, spending, month, today, (m, contributed) => {
        const n = paydayCount.get(m)
        if (!n) return contributed // month not started: nothing in, nothing out
        // A savings goal has no set spending; only what's logged comes out (D79).
        if (f.defaultMode === 'goal') return 0
        // A bill fund pays the bill in a month it's due; a rolling fund spends a full month.
        if (f.defaultMode === 'periodic') return isDueMonth(f, Number(m.slice(5, 7))) ? f.defaultAmountCents : 0
        return expectedForMonth({ ...f, archived: false }, n, Number(m.slice(5, 7))) ?? contributed
      }),
    }))
    return c.json(result)
  })

  return r
}
