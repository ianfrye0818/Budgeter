/**
 * Account registers: entries, their split lines, transfers between
 * accounts, and the budget postings derived from them.
 *
 * Amounts use the bank's sign (negative = money out). Each `budget` split
 * whose month has been started on the Weekly Plan has exactly one row in
 * `transactions` (linked by split_id, positive = spent), so the plan,
 * funds, debts and trends see register spending without knowing about
 * registers. `income` splits set the paycheck's pay received on the nearest
 * payday. Those derived rows are written only from here.
 */
import { and, asc, desc, eq, gte, inArray, lte, ne, or, sql, type SQL } from 'drizzle-orm'
import { HTTPException } from 'hono/http-exception'

import { addDays, daysBetween, monthEnd, monthStart, type ISODate, type YearMonth } from '@shared/dates'
import { budgetCents, registerBalances, splitsError, wholeSplit } from '@shared/register'
import type { SplitInput } from '@shared/schemas'
import type {
  Account,
  ClearedState,
  DownloadedTransaction,
  MemorizedPayee,
  RegisterEntry,
  RegisterSplit,
  RegisterView,
  ReviewList,
  ReviewStatus,
} from '@shared/types'
import type { DB } from '../db'
import {
  accounts,
  downloadedTransactions,
  incomeSources,
  paydayIncome,
  paydays,
  payees,
  registerEntries,
  registerSplits,
  transactions,
} from '../db/schema'
import { INCOME_WINDOW_DAYS, nearestPayday, paydayForDate } from './plan'

export type Tx = Parameters<Parameters<DB['transaction']>[0]>[0]
export type Conn = DB | Tx

/** How far apart the two sides of a transfer can be dated and still pair up. */
export const TRANSFER_WINDOW_DAYS = 5

/** Source label on budget postings made from register splits. */
export const POSTING_SOURCE = 'register'

export type EntryInput = {
  date: ISODate
  payeeName?: string
  amountCents: number
  checkNumber?: string | null
  memo?: string | null
  cleared?: ClearedState
  splits?: SplitInput[]
}

const fail = (message: string): never => {
  throw new HTTPException(400, { message })
}

type EntryRow = typeof registerEntries.$inferSelect
type SplitRow = typeof registerSplits.$inferSelect

// ---- Reading ----------------------------------------------------------------

const toSplit = (s: SplitRow): RegisterSplit => ({
  id: s.id,
  amountCents: s.amountCents,
  kind: s.kind,
  payeeId: s.payeeId,
  incomeSourceId: s.incomeSourceId,
  transferAccountId: s.transferAccountId,
  memo: s.memo,
})

export const toDownload = (d: typeof downloadedTransactions.$inferSelect): DownloadedTransaction => ({
  id: d.id,
  accountId: d.accountId,
  source: d.source,
  date: d.date,
  amountCents: d.amountCents,
  name: d.name,
  merchantName: d.merchantName,
  bankCategory: d.bankCategory,
  checkNumber: d.checkNumber,
  removed: !!d.removedAt,
})

/** Entries matching `where`, with their splits and download. */
export function loadEntries(db: Conn, where: SQL | undefined): RegisterEntry[] {
  const rows = db.select().from(registerEntries).where(where).orderBy(asc(registerEntries.date), asc(registerEntries.id)).all()
  if (!rows.length) return []
  const ids = rows.map((r) => r.id)
  const splitsBy = new Map<number, RegisterSplit[]>()
  const downloadBy = new Map<number, DownloadedTransaction>()
  // Chunked to stay well under SQLite's parameter limit on long registers.
  for (let i = 0; i < ids.length; i += 500) {
    const chunk = ids.slice(i, i + 500)
    for (const s of db
      .select()
      .from(registerSplits)
      .where(inArray(registerSplits.entryId, chunk))
      .orderBy(asc(registerSplits.sortOrder), asc(registerSplits.id))
      .all()) {
      const list = splitsBy.get(s.entryId) ?? []
      list.push(toSplit(s))
      splitsBy.set(s.entryId, list)
    }
    for (const d of db.select().from(downloadedTransactions).where(inArray(downloadedTransactions.entryId, chunk)).all()) {
      downloadBy.set(d.entryId!, toDownload(d))
    }
  }
  return rows.map((r) => ({
    id: r.id,
    accountId: r.accountId,
    date: r.date,
    payeeName: r.payeeName,
    amountCents: r.amountCents,
    checkNumber: r.checkNumber,
    memo: r.memo,
    reviewStatus: r.reviewStatus,
    cleared: r.cleared,
    transferEntryId: r.transferEntryId,
    bankRemoved: r.bankRemoved,
    splits: splitsBy.get(r.id) ?? [],
    download: downloadBy.get(r.id) ?? null,
  }))
}

