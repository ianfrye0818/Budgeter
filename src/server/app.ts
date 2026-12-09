/**
 * The HTTP API.
 *
 * Hono quick reference (it reads a lot like Express):
 *   app.get('/path', (c) => c.json(data))   // c = request/response context
 *   c.req.param('id')                        // route params
 *   await c.req.json()                       // request body
 *   app.route('/prefix', subApp)             // mount a group of routes
 */
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { ZodError } from 'zod'

import { requireAuth } from './auth'
import type { DB } from './db'
import type { PlaidSetup } from './services/plaid'
import { accountRoutes } from './routes/accounts'
import { actualsImportRoutes } from './routes/actuals-import'
import { authRoutes } from './routes/auth'
import { categoryRoutes } from './routes/categories'
import { databaseRoutes } from './routes/database'
import { debtRoutes } from './routes/debts'
import { fundRoutes } from './routes/funds'
import { importRoutes } from './routes/import'
import { incomeSourceRoutes } from './routes/income-sources'
import { monthRoutes } from './routes/months'
import { ofxImportRoutes } from './routes/ofx-import'
import { plaidRoutes } from './routes/plaid'
import { paydayRoutes } from './routes/paydays'
import { registerRoutes } from './routes/register'
import { settingRoutes } from './routes/settings'
import { transactionRoutes } from './routes/transactions'
import { trendRoutes } from './routes/trends'
import { payeeRoutes } from './routes/payees'

export type CreateAppOptions = {
  /** Require a signed-in account for all API routes except /health and /auth/*. Default true. */
  auth?: boolean
  /** Folder containing drizzle-kit SQL migrations (used to upgrade older backups on restore). */
  migrationsFolder?: string
  /** Plaid settings (Docker server only). Omitted = bank connections are off. */
  plaid?: PlaidSetup
}

export function createApp(db: DB, options: CreateAppOptions = {}) {
  const authEnabled = options.auth ?? true
  const api = new Hono()

  api.get('/health', (c) => c.json({ ok: true }))
  api.route('/auth', authRoutes(db, { authEnabled }))

  if (authEnabled) {
    api.use('*', requireAuth(db))
  }

  api.route('/accounts', accountRoutes(db))
  api.route('/categories', categoryRoutes(db))
  api.route('/payees', payeeRoutes(db))
  api.route('/income-sources', incomeSourceRoutes(db))
  api.route('/months', monthRoutes(db))
  api.route('/paydays', paydayRoutes(db))
  api.route('/transactions', transactionRoutes(db))
  api.route('/trends', trendRoutes(db))
  api.route('/funds', fundRoutes(db))
  api.route('/debts', debtRoutes(db))
  api.route('/settings', settingRoutes(db))
  api.route('/database', databaseRoutes(db, { migrationsFolder: options.migrationsFolder }))
  api.route('/import', importRoutes(db))
  api.route('/actuals-import', actualsImportRoutes(db))
  api.route('/register', registerRoutes(db))
  api.route('/ofx-import', ofxImportRoutes(db))
  api.route('/plaid', plaidRoutes(db, options.plaid))

  const app = new Hono()
  app.route('/api', api)

  // Turn thrown errors into JSON the client can show.
  app.onError((err, c) => {
    if (err instanceof ZodError) {
      const first = err.issues[0]
      const where = first?.path.length ? `${first.path.join('.')}: ` : ''
      return c.json({ error: `${where}${first?.message ?? 'Invalid request'}`, issues: err.issues }, 400)
    }
    if (err instanceof HTTPException) {
      return c.json({ error: err.message }, err.status)
    }
    if (err instanceof Error && /UNIQUE constraint failed/.test(err.message)) {
      return c.json({ error: 'That name is already in use.' }, 409)
    }
    console.error(err)
    return c.json({ error: 'Something went wrong' }, 500)
  })

  return app
}
