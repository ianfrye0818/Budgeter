import fs from 'node:fs'
import path from 'node:path'
import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'

import * as schema from './schema'
import { seedDefaults } from './seed'

export type DB = ReturnType<typeof drizzle<typeof schema>>

export type OpenDbOptions = {
  /** File path, or ':memory:' for tests. */
  filename: string
  /** Folder containing drizzle-kit SQL migrations. */
  migrationsFolder: string
  /** Insert starter categories into an empty database. Default true. */
  seed?: boolean
}

/** Open (creating if needed) the SQLite database and bring it up to date. */
export function openDb({ filename, migrationsFolder, seed = true }: OpenDbOptions) {
  if (filename !== ':memory:') fs.mkdirSync(path.dirname(filename), { recursive: true })

  const sqlite = new Database(filename)
  sqlite.pragma('journal_mode = WAL')
  sqlite.pragma('foreign_keys = ON')

  const db = drizzle(sqlite, { schema })
  migrate(db, { migrationsFolder })
  if (seed) seedDefaults(db)

  return { db, sqlite }
}

export { schema }