export function getEntry(db: Conn, id: number): RegisterEntry | null {
  return loadEntries(db, eq(registerEntries.id, id))[0] ?? null
}

function entryRow(db: Conn, id: number): EntryRow {
  const row = db.select().from(registerEntries).where(eq(registerEntries.id, id)).get()
  if (!row) throw new HTTPException(404, { message: 'Entry not found' })
  return row
}

export function getAccount(db: Conn, id: number): Account {
  const row = db.select().from(accounts).where(eq(accounts.id, id)).get()
  if (!row) throw new HTTPException(404, { message: 'Account not found' })
  return row
}

/** An account's register with running balances. `from`/`to` limit the rows returned, not the balances. */
export function registerView(db: Conn, accountId: number, range: { from?: ISODate; to?: ISODate } = {}): RegisterView {
  const account = getAccount(db, accountId)
  const { rows, balances } = registerBalances(
    account.openingBalanceCents,
    loadEntries(db, eq(registerEntries.accountId, accountId)),
    { cents: account.bankBalanceCents, at: account.bankBalanceAt },
  )
  const entries = rows.filter((r) => (!range.from || r.date >= range.from) && (!range.to || r.date <= range.to))
  return { account, entries, balances }
}

/** Everything waiting for review, across accounts (plus reviewed entries the bank withdrew). */
export function reviewList(db: Conn): ReviewList {
  const entries = loadEntries(db, or(ne(registerEntries.reviewStatus, 'reviewed'), eq(registerEntries.bankRemoved, true)))
  const names = new Map(db.select({ id: accounts.id, name: accounts.name }).from(accounts).all().map((a) => [a.id, a.name]))
  const counts = { manual: 0, matched: 0, new: 0, bankRemoved: 0 }
  for (const e of entries) {
    if (e.reviewStatus !== 'reviewed') counts[e.reviewStatus]++
    if (e.bankRemoved) counts.bankRemoved++
  }
  return {
    entries: entries.map((e) => ({ ...e, accountName: names.get(e.accountId) ?? '' })).reverse(),
    counts,
  }
}

// ---- Validation ---------------------------------------------------------------

function validateSplits(db: Conn, accountId: number, amountCents: number, splits: SplitInput[]) {
  const error = splitsError(
    amountCents,
    splits.map((s) => ({ ...s, kind: s.kind })),
    accountId,
  )
  if (error) fail(error)
  for (const s of splits) {
    if (s.kind === 'budget' && !db.select({ id: payees.id }).from(payees).where(eq(payees.id, s.payeeId!)).get()) {
      fail('Unknown budget line')
    }
    if (s.kind === 'income' && !db.select({ id: incomeSources.id }).from(incomeSources).where(eq(incomeSources.id, s.incomeSourceId!)).get()) {
      fail('Unknown paycheck')
    }
    if (s.kind === 'transfer' && !db.select({ id: accounts.id }).from(accounts).where(eq(accounts.id, s.transferAccountId!)).get()) {
      fail('Unknown transfer account')
    }
  }
}

