import { asc, eq } from 'drizzle-orm'
import { Hono } from 'hono'

import { categoryCreate, categoryUpdate, reorder } from '@shared/schemas'
import type { DB } from '../db'
import { categories, payees } from '../db/schema'
import { body, conflict, countRows, idParam, notFound } from './helpers'

/** /api/categories — groups of payees (Housing, Utilities, ...). */
export function categoryRoutes(db: DB) {
  const r = new Hono()

  r.get('/', (c) =>
    c.json(db.select().from(categories).orderBy(asc(categories.sortOrder), asc(categories.name)).all()),
  )

  r.post('/', async (c) => {
    const input = await body(c, categoryCreate)
    const sortOrder = input.sortOrder ?? countRows(db, categories)
    const row = db.insert(categories).values({ ...input, sortOrder }).returning().get()
    return c.json(row, 201)
  })

  r.patch('/:id', async (c) => {
    const id = idParam(c)
    const input = await body(c, categoryUpdate)
    const row = db.update(categories).set(input).where(eq(categories.id, id)).returning().get()
    return row ? c.json(row) : notFound('Category')
  })

  // Only empty categories can be deleted; otherwise move or archive the payees first.
  r.delete('/:id', (c) => {
    const id = idParam(c)
    const used = db.select({ id: payees.id }).from(payees).where(eq(payees.categoryId, id)).get()
    if (used) conflict('This category still has payees. Move or delete them first, or archive the category.')
    const row = db.delete(categories).where(eq(categories.id, id)).returning().get()
    return row ? c.body(null, 204) : notFound('Category')
  })

  r.post('/reorder', async (c) => {
    const { ids } = await body(c, reorder)
    db.transaction((tx) => {
      ids.forEach((id, i) => tx.update(categories).set({ sortOrder: i }).where(eq(categories.id, id)).run())
    })
    return c.body(null, 204)
  })

  return r
}
