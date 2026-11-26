import { asc, eq } from 'drizzle-orm'
import { Hono } from 'hono'

import { actualsApplyRequest, actualsPreviewRequest } from '@shared/schemas'
import type { DB } from '../db'
import { importRules } from '../db/schema'
import { applyActuals, previewActuals } from '../services/actuals-import'
import { badRequest, body, idParam, notFound } from './helpers'

/** /api/actuals-import — bring monthly actuals in from a Quicken CSV export. */
export function actualsImportRoutes(db: DB) {
  const r = new Hono()

  // What's in the file and how each category/payee would map (nothing saved).
  r.post('/preview', async (c) => {
    const { csv } = await body(c, actualsPreviewRequest)
    const preview = previewActuals(db, csv)
    return 'error' in preview ? badRequest(preview.error) : c.json(preview)
  })

  // Save the mapping rules and import.
  r.post('/apply', async (c) => {
    const { csv, rules, fallbackPayeeId } = await body(c, actualsApplyRequest)
    const result = applyActuals(db, csv, rules, fallbackPayeeId)
    return 'error' in result ? badRequest(result.error) : c.json(result)
  })

  // Remembered rules, for reviewing or forgetting them.
  r.get('/rules', (c) =>
    c.json(db.select().from(importRules).orderBy(asc(importRules.kind), asc(importRules.label)).all()),
  )

  r.delete('/rules/:id', (c) => {
    const row = db.delete(importRules).where(eq(importRules.id, idParam(c))).returning().get()
    return row ? c.body(null, 204) : notFound('Rule')
  })

  return r
}
