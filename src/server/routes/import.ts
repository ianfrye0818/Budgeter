import { Hono } from 'hono'

import { YEAR_MONTH_RE } from '@shared/dates'
import type { DB } from '../db'
import { applyImport, previewImport } from '../import/apply'
import { parseWorkbook } from '../import/xlsx'
import { badRequest } from './helpers'

const MAX_BYTES = 20 * 1024 * 1024

/**
 * /api/import — bring in the old spreadsheet. The client sends the .xlsx file
 * as the raw request body to both endpoints (nothing is stored in between).
 */
export function importRoutes(db: DB) {
  const r = new Hono()

  async function readWorkbook(body: ArrayBuffer) {
    if (!body.byteLength) badRequest('Choose an .xlsx file')
    if (body.byteLength > MAX_BYTES) badRequest('That file is too large')
    try {
      return await parseWorkbook(Buffer.from(body))
    } catch {
      badRequest('Could not read that file. Is it an .xlsx spreadsheet?')
    }
  }

  r.post('/preview', async (c) => {
    const parsed = await readWorkbook(await c.req.arrayBuffer())
    return c.json(previewImport(db, parsed))
  })

  // ?months=2026-06,2026-07&replace=1
  r.post('/apply', async (c) => {
    const parsed = await readWorkbook(await c.req.arrayBuffer())
    const monthsParam = c.req.query('months')
    const months = monthsParam ? monthsParam.split(',').filter((m) => YEAR_MONTH_RE.test(m)) : undefined
    return c.json(applyImport(db, parsed, { months, replaceMonths: c.req.query('replace') === '1' }))
  })

  return r
}
