import path from 'node:path'

/** Project root (two levels up from src/server). */
export const ROOT_DIR = path.resolve(import.meta.dirname, '../..')

export const MIGRATIONS_DIR = path.join(ROOT_DIR, 'drizzle')

export const DEFAULT_DB_PATH = path.join(ROOT_DIR, 'data', 'budget.db')
