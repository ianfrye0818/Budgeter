/** Dev entry point: `npm run dev:api`. Vite proxies /api here. */
import { serve } from '@hono/node-server'

import { createApp } from './app'
import { openDb } from './db'
import { DEFAULT_DB_PATH, MIGRATIONS_DIR } from './paths'
import { plaidSetupFromEnv } from './plaid-config'

// Local secrets (Plaid keys etc.) live in .env, which git and Docker builds ignore.
try {
  process.loadEnvFile()
} catch {
  // No .env: bank connections stay off.
}

const port = Number(process.env.API_PORT ?? 8787)
const filename = process.env.BUDGET_DB_PATH ?? DEFAULT_DB_PATH

const { db } = openDb({ filename, migrationsFolder: MIGRATIONS_DIR })
// Bank connections work in dev too (use PLAID_ENV=sandbox); there's no background sync, use "Sync now".
const { setup: plaid } = await plaidSetupFromEnv(process.env)

serve({ fetch: createApp(db, { migrationsFolder: MIGRATIONS_DIR, plaid }).fetch, hostname: '127.0.0.1', port }, (info) => {
  console.log(`API listening on http://127.0.0.1:${info.port} (db: ${filename})`)
})
