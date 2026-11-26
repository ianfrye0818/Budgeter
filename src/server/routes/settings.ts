import { eq } from 'drizzle-orm'
import { Hono } from 'hono'

import { settingValue } from '@shared/schemas'
import type { DB } from '../db'
import { settings } from '../db/schema'
import { body } from './helpers'

/** /api/settings — small key/value preferences (e.g. snowball extra payment). */
export function settingRoutes(db: DB) {
  const r = new Hono()

  r.get('/', (c) => c.json(Object.fromEntries(db.select().from(settings).all().map((s) => [s.key, s.value]))))

  r.put('/:key', async (c) => {
    const key = c.req.param('key')
    const { value } = await body(c, settingValue)
    db.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } }).run()
    return c.json({ key, value })
  })

  r.delete('/:key', (c) => {
    db.delete(settings).where(eq(settings.key, c.req.param('key'))).run()
    return c.body(null, 204)
  })

  return r
}
