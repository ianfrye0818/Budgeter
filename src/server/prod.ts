/** `npm run serve`: run the built app in a browser without Vite (after `npm run build`). */
import path from 'node:path'

import { DEFAULT_DB_PATH, MIGRATIONS_DIR, ROOT_DIR } from './paths'
import { startServer } from './serve'

const filename = process.env.BUDGET_DB_PATH ?? DEFAULT_DB_PATH
const { port } = await startServer({
  filename,
  migrationsFolder: MIGRATIONS_DIR,
  clientDir: path.join(ROOT_DIR, 'dist', 'client'),
  port: Number(process.env.PORT ?? 4173),
})
console.log(`Budgeter running at http://127.0.0.1:${port} (db: ${filename})`)