/** Only the fields that matter for each kind, so stale ids don't linger. */
function splitValues(entryId: number, s: SplitInput, i: number): typeof registerSplits.$inferInsert {
  return {
    entryId,
    amountCents: s.amountCents,
    kind: s.kind,
    payeeId: s.kind === 'budget' ? s.payeeId! : null,
    incomeSourceId: s.kind === 'income' ? s.incomeSourceId! : null,
    transferAccountId: s.kind === 'transfer' ? s.transferAccountId! : null,
    memo: s.memo ?? null,
    sortOrder: i,
  }
}

// ---- Budget postings and pay received ---------------------------------------------

/** Write, move or remove the budget posting of each of an entry's splits. */
export function syncPostings(db: Conn, entryId: number) {
  const entry = db.select().from(registerEntries).where(eq(registerEntries.id, entryId)).get()
  if (!entry) return
  for (const s of db.select().from(registerSplits).where(eq(registerSplits.entryId, entryId)).all()) {
    const existing = db.select({ id: transactions.id }).from(transactions).where(eq(transactions.splitId, s.id)).get()
    const paydayId = s.kind === 'budget' && s.payeeId && s.amountCents !== 0 ? paydayForDate(db, entry.date) : null
    if (!paydayId) {
      if (existing) db.delete(transactions).where(eq(transactions.id, existing.id)).run()
      continue
    }
    const values = {
      date: entry.date,
      paydayId,
      payeeId: s.payeeId!,
      accountId: entry.accountId,
      amountCents: budgetCents(s.amountCents),
      memo: [entry.payeeName, s.memo ?? entry.memo].filter(Boolean).join(' · ') || null,
      source: POSTING_SOURCE,
      sourcePayee: entry.payeeName || null,
      splitId: s.id,
    }
    if (existing) db.update(transactions).set(values).where(eq(transactions.id, existing.id)).run()
    else db.insert(transactions).values(values).run()
  }
}

/** "paydayId:sourceId" for each income split of these entries. */
function incomeKeys(db: Conn, entryIds: number[]) {
  const keys = new Set<string>()
  if (!entryIds.length) return keys
  const rows = db
    .select({ date: registerEntries.date, sourceId: registerSplits.incomeSourceId })
    .from(registerSplits)
    .innerJoin(registerEntries, eq(registerEntries.id, registerSplits.entryId))
    .where(and(inArray(registerSplits.entryId, entryIds), eq(registerSplits.kind, 'income')))
    .all()
  for (const r of rows) {
    const paydayId = r.sourceId ? nearestPayday(db, r.date) : null
    if (paydayId) keys.add(`${paydayId}:${r.sourceId}`)
  }
  return keys
}

/**
 * Pay received for each paycheck/payday = the income splits nearest that
 * payday. When none are left, pay received goes back to empty.
 */
function recomputeIncome(db: Conn, keys: Set<string>) {
  for (const key of keys) {
    const [paydayId, sourceId] = key.split(':').map(Number)
    const payday = db.select().from(paydays).where(eq(paydays.id, paydayId)).get()
    if (!payday) continue
    const rows = db
      .select({ date: registerEntries.date, cents: registerSplits.amountCents })
      .from(registerSplits)
      .innerJoin(registerEntries, eq(registerEntries.id, registerSplits.entryId))
      .where(
        and(
          eq(registerSplits.kind, 'income'),
          eq(registerSplits.incomeSourceId, sourceId),
          gte(registerEntries.date, addDays(payday.date, -INCOME_WINDOW_DAYS)),
          lte(registerEntries.date, addDays(payday.date, INCOME_WINDOW_DAYS)),
        ),
      )
      .all()
      .filter((r) => nearestPayday(db, r.date) === paydayId)
    const actualCents = rows.length ? rows.reduce((s, r) => s + r.cents, 0) : null
    if (actualCents === null) {
      db.update(paydayIncome)
        .set({ actualCents: null })
        .where(and(eq(paydayIncome.paydayId, paydayId), eq(paydayIncome.incomeSourceId, sourceId)))
        .run()
    } else {
      db.insert(paydayIncome)
        .values({ paydayId, incomeSourceId: sourceId, expectedCents: 0, actualCents })
        .onConflictDoUpdate({ target: [paydayIncome.paydayId, paydayIncome.incomeSourceId], set: { actualCents } })
        .run()
    }
  }
}

