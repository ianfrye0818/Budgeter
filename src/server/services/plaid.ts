/**
 * Bank connections through Plaid: linking, mapping Plaid accounts to
 * Budgeter accounts, and downloading transactions with /transactions/sync.
 *
 * Downloads go through the same ingest path as QFX files (services/ingest.ts).
 * Pending transactions are skipped: they arrive once they post, like Quicken.
 */
import { and, count, eq, isNotNull } from 'drizzle-orm'
import { HTTPException } from 'hono/http-exception'

import { todayISO } from '@shared/dates'
import { dollarsToCents } from '@shared/money'
import type { PlaidMapRequest } from '@shared/schemas'
import type { Account, AccountType, IngestResult, PlaidItem, PlaidLinkedAccount, PlaidStatus, PlaidSyncResult } from '@shared/types'
import type { DB } from '../db'
import { accounts, plaidItems } from '../db/schema'
import { PlaidApiError, RELINK_CODES, type PlaidAccount, type PlaidGateway, type PlaidTransaction } from '../plaid-client'
import { decryptSecret, encryptSecret, SecretKeyError } from '../secrets'
import { addResults, ingestTransactions, modifyTransactions, removeTransactions, type IncomingTransaction } from './ingest'

export type PlaidDeps = {
  gateway: PlaidGateway
  secretKey: string
  /** Registered in the Plaid dashboard; needed for OAuth banks. */
  redirectUri: string | null
}

/** What the app was given at start-up: working Plaid settings, or why there aren't any. */
export type PlaidSetup = PlaidDeps | { disabled: string }

type ItemRow = typeof plaidItems.$inferSelect

const isDeps = (setup: PlaidSetup | undefined): setup is PlaidDeps => !!setup && 'gateway' in setup

export function requirePlaid(setup: PlaidSetup | undefined): PlaidDeps {
  if (!isDeps(setup)) throw new HTTPException(503, { message: setup?.disabled ?? 'Plaid isn’t set up on this server' })
  return setup
}

const PAGE_RETRIES = 3

// ---- Shapes -----------------------------------------------------------------

/** Plaid balances: positive for cards and loans means owed, so they flip to the account sign. */
function bankBalanceCents(a: PlaidAccount) {
  if (a.balances.current === null || a.balances.current === undefined) return null
  const cents = dollarsToCents(a.balances.current)
  return a.type === 'credit' || a.type === 'loan' ? -cents : cents
}

function accountType(a: { type: string; subtype?: string | null }): AccountType {
  if (a.type === 'credit') return 'credit'
  if (a.type === 'loan') return 'loan'
  return a.subtype === 'savings' || a.subtype === 'money market' || a.subtype === 'cd' ? 'savings' : 'checking'
}

type StoredAccount = Omit<PlaidLinkedAccount, 'accountId'>

const storedAccounts = (item: ItemRow): StoredAccount[] => (item.accountsJson ? JSON.parse(item.accountsJson) : [])

const toStored = (a: PlaidAccount): StoredAccount => ({
  plaidAccountId: a.account_id,
  name: a.official_name || a.name,
  mask: a.mask ?? null,
  type: a.type,
  subtype: a.subtype ?? null,
  balanceCents: bankBalanceCents(a),
})

function toItem(db: DB, item: ItemRow): PlaidItem {
  const mapped = new Map(
    db
      .select({ id: accounts.id, plaidAccountId: accounts.plaidAccountId })
      .from(accounts)
      .where(eq(accounts.plaidItemId, item.id))
      .all()
      .map((a) => [a.plaidAccountId, a.id]),
  )
  return {
    id: item.id,
    institutionName: item.institutionName,
    status: item.status,
    lastError: item.lastError,
    lastSyncedAt: item.lastSyncedAt,
    accounts: storedAccounts(item).map((a) => ({ ...a, accountId: mapped.get(a.plaidAccountId) ?? null })),
  }
}

function itemRow(db: DB, id: number) {
  const row = db.select().from(plaidItems).where(eq(plaidItems.id, id)).get()
  if (!row) throw new HTTPException(404, { message: 'Connection not found' })
  return row
}

function accessToken(deps: PlaidDeps, item: ItemRow) {
  try {
    return decryptSecret(item.accessTokenEnc, deps.secretKey)
  } catch (e) {
    if (e instanceof SecretKeyError) {
      throw new HTTPException(409, { message: `${item.institutionName ?? 'This bank'} needs to be linked again (its saved login can’t be read with this server’s secret key)` })
    }
    throw e
  }
}

function plaidFailure(e: unknown): never {
  if (e instanceof PlaidApiError) throw new HTTPException(502, { message: e.message })
  throw e
}

// ---- Status, link and exchange ----------------------------------------------------

export function plaidStatus(db: DB, setup: PlaidSetup | undefined): PlaidStatus {
  const items = db.select().from(plaidItems).all().map((i) => toItem(db, i))
  return isDeps(setup)
    ? { enabled: true, reason: null, items }
    : { enabled: false, reason: setup?.disabled ?? 'Plaid isn’t set up on this server', items }
}

