/**
 * Background bank downloads for the always-on server (Docker): every
 * connection is synced when its last sync is older than `everyHours`,
 * checked once an hour and shortly after start-up. Started only from
 * prod.ts, so tests, `npm run dev` and the Mac app never run it.
 */
import type { DB } from './db'
import { plaidItems } from './db/schema'
import { syncPlaid, type PlaidDeps } from './services/plaid'

const CHECK_EVERY_MS = 60 * 60 * 1000
const FIRST_CHECK_MS = 30 * 1000

export function startPlaidScheduler(db: DB, deps: PlaidDeps, everyHours: number, log: (msg: string) => void = console.log) {
  const due = () => {
    const cutoff = Date.now() - everyHours * 60 * 60 * 1000
    return db
      .select()
      .from(plaidItems)
      .all()
      .some((i) => !i.lastSyncedAt || Date.parse(i.lastSyncedAt) < cutoff)
  }
  const tick = async () => {
    try {
      if (!due()) return
      const r = await syncPlaid(db, deps)
      log(`Bank sync: ${r.created} new, ${r.matched} matched, ${r.updated} changed, ${r.removed} removed${r.errors.length ? `; ${r.errors.join('; ')}` : ''}`)
    } catch (e) {
      log(`Bank sync failed: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  const first = setTimeout(tick, FIRST_CHECK_MS)
  const timer = setInterval(tick, CHECK_EVERY_MS)
  first.unref()
  timer.unref()
  return () => {
    clearTimeout(first)
    clearInterval(timer)
  }
}
