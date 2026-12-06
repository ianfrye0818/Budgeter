import { and, asc, eq, ne, or, isNotNull } from 'drizzle-orm'
import { Hono } from 'hono'

import { payeeCreate, payeeUpdate, reorder } from '@shared/schemas'
import type { DB } from '../db'
import { allocations, categories, payees, transactions } from '../db/schema'
import { badRequest, body, conflict, countRows, idParam, notFound } from './helpers'

/** /api/payees — budget lines: bills, spending buckets and sinking funds. */
export function payeeRoutes(db: DB) {
  const r = new Hono()

  function assertCategory(categoryId: number | undefined) {
    if (categoryId === undefined) return
    const exists = db.select({ id: categories.id }).from(categories).where(eq(categories.id, categoryId)).get()
    if (!exists) badRequest('Category does not exist')
  }

  r.get('/', (c) =>
    c.json(db.select().from(payees).orderBy(asc(payees.sortOrder), asc(payees.name)).all()),
  )

  /** A bill due every few months has to say which month it's (first) due. */
  function assertPeriodic(p: { defaultMode?: string; dueMonth?: number | null }) {
    if (p.defaultMode === 'periodic' && !p.dueMonth) badRequest('Pick a month this bill is due')
  }

  /**
   * A savings goal is always a sinking fund and needs a goal amount (D79).
   * Other modes don't keep a goal date.
   */
  function goalFields(p: { defaultMode?: string; defaultAmountCents?: number }) {
    if (p.defaultMode !== 'goal') return { goalDate: null }
    if (!p.defaultAmountCents || p.defaultAmountCents <= 0) badRequest('Enter a goal amount')
    return { isFund: true }
  }

  r.post('/', async (c) => {
    const input = await body(c, payeeCreate)
    assertCategory(input.categoryId)
    assertPeriodic(input)
    const sortOrder = input.sortOrder ?? countRows(db, payees)
    const row = db.insert(payees).values({ ...input, ...goalFields(input), sortOrder }).returning().get()
    return c.json(row, 201)
  })

  r.patch('/:id', async (c) => {
    const id = idParam(c)
    const input = await body(c, payeeUpdate)
    assertCategory(input.categoryId)
    const existing = db.select().from(payees).where(eq(payees.id, id)).get()
    if (!existing) notFound('Payee')
    assertPeriodic({ ...existing, ...input })
    const goal = goalFields({ ...existing, ...input })
    return c.json(db.update(payees).set({ ...input, ...goal }).where(eq(payees.id, id)).returning().get())
  })

  // Deleting would cascade-delete budget history, so only allow it when there is none.
  r.delete('/:id', (c) => {
    const id = idParam(c)
    const hasHistory =
      db
        .select({ id: allocations.id })
        .from(allocations)
        .where(
          and(
            eq(allocations.payeeId, id),
            or(ne(allocations.plannedCents, 0), isNotNull(allocations.actualCents)),
          ),
        )
        .get() ?? db.select({ id: transactions.id }).from(transactions).where(eq(transactions.payeeId, id)).get()
    if (hasHistory) conflict('This payee has budget history. Archive it instead so past months stay intact.')
    const row = db.delete(payees).where(eq(payees.id, id)).returning().get()
    return row ? c.body(null, 204) : notFound('Payee')
  })

  r.post('/reorder', async (c) => {
    const { ids } = await body(c, reorder)
    db.transaction((tx) => {
      ids.forEach((id, i) => tx.update(payees).set({ sortOrder: i }).where(eq(payees.id, id)).run())
    })
    return c.body(null, 204)
  })

  return r
}
