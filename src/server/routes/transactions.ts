import { and, desc, eq, type SQL } from 'drizzle-orm'
import { Hono } from 'hono'

import { monthOf, YEAR_MONTH_RE } from '@shared/dates'
import { transactionCreate, transactionUpdate } from '@shared/schemas'
import type { Transaction } from '@shared/types'
import type { DB } from '../db'
import { paydays, payees, transactions } from '../db/schema'
import { monthExists, paydayForDate } from '../services/plan'
import { badRequest, body, idParam, notFound } from './helpers'

/** /api/transactions — individual purchases that roll up into actuals. */
export function transactionRoutes(db: DB) {
  const r = new Hono()

  const select = () =>
    db
      .select({
        id: transactions.id,
        date: transactions.date,
        paydayId: transactions.paydayId,
        paydayDate: paydays.date,
        payeeId: transactions.payeeId,
        accountId: transactions.accountId,
        amountCents: transactions.amountCents,
        memo: transactions.memo,
        sourceCategory: transactions.sourceCategory,
        sourcePayee: transactions.sourcePayee,
      })
      .from(transactions)
      .innerJoin(paydays, eq(paydays.id, transactions.paydayId))

  const getOne = (id: number): Transaction | undefined => select().where(eq(transactions.id, id)).get()

  /**
   * Work out which payday a transaction belongs to, checking that its month
   * has been started and that an explicit payday is in the same month.
   */
  function resolvePayday(date: string, paydayId: number | undefined) {
    const ym = monthOf(date)
    if (!monthExists(db, ym)) badRequest('Start that month on the Weekly Plan before adding transactions to it')
    if (paydayId !== undefined) {
      const payday = db.select().from(paydays).where(eq(paydays.id, paydayId)).get()
      if (!payday) badRequest('Unknown payday')
      if (payday.monthId !== ym) badRequest('That payday is in a different month than the date')
      return paydayId
    }
    const derived = paydayForDate(db, date)
    if (!derived) badRequest('That month has no paydays yet')
    return derived
  }

  function getPayee(id: number) {
    const payee = db.select().from(payees).where(eq(payees.id, id)).get()
    if (!payee) badRequest('Unknown payee')
    return payee
  }

  // Filters: ?month=2026-11&payeeId=3&accountId=1&paydayId=7
  r.get('/', (c) => {
    const q = c.req.query()
    const where: SQL[] = []
    if (q.month) {
      if (!YEAR_MONTH_RE.test(q.month)) badRequest('month must look like 2026-11')
      where.push(eq(paydays.monthId, q.month))
    }
    if (q.payeeId) where.push(eq(transactions.payeeId, Number(q.payeeId)))
    if (q.accountId) where.push(eq(transactions.accountId, Number(q.accountId)))
    if (q.paydayId) where.push(eq(transactions.paydayId, Number(q.paydayId)))
    return c.json(
      select()
        .where(and(...where))
        .orderBy(desc(transactions.date), desc(transactions.id))
        .all(),
    )
  })

  r.post('/', async (c) => {
    const input = await body(c, transactionCreate)
    const payee = getPayee(input.payeeId)
    const paydayId = resolvePayday(input.date, input.paydayId)
    const accountId = input.accountId === undefined ? payee.defaultAccountId : input.accountId
    const row = db
      .insert(transactions)
      .values({ ...input, paydayId, accountId })
      .returning()
      .get()
    return c.json(getOne(row.id), 201)
  })

  r.patch('/:id', async (c) => {
    const id = idParam(c)
    const input = await body(c, transactionUpdate)
    const existing = db.select().from(transactions).where(eq(transactions.id, id)).get()
    if (!existing) notFound('Transaction')
    if (input.payeeId !== undefined) getPayee(input.payeeId)

    // A new date (or explicit payday) means re-checking which payday it belongs to.
    let paydayId = existing.paydayId
    if (input.date !== undefined || input.paydayId !== undefined) {
      const date = input.date ?? existing.date
      const keepPayday = input.paydayId ?? (input.date === undefined ? existing.paydayId : undefined)
      paydayId = resolvePayday(date, keepPayday)
    }
    db.update(transactions)
      .set({ ...input, paydayId })
      .where(eq(transactions.id, id))
      .run()
    return c.json(getOne(id))
  })

  r.delete('/:id', (c) => {
    const row = db.delete(transactions).where(eq(transactions.id, idParam(c))).returning().get()
    return row ? c.body(null, 204) : notFound('Transaction')
  })

  return r
}
