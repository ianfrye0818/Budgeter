import { count } from 'drizzle-orm'

import type { DB } from './index'
import { categories } from './schema'

/** Mirrors the section headers of the original spreadsheet. */
export const DEFAULT_CATEGORIES = [
  'Giving',
  'Savings',
  'Housing',
  'Utilities',
  'Food',
  'Transportation',
  'Clothing',
  'Medical / Health',
  'Personal',
  'Subscriptions',
  'Recreation',
  'Credit Cards / Loans',
]

/** On a brand-new database, add starter categories so the app isn't empty. */
export function seedDefaults(db: Pick<DB, 'select' | 'insert'>) {
  const [{ n }] = db.select({ n: count() }).from(categories).all()
  if (n > 0) return
  db.insert(categories)
    .values(DEFAULT_CATEGORIES.map((name, i) => ({ name, sortOrder: i })))
    .run()
}
