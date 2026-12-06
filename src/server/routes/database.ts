import { Hono } from 'hono'

import { databaseReset } from '@shared/schemas'
import type { DB } from '../db'
import {
  DatabaseBackupError,
  exportDatabaseBuffer,
  getDatabaseSummary,
  previewDatabaseRestore,
  resetDatabase,
  restoreDatabaseFromBuffer,
} from '../services/database'
import { badRequest, body } from './helpers'

/** /api/database — export, restore, and reset the SQLite budget database. */
export function databaseRoutes(db: DB, { migrationsFolder }: { migrationsFolder?: string } = {}) {
  const r = new Hono()

  r.get('/summary', (c) => c.json(getDatabaseSummary(db)))

  r.get('/export', async () => {
    const buffer = await exportDatabaseBuffer(db.$client)
    const stamp = new Date().toISOString().slice(0, 10)
    const filename = `budgeter-backup-${stamp}.db`
    return new Response(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.sqlite3',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
      },
    })
  })

  r.post('/restore/preview', async (c) => {
    const buffer = Buffer.from(await c.req.arrayBuffer())
    try {
      return c.json(previewDatabaseRestore(buffer, migrationsFolder))
    } catch (e) {
      if (e instanceof DatabaseBackupError) badRequest(e.message)
      throw e
    }
  })

  r.post('/restore', async (c) => {
    const buffer = Buffer.from(await c.req.arrayBuffer())
    try {
      const summary = restoreDatabaseFromBuffer(db, buffer, migrationsFolder)
      return c.json({ summary })
    } catch (e) {
      if (e instanceof DatabaseBackupError) badRequest(e.message)
      throw e
    }
  })

  r.post('/reset', async (c) => {
    const options = await body(c, databaseReset)
    const summary = resetDatabase(db, options)
    return c.json({ summary })
  })

  return r
}
