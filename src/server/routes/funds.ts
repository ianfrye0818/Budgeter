import { eq, inArray } from 'drizzle-orm'
import { Hono } from 'hono'

import { isValidISODate, todayISO } from '@shared/dates'
import { computeFund, type FundMovement } from '@shared/funds'
import type { Fund } from '@shared/types'
import type { DB } from '../db'
import { allocations, paydays, payees, transactions } from '../db/schema'
import { badRequest } from './helpers'

/** /api/funds — sinking fund balances carried across months. ?asOf=YYYY-MM-DD (default today). */
export function fundRoutes(db: DB) {
  const r = new Hono()

  r.get('/', (c) => {
    const asOf = c.req.query('asOf') ?? todayISO()
    if (!isValidISODate(asOf)) badRequest('asOf must be a YYYY-MM-DD date')

    const funds = db.select().from(payees).where(eq(payees.isFund, true)).all()
    if (!funds.length) return c.json([])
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

    const result: Fund[] = funds.map((f) => {
      const contributions: FundMovement[] = allocs
        .filter((a) => a.payeeId === f.id)
        .map((a) => ({ date: a.date, month: a.month, cents: a.planned }))
      const spending: FundMovement[] = [
        ...txns.filter((t) => t.payeeId === f.id).map((t) => ({ date: t.date, month: t.month, cents: t.cents })),
        ...allocs
          .filter((a) => a.payeeId === f.id && a.actual !== null && !hasTxns.has(`${a.paydayId}:${a.payeeId}`))
          .map((a) => ({ date: a.date, month: a.month, cents: a.actual! })),
      ]
      const summary = computeFund({ cents: f.fundOpeningCents, date: f.fundOpeningDate }, contributions, spending, asOf)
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

  return r
}
