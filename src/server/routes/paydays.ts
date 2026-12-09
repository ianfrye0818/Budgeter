import { eq } from 'drizzle-orm'
import { Hono } from 'hono'

import { daysBetween } from '@shared/dates'
import { allocationBatch, allocationUpsert, incomeUpsert, MAX_PAYDAY_MOVE_DAYS, paydayUpdate } from '@shared/schemas'
import type { DB } from '../db'
import { allocations, incomeSources, paydayIncome, paydays, payees, transactions } from '../db/schema'
import { writeAllocations } from '../services/plan'
import { resyncMonth } from '../services/register'
import { badRequest, body, conflict, idParam, notFound } from './helpers'

/** /api/paydays — one payday's income and allocations. */
export function paydayRoutes(db: DB) {
  const r = new Hono()

  function assertPayday(id: number) {
    const row = db.select().from(paydays).where(eq(paydays.id, id)).get()
    if (!row) notFound('Payday')
    return row
  }

  r.patch('/:id', async (c) => {
    const id = idParam(c)
    const { date, ...input } = await body(c, paydayUpdate)
    const existing = assertPayday(id)
    const changes: Partial<typeof paydays.$inferInsert> = { ...input }

    // Moving a payday (paid early/late for a holiday). It stays in its budget
    // month; we remember where the schedule had it so sync doesn't re-add it.
    if (date !== undefined && date !== existing.date) {
      const scheduled = existing.scheduledDate ?? existing.date
      if (Math.abs(daysBetween(scheduled, date)) > MAX_PAYDAY_MOVE_DAYS) {
        badRequest(`A payday can move at most ${MAX_PAYDAY_MOVE_DAYS} days from its scheduled date (${scheduled})`)
      }
      const taken = db.select({ id: paydays.id }).from(paydays).where(eq(paydays.date, date)).get()
      if (taken) conflict('There is already a payday on that date')
      changes.date = date
      changes.scheduledDate = date === scheduled ? null : scheduled
    }
    if (!Object.keys(changes).length) return c.json(existing)
    const row = db.transaction((tx) => {
      const updated = tx.update(paydays).set(changes).where(eq(paydays.id, id)).returning().get()
      // A moved payday can change which payday register spending and pay belong to.
      if (changes.date) resyncMonth(tx, existing.monthId)
      return updated
    })
    return c.json(row)
  })

  // Transactions would be lost, so a payday that has any can't be removed.
  r.delete('/:id', (c) => {
    const id = idParam(c)
    assertPayday(id)
    const hasTxns = db.select({ id: transactions.id }).from(transactions).where(eq(transactions.paydayId, id)).get()
    if (hasTxns) conflict('This payday has transactions. Move or delete them first.')
    db.delete(paydays).where(eq(paydays.id, id)).run()
    return c.body(null, 204)
  })

  // Set expected and/or actual income from one source on this payday.
  r.put('/:id/income/:sourceId', async (c) => {
    const paydayId = idParam(c)
    const incomeSourceId = idParam(c, 'sourceId')
    const input = await body(c, incomeUpsert)
    assertPayday(paydayId)
    if (!db.select({ id: incomeSources.id }).from(incomeSources).where(eq(incomeSources.id, incomeSourceId)).get()) {
      notFound('Income source')
    }
    const row = db
      .insert(paydayIncome)
      .values({ paydayId, incomeSourceId, ...input })
      .onConflictDoUpdate({ target: [paydayIncome.paydayId, paydayIncome.incomeSourceId], set: input })
      .returning()
      .get()
    return c.json(row)
  })

  // Set planned / quick actual / account override / note for one grid cell.
  r.put('/:id/allocations/:payeeId', async (c) => {
    const paydayId = idParam(c)
    const payeeId = idParam(c, 'payeeId')
    const input = await body(c, allocationUpsert)
    if (!Object.keys(input).length) badRequest('Nothing to update')
    assertPayday(paydayId)
    if (!db.select({ id: payees.id }).from(payees).where(eq(payees.id, payeeId)).get()) notFound('Payee')
    const row = db
      .insert(allocations)
      .values({ paydayId, payeeId, ...input })
      .onConflictDoUpdate({ target: [allocations.paydayId, allocations.payeeId], set: input })
      .returning()
      .get()
    return c.json(row)
  })

  // Set many planned amounts at once (split a bill, paste a row).
  r.put('/allocations', async (c) => {
    const { writes } = await body(c, allocationBatch)
    db.transaction((tx) => {
      for (const w of writes) {
        const ok =
          tx.select({ id: paydays.id }).from(paydays).where(eq(paydays.id, w.paydayId)).get() &&
          tx.select({ id: payees.id }).from(payees).where(eq(payees.id, w.payeeId)).get()
        if (!ok) badRequest('Unknown payday or payee')
      }
      writeAllocations(tx, writes)
    })
    return c.json({ changed: writes.length })
  })

  return r
}