/** A Link token: a new connection, or update mode (sign in again) for an existing one. */
export async function createLinkToken(db: DB, deps: PlaidDeps, itemId?: number) {
  const item = itemId ? itemRow(db, itemId) : null
  try {
    return await deps.gateway.createLinkToken({ accessToken: item ? accessToken(deps, item) : undefined, redirectUri: deps.redirectUri })
  } catch (e) {
    plaidFailure(e)
  }
}

/** Finish linking: keep the (encrypted) access token and list the item's accounts. */
export async function exchangePublicToken(
  db: DB,
  deps: PlaidDeps,
  input: { publicToken: string; institutionId?: string | null; institutionName?: string | null },
): Promise<PlaidItem> {
  let exchanged: { accessToken: string; itemId: string }
  let list: PlaidAccount[]
  try {
    exchanged = await deps.gateway.exchangePublicToken(input.publicToken)
    list = await deps.gateway.getAccounts(exchanged.accessToken)
  } catch (e) {
    plaidFailure(e)
  }
  const values = {
    accessTokenEnc: encryptSecret(exchanged.accessToken, deps.secretKey),
    institutionId: input.institutionId ?? null,
    institutionName: input.institutionName ?? null,
    accountsJson: JSON.stringify(list.map(toStored)),
    status: 'ok' as const,
    lastError: null,
  }
  const row = db
    .insert(plaidItems)
    .values({ itemId: exchanged.itemId, ...values })
    .onConflictDoUpdate({ target: plaidItems.itemId, set: values })
    .returning()
    .get()
  return toItem(db, row)
}

/**
 * Point a Plaid account at a Budgeter account (an existing one, a new one,
 * or none). The connection's sync then starts over so the account gets its
 * history from the register start date; repeats are skipped.
 */
export function mapPlaidAccount(db: DB, itemId: number, input: PlaidMapRequest): Account | null {
  const item = itemRow(db, itemId)
  const plaidAccount = storedAccounts(item).find((a) => a.plaidAccountId === input.plaidAccountId)
  if (!plaidAccount) throw new HTTPException(404, { message: 'That account isn’t part of this connection' })

  return db.transaction((tx) => {
    tx.update(accounts)
      .set({ plaidItemId: null, plaidAccountId: null })
      .where(eq(accounts.plaidAccountId, input.plaidAccountId))
      .run()
    tx.update(plaidItems).set({ cursor: null }).where(eq(plaidItems.id, itemId)).run()
    if (input.accountId === null) return null

    const link = {
      plaidItemId: itemId,
      plaidAccountId: input.plaidAccountId,
      institution: item.institutionName,
      mask: plaidAccount.mask,
      bankBalanceCents: plaidAccount.balanceCents,
      bankBalanceAt: new Date().toISOString(),
    }
    // By default the register starts today at the bank's current balance.
    const start = {
      registerStartDate: input.registerStartDate ?? todayISO(),
      openingBalanceCents: input.openingBalanceCents ?? plaidAccount.balanceCents ?? 0,
    }
    if (input.accountId === 'new') {
      return tx
        .insert(accounts)
        .values({
          name: input.name ?? `${item.institutionName ?? 'Bank'} ${plaidAccount.name}${plaidAccount.mask ? ` ${plaidAccount.mask}` : ''}`.slice(0, 80),
          type: input.type ?? accountType(plaidAccount),
          sortOrder: tx.select({ n: count() }).from(accounts).get()?.n ?? 0,
          ...link,
          ...start,
        })
        .returning()
        .get()
    }
    const existing = tx.select().from(accounts).where(eq(accounts.id, input.accountId)).get()
    if (!existing) throw new HTTPException(404, { message: 'Account not found' })
    return tx
      .update(accounts)
      .set({
        ...link,
        // An account that already has a start date keeps it unless a new one was given.
        registerStartDate: input.registerStartDate ?? existing.registerStartDate ?? start.registerStartDate,
        openingBalanceCents:
          input.openingBalanceCents ?? (existing.registerStartDate ? existing.openingBalanceCents : start.openingBalanceCents),
      })
      .where(eq(accounts.id, input.accountId))
      .returning()
      .get()
  })
}

/** Disconnect: tell Plaid (freeing one of the free connections) and forget the item. Registers are kept. */
export async function removePlaidItem(db: DB, deps: PlaidDeps, itemId: number) {
  const item = itemRow(db, itemId)
  try {
    await deps.gateway.removeItem(accessToken(deps, item))
  } catch (e) {
    // Already gone at Plaid: just forget it here.
    if (!(e instanceof PlaidApiError && (e.code === 'ITEM_NOT_FOUND' || e.code === 'INVALID_ACCESS_TOKEN'))) plaidFailure(e)
  }
  db.transaction((tx) => {
    tx.update(accounts).set({ plaidItemId: null, plaidAccountId: null }).where(eq(accounts.plaidItemId, itemId)).run()
    tx.delete(plaidItems).where(eq(plaidItems.id, itemId)).run()
  })
}

// ---- Sync -----------------------------------------------------------------------

