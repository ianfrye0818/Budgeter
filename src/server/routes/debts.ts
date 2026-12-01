import { and, asc, eq, inArray } from 'drizzle-orm'
import { Hono } from 'hono'

import { todayISO } from '@shared/dates'
import { currentBalance, type Payment } from '@shared/debts'
import { debtCreate, debtUpdate, reorder, snapshotCreate } from '@shared/schemas'
import type { Debt } from '@shared/types'
import type { DB } from '../db'
import { allocations, debts, debtSnapshots, paydays, payees, transactions } from '../db/schema'
import { badRequest, body, countRows, idParam, notFound } from './helpers'

/** /api/debts — the debt snowball. */
export function debtRoutes(db: DB) {
  const r = new Hono()

  /** Payments made to each payee: transactions by date, quick actuals by payday date. */
  function paymentsByPayee(payeeIds: number[]) {
    const result = new Map<number, Payment[]>()
    if (!payeeIds.length) return result
    const txns = db
      .select({ payeeId: transactions.payeeId, paydayId: transactions.paydayId, date: transactions.date, cents: transactions.amountCents })
      .from(transactions)
      .where(inArray(transactions.payeeId, payeeIds))
      .all()
    const withTxns = new Set(txns.map((t) => `${t.paydayId}:${t.payeeId}`))
    const quick = db
      .select({ payeeId: allocations.payeeId, paydayId: allocations.paydayId, cents: allocations.actualCents, date: paydays.date })
      .from(allocations)
      .innerJoin(paydays, eq(paydays.id, allocations.paydayId))
      .where(inArray(allocations.payeeId, payeeIds))
      .all()
      .filter((a) => a.cents !== null && !withTxns.has(`${a.paydayId}:${a.payeeId}`))
    for (const p of [...txns, ...quick]) {
      const list = result.get(p.payeeId) ?? []
      list.push({ date: p.date, cents: p.cents ?? 0 })
      result.set(p.payeeId, list)
    }
    return result
  }

  function load(ids?: number[]): Debt[] {
    const rows = db
      .select()
      .from(debts)
      .where(ids ? inArray(debts.id, ids) : undefined)
      .orderBy(asc(debts.sortOrder), asc(debts.name))
      .all()
    if (!rows.length) return []
    const snaps = db
      .select()
      .from(debtSnapshots)
      .where(inArray(debtSnapshots.debtId, rows.map((d) => d.id)))
      .orderBy(asc(debtSnapshots.date))
      .all()
    const payments = paymentsByPayee(rows.flatMap((d) => (d.payeeId ? [d.payeeId] : [])))
    const today = todayISO()

    return rows.map((d) => {
      const snapshots = snaps.filter((s) => s.debtId === d.id).map(({ id, date, balanceCents }) => ({ id, date, balanceCents }))
      const bal = currentBalance(snapshots, d.payeeId ? (payments.get(d.payeeId) ?? []) : [], today)
      return {
        id: d.id,
        name: d.name,
        minPaymentCents: d.minPaymentCents,
        aprBps: d.aprBps,
        payeeId: d.payeeId,
        paidOffDate: d.paidOffDate,
        archived: d.archived,
        sortOrder: d.sortOrder,
        snapshots,
        balanceCents: d.paidOffDate ? 0 : bal.balanceCents,
        balanceAsOf: bal.asOf,
        paidSinceCents: bal.paidSinceCents,
        startingBalanceCents: snapshots[0]?.balanceCents ?? 0,
      }
    })
  }

  function assertPayee(payeeId: number | null | undefined) {
    if (payeeId && !db.select({ id: payees.id }).from(payees).where(eq(payees.id, payeeId)).get()) {
      badRequest('Unknown payee')
    }
  }

  r.get('/', (c) => c.json(load()))

  r.post('/', async (c) => {
    const { balanceCents, balanceDate, ...input } = await body(c, debtCreate)
    assertPayee(input.payeeId)
    const id = db.transaction((tx) => {
      const sortOrder = input.sortOrder ?? countRows(db, debts)
      const row = tx.insert(debts).values({ ...input, sortOrder }).returning().get()
      if (balanceCents !== undefined) {
        tx.insert(debtSnapshots).values({ debtId: row.id, date: balanceDate ?? todayISO(), balanceCents }).run()
      }
      return row.id
    })
    return c.json(load([id])[0], 201)
  })

  r.patch('/:id', async (c) => {
    const id = idParam(c)
    const input = await body(c, debtUpdate)
    assertPayee(input.payeeId)
    const row = db.update(debts).set(input).where(eq(debts.id, id)).returning().get()
    return row ? c.json(load([id])[0]) : notFound('Debt')
  })

  r.delete('/:id', (c) => {
    const row = db.delete(debts).where(eq(debts.id, idParam(c))).returning().get()
    return row ? c.body(null, 204) : notFound('Debt')
  })

  r.post('/reorder', async (c) => {
    const { ids } = await body(c, reorder)
    db.transaction((tx) => {
      ids.forEach((id, i) => tx.update(debts).set({ sortOrder: i }).where(eq(debts.id, id)).run())
    })
    return c.body(null, 204)
  })

  // Record a known balance (replaces one on the same date).
  r.post('/:id/snapshots', async (c) => {
    const debtId = idParam(c)
    const input = await body(c, snapshotCreate)
    if (!db.select({ id: debts.id }).from(debts).where(eq(debts.id, debtId)).get()) notFound('Debt')
    db.insert(debtSnapshots)
      .values({ debtId, ...input })
      .onConflictDoUpdate({ target: [debtSnapshots.debtId, debtSnapshots.date], set: { balanceCents: input.balanceCents } })
      .run()
    return c.json(load([debtId])[0], 201)
  })

  r.delete('/:id/snapshots/:snapshotId', (c) => {
    const debtId = idParam(c)
    const row = db
      .delete(debtSnapshots)
      .where(and(eq(debtSnapshots.id, idParam(c, 'snapshotId')), eq(debtSnapshots.debtId, debtId)))
      .returning()
      .get()
    return row ? c.body(null, 204) : notFound('Snapshot')
  })

  return r
}
