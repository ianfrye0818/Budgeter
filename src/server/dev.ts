/** Dev entry point: `npm run dev:api`. Vite proxies /api here. */
import { serve } from '@hono/node-server'

import { createApp } from './app'
import { openDb } from './db'
import { DEFAULT_DB_PATH, MIGRATIONS_DIR } from './paths'

const port = Number(process.env.API_PORT ?? 8787)
const filename = process.env.BUDGET_DB_PATH ?? DEFAULT_DB_PATH

const { db } = openDb({ filename, migrationsFolder: MIGRATIONS_DIR })

serve({ fetch: createApp(db, { migrationsFolder: MIGRATIONS_DIR }).fetch, hostname: '127.0.0.1', port }, (info) => {
  console.log(`API listening on http://127.0.0.1:${info.port} (db: ${filename})`)
})