const toIncoming = (t: PlaidTransaction): IncomingTransaction => ({
  externalId: t.transaction_id,
  date: t.date,
  // Plaid: positive = money out. Registers: negative = money out.
  amountCents: -dollarsToCents(t.amount),
  name: t.name ?? t.merchant_name ?? '',
  merchantName: t.merchant_name ?? null,
  bankCategory: t.personal_finance_category?.detailed ?? null,
  checkNumber: t.check_number ?? null,
  raw: t,
})

/** All pages since the saved cursor. Starts over if Plaid's data changed mid-way. */
async function fetchChanges(deps: PlaidDeps, token: string, cursor: string | null) {
  for (let attempt = 1; ; attempt++) {
    const out = { added: [] as PlaidTransaction[], modified: [] as PlaidTransaction[], removed: [] as string[], accounts: [] as PlaidAccount[], cursor }
    try {
      let next = cursor
      for (;;) {
        const page = await deps.gateway.syncTransactions(token, next)
        out.added.push(...page.added)
        out.modified.push(...page.modified)
        out.removed.push(...page.removed.map((r) => r.transaction_id))
        if (page.accounts?.length) out.accounts = page.accounts
        next = page.next_cursor
        if (!page.has_more) break
      }
      out.cursor = next
      return out
    } catch (e) {
      if (e instanceof PlaidApiError && e.code === 'TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION' && attempt < PAGE_RETRIES) continue
      throw e
    }
  }
}

const emptySync = (): PlaidSyncResult => ({ created: 0, matched: 0, duplicates: 0, updated: 0, removed: 0, beforeStart: 0, items: 0, errors: [] })

async function syncOne(db: DB, deps: PlaidDeps, item: ItemRow): Promise<PlaidSyncResult> {
  const result = emptySync()
  const label = item.institutionName ?? 'A bank'
  let changes: Awaited<ReturnType<typeof fetchChanges>>
  try {
    changes = await fetchChanges(deps, accessToken(deps, item), item.cursor)
  } catch (e) {
    const relink = e instanceof PlaidApiError && e.code !== null && RELINK_CODES.has(e.code)
    const keyProblem = e instanceof HTTPException && e.status === 409
    const message = e instanceof Error ? e.message : 'Sync failed'
    db.update(plaidItems)
      .set({ status: relink || keyProblem ? 'login_required' : 'error', lastError: message })
      .where(eq(plaidItems.id, item.id))
      .run()
    result.errors.push(`${label}: ${message}`)
    return result
  }

  const mapped = new Map(
    db
      .select()
      .from(accounts)
      .where(and(eq(accounts.plaidItemId, item.id), isNotNull(accounts.plaidAccountId)))
      .all()
      .map((a) => [a.plaidAccountId!, a]),
  )

  // Apply everything, and only then move the cursor, in one transaction.
  db.transaction((tx) => {
    const byAccount = new Map<number, IncomingTransaction[]>()
    for (const t of changes.added) {
      const account = mapped.get(t.account_id)
      if (!account || t.pending) continue
      byAccount.set(account.id, [...(byAccount.get(account.id) ?? []), toIncoming(t)])
    }
    let totals: IngestResult = result
    for (const [accountId, rows] of byAccount) totals = addResults(totals, ingestTransactions(tx, accountId, 'plaid', rows))
    totals.updated += modifyTransactions(
      tx,
      'plaid',
      changes.modified.flatMap((t) => {
        const account = mapped.get(t.account_id)
        return account && !t.pending ? [{ ...toIncoming(t), accountId: account.id }] : []
      }),
    )
    totals.removed += removeTransactions(tx, 'plaid', changes.removed)
    Object.assign(result, totals)

    const now = new Date().toISOString()
    for (const a of changes.accounts) {
      const account = mapped.get(a.account_id)
      const cents = bankBalanceCents(a)
      if (account && cents !== null) tx.update(accounts).set({ bankBalanceCents: cents, bankBalanceAt: now }).where(eq(accounts.id, account.id)).run()
    }
    tx.update(plaidItems)
      .set({
        cursor: changes.cursor,
        status: 'ok',
        lastError: null,
        lastSyncedAt: now,
        ...(changes.accounts.length ? { accountsJson: JSON.stringify(changes.accounts.map(toStored)) } : {}),
      })
      .where(eq(plaidItems.id, item.id))
      .run()
  })
  result.items = 1
  return result
}

/** One sync at a time per database; a second request waits for the running one. */
const running = new WeakMap<DB, Promise<PlaidSyncResult>>()

/** Download from every connection (or one). Errors are recorded per connection, not thrown. */
export function syncPlaid(db: DB, deps: PlaidDeps, itemId?: number): Promise<PlaidSyncResult> {
  const inFlight = running.get(db)
  if (inFlight) return inFlight
  const run = (async () => {
    const items = itemId ? [itemRow(db, itemId)] : db.select().from(plaidItems).all()
    let total = emptySync()
    for (const item of items) {
      const r = await syncOne(db, deps, item)
      total = { ...addResults(total, r), items: total.items + r.items, errors: [...total.errors, ...r.errors] }
    }
    return total
  })().finally(() => running.delete(db))
  running.set(db, run)
  return run
}
