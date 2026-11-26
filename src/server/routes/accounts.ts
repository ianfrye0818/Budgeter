import { asc, eq } from 'drizzle-orm'
import { Hono } from 'hono'

import { accountCreate, accountUpdate, reorder } from '@shared/schemas'
import type { DB } from '../db'
import { accounts } from '../db/schema'
import { body, countRows, idParam, notFound } from './helpers'

/** /api/accounts — bank accounts and cards bills are paid from. */
export function accountRoutes(db: DB) {
  const r = new Hono()

  // List all accounts (archived included; the UI filters).
  r.get('/', (c) =>
    c.json(db.select().from(accounts).orderBy(asc(accounts.sortOrder), asc(accounts.name)).all()),
  )

  r.post('/', async (c) => {
    const input = await body(c, accountCreate)
    const sortOrder = input.sortOrder ?? countRows(db, accounts)
    const row = db.insert(accounts).values({ ...input, sortOrder }).returning().get()
    return c.json(row, 201)
  })

  r.patch('/:id', async (c) => {
    const id = idParam(c)
    const input = await body(c, accountUpdate)
    const row = db.update(accounts).set(input).where(eq(accounts.id, id)).returning().get()
    return row ? c.json(row) : notFound('Account')
  })

  // Allocations/transactions/payees referencing it fall back to "no account".
  r.delete('/:id', (c) => {
    const id = idParam(c)
    const row = db.delete(accounts).where(eq(accounts.id, id)).returning().get()
    return row ? c.body(null, 204) : notFound('Account')
  })

  r.post('/reorder', async (c) => {
    const { ids } = await body(c, reorder)
    db.transaction((tx) => {
      ids.forEach((id, i) => tx.update(accounts).set({ sortOrder: i }).where(eq(accounts.id, id)).run())
    })
    return c.body(null, 204)
  })

  return r
}
