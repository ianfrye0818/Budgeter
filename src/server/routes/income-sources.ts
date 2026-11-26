import { asc, eq } from 'drizzle-orm'
import { Hono } from 'hono'

import { incomeSourceCreate, incomeSourceUpdate, reorder } from '@shared/schemas'
import type { DB } from '../db'
import { incomeSources } from '../db/schema'
import { badRequest, body, countRows, idParam, notFound } from './helpers'

/** /api/income-sources — paychecks and their schedules. */
export function incomeSourceRoutes(db: DB) {
  const r = new Hono()

  r.get('/', (c) =>
    c.json(db.select().from(incomeSources).orderBy(asc(incomeSources.sortOrder), asc(incomeSources.name)).all()),
  )

  r.post('/', async (c) => {
    const input = await body(c, incomeSourceCreate)
    if (input.frequency !== 'none' && !input.anchorDate) badRequest('A recurring paycheck needs a pay date to start from')
    const sortOrder = input.sortOrder ?? countRows(db, incomeSources)
    const row = db.insert(incomeSources).values({ ...input, sortOrder }).returning().get()
    return c.json(row, 201)
  })

  r.patch('/:id', async (c) => {
    const id = idParam(c)
    const input = await body(c, incomeSourceUpdate)
    const existing = db.select().from(incomeSources).where(eq(incomeSources.id, id)).get()
    if (!existing) notFound('Income source')
    const merged = { ...existing, ...input }
    if (merged.frequency !== 'none' && !merged.anchorDate) {
      badRequest('A recurring paycheck needs a pay date to start from')
    }
    return c.json(db.update(incomeSources).set(input).where(eq(incomeSources.id, id)).returning().get())
  })

  // Removes this source's expected/actual income from every payday too.
  r.delete('/:id', (c) => {
    const id = idParam(c)
    const row = db.delete(incomeSources).where(eq(incomeSources.id, id)).returning().get()
    return row ? c.body(null, 204) : notFound('Income source')
  })

  r.post('/reorder', async (c) => {
    const { ids } = await body(c, reorder)
    db.transaction((tx) => {
      ids.forEach((id, i) => tx.update(incomeSources).set({ sortOrder: i }).where(eq(incomeSources.id, id)).run())
    })
    return c.body(null, 204)
  })

  return r
}