/**
 * Re-derive postings and pay received for every register entry in a month.
 * Call after a month is started or its paydays change.
 */
export function resyncMonth(db: Conn, ym: YearMonth) {
  const ids = db
    .select({ id: registerEntries.id })
    .from(registerEntries)
    .where(and(gte(registerEntries.date, addDays(monthStart(ym), -INCOME_WINDOW_DAYS)), lte(registerEntries.date, addDays(monthEnd(ym), INCOME_WINDOW_DAYS))))
    .all()
    .map((r) => r.id)
  for (const id of ids) syncPostings(db, id)
  recomputeIncome(db, incomeKeys(db, ids))
}

// ---- Writing ----------------------------------------------------------------

/** Replace an entry's split lines and re-derive what depends on them. */
function replaceSplits(db: Conn, entryId: number, splits: SplitInput[]) {
  const before = incomeKeys(db, [entryId])
  // Deleting splits cascades to their budget postings.
  db.delete(registerSplits).where(eq(registerSplits.entryId, entryId)).run()
  splits.forEach((s, i) => db.insert(registerSplits).values(splitValues(entryId, s, i)).run())
  syncPostings(db, entryId)
  recomputeIncome(db, new Set([...before, ...incomeKeys(db, [entryId])]))
}

const hasDownload = (db: Conn, entryId: number) =>
  !!db.select({ id: downloadedTransactions.id }).from(downloadedTransactions).where(eq(downloadedTransactions.entryId, entryId)).get()

const transferSplit = (db: Conn, entryId: number) => {
  const splits = db.select().from(registerSplits).where(eq(registerSplits.entryId, entryId)).all()
  return splits.length === 1 && splits[0].kind === 'transfer' ? splits[0] : null
}

/**
 * Break a transfer link. The other side is deleted if it was only ever
 * typed in (nothing from the bank backs it); otherwise it stays, uncategorized.
 */
function unlinkTransfer(db: Conn, entry: EntryRow) {
  if (!entry.transferEntryId) return
  const other = db.select().from(registerEntries).where(eq(registerEntries.id, entry.transferEntryId)).get()
  db.update(registerEntries).set({ transferEntryId: null }).where(eq(registerEntries.id, entry.id)).run()
  if (!other) return
  db.update(registerEntries).set({ transferEntryId: null }).where(eq(registerEntries.id, other.id)).run()
  if (!hasDownload(db, other.id) && other.cleared === 'uncleared') {
    db.delete(registerEntries).where(eq(registerEntries.id, other.id)).run()
  } else {
    replaceSplits(db, other.id, wholeSplit(other.amountCents))
  }
}

/**
 * Pair a transfer entry with the other account's side: an opposite-amount
 * entry there within a few days, or a new hand-typed one (which that
 * account's download will match later, as in Quicken).
 */
