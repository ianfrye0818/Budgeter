/**
 * `npm run serve`: run the built app in a browser without Vite (after `npm run build`).
 * Also the Docker entry point, bundled to dist/server/prod.mjs by scripts/build-server.mjs.
 */
import path from 'node:path'

import { DEFAULT_DB_PATH, MIGRATIONS_DIR, ROOT_DIR } from './paths'
import { plaidSetupFromEnv } from './plaid-config'
import { startServer } from './serve'

const filename = process.env.BUDGET_DB_PATH ?? DEFAULT_DB_PATH
const host = process.env.HOST ?? '127.0.0.1'
const { setup: plaid, syncHours } = await plaidSetupFromEnv(process.env)
const server = await startServer({
  filename,
  migrationsFolder: MIGRATIONS_DIR,
  clientDir: path.join(ROOT_DIR, 'dist', 'client'),
  port: Number(process.env.PORT ?? 4173),
  hostname: host,
  plaid,
  plaidSyncHours: syncHours,
})
console.log(`Budgeter running at http://${host}:${server.port} (db: ${filename})`)
console.log('gateway' in plaid ? `Bank connections on: syncing every ${syncHours}h` : `Bank connections off: ${plaid.disabled}`)

// Close the database cleanly on `docker stop` / Ctrl+C.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    server.close()
    process.exit(0)
  })
}
