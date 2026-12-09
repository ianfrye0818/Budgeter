/**
 * Importing QFX/OFX statement files (Apple Card and other "Web Connect"
 * downloads) into account registers through the shared ingest path.
 *
 * Each account in the file is mapped to a Budgeter account once; the
 * mapping is remembered in accounts.ofx_account_key for the next file.
 */
import { and, eq, inArray } from 'drizzle-orm'

import { parseOfx, type OfxStatement } from '@shared/ofx'
import type { IngestResult, OfxPreview } from '@shared/types'
import type { DB } from '../db'
import { accounts, downloadedTransactions } from '../db/schema'
import { addResults, ingestTransactions, type IncomingTransaction } from './ingest'

const toIncoming = (s: OfxStatement): IncomingTransaction[] =>
  s.transactions.map((t) => ({
    externalId: t.fitId,
    date: t.date,
    amountCents: t.amountCents,
    name: t.name,
    checkNumber: t.checkNumber,
    raw: t,
  }))

function range(s: OfxStatement) {
  if (!s.transactions.length) return null
  const dates = s.transactions.map((t) => t.date).sort()
  return { from: dates[0], to: dates.at(-1)! }
}

export function previewOfx(db: DB, file: string): OfxPreview {
  const parsed = parseOfx(file)
  if (parsed.error) return { accounts: [], error: parsed.error }
  return {
    accounts: parsed.statements.map((s) => {
      const account = db.select().from(accounts).where(eq(accounts.ofxAccountKey, s.key)).get()
      const ids = s.transactions.map((t) => t.fitId)
      const duplicates =
        account && ids.length
          ? db
              .select({ id: downloadedTransactions.id })
              .from(downloadedTransactions)
              .where(
                and(
                  eq(downloadedTransactions.source, 'ofx'),
                  eq(downloadedTransactions.accountId, account.id),
                  inArray(downloadedTransactions.externalId, ids),
                ),
              )
              .all().length
          : 0
      const start = account?.registerStartDate
      return {
        key: s.key,
        mask: s.mask,
        type: s.type,
        rowCount: s.transactions.length,
        range: range(s),
        accountId: account?.id ?? null,
        duplicates,
        beforeStart: start ? s.transactions.filter((t) => t.date < start).length : 0,
        ledgerBalanceCents: s.ledgerBalanceCents,
      }
    }),
  }
}

export function applyOfx(db: DB, file: string, accountMap: Record<string, number>): IngestResult | { error: string } {
  const parsed = parseOfx(file)
  if (parsed.error) return { error: parsed.error }
  return db.transaction((tx) => {
    let result: IngestResult = { created: 0, matched: 0, duplicates: 0, updated: 0, removed: 0, beforeStart: 0 }
    for (const s of parsed.statements) {
      const accountId = accountMap[s.key]
      if (!accountId) continue
      const account = tx.select().from(accounts).where(eq(accounts.id, accountId)).get()
      if (!account) return { error: 'Unknown account' }
      // Remember the mapping (moving it off any other account).
      if (account.ofxAccountKey !== s.key) {
        tx.update(accounts).set({ ofxAccountKey: null }).where(eq(accounts.ofxAccountKey, s.key)).run()
        tx.update(accounts).set({ ofxAccountKey: s.key, mask: account.mask ?? s.mask }).where(eq(accounts.id, accountId)).run()
      }
      result = addResults(result, ingestTransactions(tx, accountId, 'ofx', toIncoming(s)))
      // The statement's balance, if it's newer than what the bank last told us.
      if (s.ledgerBalanceCents !== null && s.ledgerBalanceDate && (!account.bankBalanceAt || account.bankBalanceAt.slice(0, 10) <= s.ledgerBalanceDate)) {
        tx.update(accounts).set({ bankBalanceCents: s.ledgerBalanceCents, bankBalanceAt: s.ledgerBalanceDate }).where(eq(accounts.id, accountId)).run()
      }
    }
    return result
  })
}