export function linkTransfer(db: Conn, entryId: number) {
  const entry = entryRow(db, entryId)
  const split = transferSplit(db, entryId)
  const current = entry.transferEntryId
    ? db.select().from(registerEntries).where(eq(registerEntries.id, entry.transferEntryId)).get()
    : undefined

  if (!split) {
    if (entry.transferEntryId) unlinkTransfer(db, entry)
    return
  }
  const otherAccountId = split.transferAccountId!

  if (current && current.accountId === otherAccountId) {
    // Keep a typed-in other side in step with this one.
    if (!hasDownload(db, current.id) && current.cleared === 'uncleared') {
      db.update(registerEntries)
        .set({ date: entry.date, amountCents: -entry.amountCents, payeeName: entry.payeeName })
        .where(eq(registerEntries.id, current.id))
        .run()
      db.update(registerSplits).set({ amountCents: -entry.amountCents }).where(eq(registerSplits.entryId, current.id)).run()
    }
    return
  }
  if (current) unlinkTransfer(db, { ...entry })

  const candidate = db
    .select()
    .from(registerEntries)
    .where(
      and(
        eq(registerEntries.accountId, otherAccountId),
        eq(registerEntries.amountCents, -entry.amountCents),
        sql`${registerEntries.transferEntryId} is null`,
        ne(registerEntries.id, entry.id),
        gte(registerEntries.date, addDays(entry.date, -TRANSFER_WINDOW_DAYS)),
        lte(registerEntries.date, addDays(entry.date, TRANSFER_WINDOW_DAYS)),
      ),
    )
    .all()
    .sort((a, b) => Math.abs(daysBetween(entry.date, a.date)) - Math.abs(daysBetween(entry.date, b.date)) || a.id - b.id)[0]

  const otherSplit: SplitInput = { amountCents: -entry.amountCents, kind: 'transfer', transferAccountId: entry.accountId }
  let otherId: number
  if (candidate) {
    otherId = candidate.id
    db.update(registerEntries).set({ transferEntryId: entry.id }).where(eq(registerEntries.id, otherId)).run()
    replaceSplits(db, otherId, [otherSplit])
  } else {
    otherId = db
      .insert(registerEntries)
      .values({
        accountId: otherAccountId,
        date: entry.date,
        payeeName: entry.payeeName,
        amountCents: -entry.amountCents,
        memo: entry.memo,
        reviewStatus: 'manual',
        cleared: 'uncleared',
        transferEntryId: entry.id,
      })
      .returning({ id: registerEntries.id })
      .get().id
    db.insert(registerSplits).values(splitValues(otherId, otherSplit, 0)).run()
  }
  db.update(registerEntries).set({ transferEntryId: otherId }).where(eq(registerEntries.id, entry.id)).run()
}

/** Add an entry to an account's register. Returns its id. */
export function createEntry(
  db: Conn,
  accountId: number,
  input: EntryInput,
  opts: { reviewStatus?: ReviewStatus; cleared?: ClearedState } = {},
): number {
  getAccount(db, accountId)
  const splits = input.splits ?? wholeSplit(input.amountCents)
  validateSplits(db, accountId, input.amountCents, splits)
  const id = db
    .insert(registerEntries)
    .values({
      accountId,
      date: input.date,
      payeeName: input.payeeName ?? '',
      amountCents: input.amountCents,
      checkNumber: input.checkNumber ?? null,
      memo: input.memo ?? null,
      reviewStatus: opts.reviewStatus ?? 'manual',
      cleared: opts.cleared ?? input.cleared ?? 'uncleared',
    })
    .returning({ id: registerEntries.id })
    .get().id
  replaceSplits(db, id, splits)
  linkTransfer(db, id)
  return id
}

/** Change an entry. Changing the amount of a split entry needs new split lines too. */
export function updateEntry(db: Conn, id: number, input: Partial<EntryInput>) {
  const existing = entryRow(db, id)
  const amountCents = input.amountCents ?? existing.amountCents
  let splits = input.splits
  if (!splits && amountCents !== existing.amountCents) {
    const current = db.select().from(registerSplits).where(eq(registerSplits.entryId, id)).all()
    if (current.length > 1) fail('This entry is split: change the split lines along with the amount')
    const s = current[0]
    splits = s
      ? [{ amountCents, kind: s.kind, payeeId: s.payeeId, incomeSourceId: s.incomeSourceId, transferAccountId: s.transferAccountId, memo: s.memo }]
      : wholeSplit(amountCents)
  }
  if (splits) validateSplits(db, existing.accountId, amountCents, splits)

  const before = incomeKeys(db, [id])
  const { splits: _ignored, ...fields } = input
  void _ignored
  db.update(registerEntries)
    .set({ ...fields, amountCents })
    .where(eq(registerEntries.id, id))
    .run()
  if (splits) replaceSplits(db, id, splits)
  else syncPostings(db, id)
  recomputeIncome(db, new Set([...before, ...incomeKeys(db, [id])]))
  linkTransfer(db, id)
}

