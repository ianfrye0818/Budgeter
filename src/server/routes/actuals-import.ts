import { and, asc, desc, eq } from 'drizzle-orm'
import { Hono } from 'hono'

import { actualsApplyRequest, actualsPreviewRequest, rememberRule } from '@shared/schemas'
import type { DB } from '../db'
import { importFiles, importRules, incomeSources, payees } from '../db/schema'
import { applyActuals, previewActuals, ruleKey, saveRule } from '../services/actuals-import'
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
    const { csv, rules, fallbackPayeeId, fileName } = await body(c, actualsApplyRequest)
    const result = applyActuals(db, csv, rules, fallbackPayeeId, fileName)
    return 'error' in result ? badRequest(result.error) : c.json(result)
  })

  // Files imported before, newest first (without their contents).
  const fileSummary = {
    id: importFiles.id,
    fileName: importFiles.fileName,
    dateFrom: importFiles.dateFrom,
    dateTo: importFiles.dateTo,
    rowCount: importFiles.rowCount,
    transactionCount: importFiles.transactionCount,
    importedAt: importFiles.importedAt,
  }
  r.get('/files', (c) =>
    c.json(db.select(fileSummary).from(importFiles).orderBy(desc(importFiles.dateFrom), desc(importFiles.id)).all()),
  )

  // One file's contents, to re-open it and adjust its mappings.
  r.get('/files/:id', (c) => {
    const row = db.select().from(importFiles).where(eq(importFiles.id, idParam(c))).get()
    return row ? c.json(row) : notFound('Import')
  })

  // Remembered rules, for reviewing or forgetting them.
  r.get('/rules', (c) =>
    c.json(
      db
        .select()
        .from(importRules)
        .where(eq(importRules.source, 'quicken'))
        .orderBy(asc(importRules.kind), asc(importRules.label))
        .all(),
    ),
  )

  // Remember one mapping for next time (used when fixing an import after the fact).
  r.post('/rules', async (c) => {
    const input = await body(c, rememberRule)
    const key = ruleKey(input.kind, input.label)
    if (!key) badRequest('That name has no letters or numbers to match on')
    if (input.target !== 'ignore') {
      const table = input.target === 'payee' ? payees : incomeSources
      if (!input.targetId || !db.select().from(table).where(eq(table.id, input.targetId)).get()) {
        badRequest(input.target === 'payee' ? 'Unknown payee' : 'Unknown paycheck')
      }
    }
    const rule = { ...input, key, label: input.label || '(no category)', targetId: input.target === 'ignore' ? null : input.targetId }
    saveRule(db, rule)
    return c.json(
      db
        .select()
        .from(importRules)
        .where(and(eq(importRules.source, 'quicken'), eq(importRules.kind, rule.kind), eq(importRules.key, key)))
        .get(),
      201,
    )
  })

  r.delete('/rules/:id', (c) => {
    const row = db.delete(importRules).where(eq(importRules.id, idParam(c))).returning().get()
    return row ? c.body(null, 204) : notFound('Rule')
  })

  return r
}