/** Delete an entry (and a typed-in transfer counterpart). Its download, if any, stays and won't re-import. */
export function deleteEntry(db: Conn, id: number) {
  const entry = entryRow(db, id)
  const before = incomeKeys(db, [id])
  unlinkTransfer(db, entry)
  db.delete(registerEntries).where(eq(registerEntries.id, id)).run()
  recomputeIncome(db, before)
}

/** Accept entries: they lose their review icon. Returns how many changed. */
export function acceptEntries(db: Conn, ids: number[]) {
  let n = 0
  for (let i = 0; i < ids.length; i += 500) {
    n += db
      .update(registerEntries)
      .set({ reviewStatus: 'reviewed', bankRemoved: false })
      .where(and(inArray(registerEntries.id, ids.slice(i, i + 500)), or(ne(registerEntries.reviewStatus, 'reviewed'), eq(registerEntries.bankRemoved, true))))
      .returning({ id: registerEntries.id })
      .all().length
  }
  return n
}

/**
 * Reconcile against a statement: the checked entries plus what was already
 * reconciled must come to the statement balance. Then they're marked reconciled.
 */
export function reconcileAccount(
  db: Conn,
  accountId: number,
  input: { statementDate: ISODate; statementBalanceCents: number; entryIds: number[] },
) {
  const account = getAccount(db, accountId)
  const entries = db.select().from(registerEntries).where(eq(registerEntries.accountId, accountId)).all()
  const reconciled = entries.filter((e) => e.cleared === 'reconciled').reduce((s, e) => s + e.amountCents, account.openingBalanceCents)
  const wanted = new Set(input.entryIds)
  const inAccount = new Set(entries.map((e) => e.id))
  if ([...wanted].some((id) => !inAccount.has(id))) fail('Some checked entries aren’t in this account')
  const checked = entries.filter((e) => wanted.has(e.id) && e.cleared !== 'reconciled')
  if (checked.some((e) => e.date > input.statementDate)) fail('An entry dated after the statement date was checked')
  const difference = input.statementBalanceCents - checked.reduce((s, e) => s + e.amountCents, reconciled)
  if (difference !== 0) return { reconciled: 0, difference }
  for (let i = 0; i < checked.length; i += 500) {
    db.update(registerEntries)
      .set({ cleared: 'reconciled' })
      .where(inArray(registerEntries.id, checked.slice(i, i + 500).map((e) => e.id)))
      .run()
  }
  return { reconciled: checked.length, difference: 0 }
}

/**
 * Payee names used before, most recent first, each with how it was last
 * categorized and its last amount (Quicken's memorized payees / QuickFill).
 */
export function memorizedPayees(db: Conn): MemorizedPayee[] {
  const rows = db
    .select({ id: registerEntries.id, name: registerEntries.payeeName, amountCents: registerEntries.amountCents })
    .from(registerEntries)
    .where(ne(registerEntries.payeeName, ''))
    .orderBy(desc(registerEntries.date), desc(registerEntries.id))
    .limit(5000)
    .all()
  const seen = new Map<string, (typeof rows)[number]>()
  for (const r of rows) {
    const key = r.name.trim().toLowerCase()
    if (!seen.has(key)) seen.set(key, r)
  }
  const latest = [...seen.values()]
  const splits = new Map<number, SplitRow[]>()
  for (let i = 0; i < latest.length; i += 500) {
    for (const s of db.select().from(registerSplits).where(inArray(registerSplits.entryId, latest.slice(i, i + 500).map((r) => r.id))).all()) {
      splits.set(s.entryId, [...(splits.get(s.entryId) ?? []), s])
    }
  }
  return latest.map((r) => {
    const own = splits.get(r.id) ?? []
    const only = own.length === 1 ? own[0] : null
    return {
      name: r.name,
      amountCents: r.amountCents,
      split:
        only && only.kind !== 'uncategorized'
          ? { kind: only.kind, payeeId: only.payeeId, incomeSourceId: only.incomeSourceId, transferAccountId: only.transferAccountId }
          : null,
    }
  })
}
