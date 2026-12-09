/**
 * Bringing downloaded bank transactions (Plaid or a QFX/OFX file) into
 * account registers, Quicken-style:
 *
 *   1. Skip what was already downloaded (same source + account + bank id)
 *      and anything dated before the account's register start date.
 *   2. Match it to an entry typed in by hand (see shared/matching.ts):
 *      the entry turns "matched" (blue pencil) and cleared.
 *   3. Otherwise add a "new" entry (blue dot), categorized by bank rules
 *      remembered from earlier reviews, else uncategorized.
 *
 * Nothing is final until you accept it in the register or review inbox.
 */
import { and, asc, eq, isNull, sql } from 'drizzle-orm'
import { HTTPException } from 'hono/http-exception'

import { addDays, daysBetween, type ISODate } from '@shared/dates'
import { findMatch, type MatchCandidate as Candidate } from '@shared/matching'
import { nameKey } from '@shared/names'
import type { BankRule, SplitInput } from '@shared/schemas'
import type { IngestResult, MatchCandidate } from '@shared/types'
import type { DB } from '../db'
import { accounts, downloadedTransactions, importRules, incomeSources, payees, registerEntries } from '../db/schema'
import { createEntry, deleteEntry, getAccount, type Conn, updateEntry } from './register'

export const BANK_SOURCE = 'bank'
/** How far apart a download and an entry can be when you match them by hand. */
const MANUAL_MATCH_DAYS = 30

export type IncomingTransaction = {
  /** The bank's id for it (Plaid transaction_id, OFX FITID). */
  externalId: string
  date: ISODate
  /** Account sign: negative = money out / card charge. */
  amountCents: number
  name: string
  merchantName?: string | null
  bankCategory?: string | null
  checkNumber?: string | null
  raw?: unknown
}

const emptyResult = (): IngestResult => ({ created: 0, matched: 0, duplicates: 0, updated: 0, removed: 0, beforeStart: 0 })

export function addResults(a: IngestResult, b: IngestResult): IngestResult {
  return {
    created: a.created + b.created,
    matched: a.matched + b.matched,
    duplicates: a.duplicates + b.duplicates,
    updated: a.updated + b.updated,
    removed: a.removed + b.removed,
    beforeStart: a.beforeStart + b.beforeStart,
  }
}

/** The name an entry gets from a download: the cleaned-up merchant when the bank has one. */
export const displayName = (t: { name: string; merchantName?: string | null }) => (t.merchantName || t.name).trim()

// ---- Bank rules -----------------------------------------------------------------

type RuleTarget = { target: 'payee' | 'income' | 'ignore' | 'transfer'; targetId: number | null }

function bankRules(db: Conn) {
  const rows = db.select().from(importRules).where(eq(importRules.source, BANK_SOURCE)).all()
  const byKind = { category: new Map<string, RuleTarget>(), payee: new Map<string, RuleTarget>() }
  for (const r of rows) byKind[r.kind].set(r.key, { target: r.target, targetId: r.targetId })
  return byKind
}

/** The split line a download gets from rules: a payee rule wins over a bank-category rule. */
function ruleSplit(db: Conn, rules: ReturnType<typeof bankRules>, accountId: number, t: IncomingTransaction): SplitInput {
  const rule =
    rules.payee.get(nameKey(displayName(t))) ??
    rules.payee.get(nameKey(t.name)) ??
    (t.bankCategory ? rules.category.get(nameKey(t.bankCategory)) : undefined)
  const uncategorized: SplitInput = { amountCents: t.amountCents, kind: 'uncategorized' }
  if (!rule?.targetId) return uncategorized
  const exists = (table: typeof payees | typeof incomeSources | typeof accounts) =>
    !!db.select({ id: table.id }).from(table).where(eq(table.id, rule.targetId!)).get()
  if (rule.target === 'payee' && exists(payees)) return { amountCents: t.amountCents, kind: 'budget', payeeId: rule.targetId }
  if (rule.target === 'income' && exists(incomeSources)) return { amountCents: t.amountCents, kind: 'income', incomeSourceId: rule.targetId }
  if (rule.target === 'transfer' && rule.targetId !== accountId && exists(accounts)) {
    return { amountCents: t.amountCents, kind: 'transfer', transferAccountId: rule.targetId }
  }
  return uncategorized
}

/** Remember how a bank payee should be categorized. Optionally recategorize matching unreviewed new entries. */
export function saveBankRule(db: Conn, input: BankRule, applyToUnreviewed = false) {
  const key = nameKey(input.label)
  if (!key) throw new HTTPException(400, { message: 'That name has no letters or numbers to match on' })
  db.insert(importRules)
    .values({ source: BANK_SOURCE, kind: 'payee', key, label: input.label, target: input.target, targetId: input.targetId })
    .onConflictDoUpdate({
      target: [importRules.source, importRules.kind, importRules.key],
      set: { label: input.label, target: input.target, targetId: input.targetId, updatedAt: new Date().toISOString() },
    })
    .run()
  let applied = 0
  if (applyToUnreviewed) {
    const rules = bankRules(db)
    const entries = db.select().from(registerEntries).where(eq(registerEntries.reviewStatus, 'new')).all()
    for (const e of entries) {
      if (nameKey(e.payeeName) !== key) continue
      const split = ruleSplit(db, rules, e.accountId, { externalId: '', date: e.date, amountCents: e.amountCents, name: e.payeeName })
      updateEntry(db, e.id, { splits: [split] })
      applied++
    }
  }
  return {
    rule: db
      .select()
      .from(importRules)
      .where(and(eq(importRules.source, BANK_SOURCE), eq(importRules.kind, 'payee'), eq(importRules.key, key)))
      .get()!,
    applied,
  }
}

// ---- Ingest -----------------------------------------------------------------

/** Hand-typed entries in an account that a download could still match. */
function openCandidates(db: Conn, accountId: number): (Candidate & { reviewStatus: string })[] {
  return db
    .select({
      id: registerEntries.id,
      date: registerEntries.date,
      amountCents: registerEntries.amountCents,
      checkNumber: registerEntries.checkNumber,
      cleared: registerEntries.cleared,
      reviewStatus: registerEntries.reviewStatus,
    })
    .from(registerEntries)
    .leftJoin(downloadedTransactions, eq(downloadedTransactions.entryId, registerEntries.id))
    .where(and(eq(registerEntries.accountId, accountId), eq(registerEntries.cleared, 'uncleared'), isNull(downloadedTransactions.id)))
    .orderBy(asc(registerEntries.id))
    .all()
    .map((e) => ({ ...e, hasDownload: false }))
}

/** A "new" entry for a download, categorized by rules. Returns its id. */
function entryFromDownload(db: Conn, accountId: number, t: IncomingTransaction, rules = bankRules(db)) {
  return createEntry(
    db,
    accountId,
    {
      date: t.date,
      payeeName: displayName(t).slice(0, 120),
      amountCents: t.amountCents,
      checkNumber: t.checkNumber ?? null,
      splits: [ruleSplit(db, rules, accountId, t)],
    },
    { reviewStatus: 'new', cleared: 'cleared' },
  )
}

/**
 * Add downloaded transactions to one account's register. Run inside the
 * caller's transaction (all or nothing per batch). Zero amounts are skipped.
 */
export function ingestTransactions(
  db: Conn,
  accountId: number,
  source: 'plaid' | 'ofx',
  incoming: IncomingTransaction[],
): IngestResult {
  const result = emptyResult()
  const account = getAccount(db, accountId)
  const rules = bankRules(db)
  const candidates = openCandidates(db, accountId)
  const taken = new Set<number>()

  for (const t of [...incoming].sort((a, b) => a.date.localeCompare(b.date))) {
    if (t.amountCents === 0) continue
    if (account.registerStartDate && t.date < account.registerStartDate) {
      result.beforeStart++
      continue
    }
    const seen = db
      .select({ id: downloadedTransactions.id })
      .from(downloadedTransactions)
      .where(
        and(
          eq(downloadedTransactions.source, source),
          eq(downloadedTransactions.accountId, accountId),
          eq(downloadedTransactions.externalId, t.externalId),
        ),
      )
      .get()
    if (seen) {
      result.duplicates++
      continue
    }

    const match = findMatch(t, candidates, taken)
    let entryId: number
    if (match) {
      taken.add(match.id)
      entryId = match.id
      db.update(registerEntries).set({ reviewStatus: 'matched', cleared: 'cleared' }).where(eq(registerEntries.id, entryId)).run()
      result.matched++
    } else {
      entryId = entryFromDownload(db, accountId, t, rules)
      result.created++
    }
    db.insert(downloadedTransactions)
      .values({
        accountId,
        source,
        externalId: t.externalId,
        date: t.date,
        amountCents: t.amountCents,
        name: t.name,
        merchantName: t.merchantName ?? null,
        bankCategory: t.bankCategory ?? null,
        checkNumber: t.checkNumber ?? null,
        raw: t.raw === undefined ? null : JSON.stringify(t.raw),
        entryId,
      })
      .run()
    // A transfer created above may have added a typed-in entry in another
    // account; this account's own candidates don't change.
  }
  return result
}

/**
 * The bank changed transactions it sent before (Plaid "modified"). The
 * download is updated; an entry made from it that hasn't been accepted
 * follows along. Entries you typed in or accepted are left as they are.
 */
export function modifyTransactions(db: Conn, source: 'plaid' | 'ofx', changed: (IncomingTransaction & { accountId: number })[]) {
  let updated = 0
  for (const t of changed) {
    const d = db
      .select()
      .from(downloadedTransactions)
      .where(and(eq(downloadedTransactions.source, source), eq(downloadedTransactions.accountId, t.accountId), eq(downloadedTransactions.externalId, t.externalId)))
      .get()
    if (!d) continue
    db.update(downloadedTransactions)
      .set({
        date: t.date,
        amountCents: t.amountCents,
        name: t.name,
        merchantName: t.merchantName ?? null,
        bankCategory: t.bankCategory ?? null,
        checkNumber: t.checkNumber ?? null,
        raw: t.raw === undefined ? d.raw : JSON.stringify(t.raw),
        removedAt: null,
      })
      .where(eq(downloadedTransactions.id, d.id))
      .run()
    const entry = d.entryId ? db.select().from(registerEntries).where(eq(registerEntries.id, d.entryId)).get() : undefined
    if (entry?.reviewStatus === 'new') {
      try {
        updateEntry(db, entry.id, { date: t.date, amountCents: t.amountCents, payeeName: displayName(t).slice(0, 120) })
      } catch {
        // A split entry whose amount changed: leave it for review rather than guess at the lines.
        db.update(registerEntries).set({ date: t.date }).where(eq(registerEntries.id, entry.id)).run()
      }
    }
    updated++
  }
  return updated
}

/**
 * The bank withdrew transactions (Plaid "removed"):
 *   new (not accepted) -> the entry goes away
 *   matched            -> unlinked; your typed-in entry is back to unreviewed
 *   reviewed           -> kept, flagged so you can decide
 */
export function removeTransactions(db: Conn, source: 'plaid' | 'ofx', externalIds: string[]) {
  let removed = 0
  const now = new Date().toISOString()
  for (const externalId of externalIds) {
    for (const d of db
      .select()
      .from(downloadedTransactions)
      .where(and(eq(downloadedTransactions.source, source), eq(downloadedTransactions.externalId, externalId), isNull(downloadedTransactions.removedAt)))
      .all()) {
      db.update(downloadedTransactions).set({ removedAt: now }).where(eq(downloadedTransactions.id, d.id)).run()
      removed++
      const entry = d.entryId ? db.select().from(registerEntries).where(eq(registerEntries.id, d.entryId)).get() : undefined
      if (!entry) continue
      if (entry.reviewStatus === 'new') {
        db.update(downloadedTransactions).set({ entryId: null }).where(eq(downloadedTransactions.id, d.id)).run()
        deleteEntry(db, entry.id)
      } else if (entry.reviewStatus === 'matched') {
        db.update(downloadedTransactions).set({ entryId: null }).where(eq(downloadedTransactions.id, d.id)).run()
        db.update(registerEntries).set({ reviewStatus: 'manual', cleared: 'uncleared' }).where(eq(registerEntries.id, entry.id)).run()
      } else {
        db.update(registerEntries).set({ bankRemoved: true }).where(eq(registerEntries.id, entry.id)).run()
      }
    }
  }
  return removed
}

// ---- Fixing matches by hand ---------------------------------------------------------

const downloadOf = (db: Conn, entryId: number) =>
  db.select().from(downloadedTransactions).where(eq(downloadedTransactions.entryId, entryId)).get()

/**
 * Undo a match: your typed-in entry goes back to unreviewed (orange pencil)
 * and the download becomes a new entry of its own (blue dot).
 */
export function unmatchEntry(db: DB, entryId: number) {
  return db.transaction((tx) => {
    const entry = tx.select().from(registerEntries).where(eq(registerEntries.id, entryId)).get()
    if (!entry) throw new HTTPException(404, { message: 'Entry not found' })
    const d = downloadOf(tx, entryId)
    if (entry.reviewStatus !== 'matched' || !d) throw new HTTPException(400, { message: 'Only a matched entry can be unmatched' })
    tx.update(registerEntries).set({ reviewStatus: 'manual', cleared: 'uncleared' }).where(eq(registerEntries.id, entryId)).run()
    tx.update(downloadedTransactions).set({ entryId: null }).where(eq(downloadedTransactions.id, d.id)).run()
    const newId = entryFromDownload(tx, entry.accountId, {
      externalId: d.externalId,
      date: d.date,
      amountCents: d.amountCents,
      name: d.name,
      merchantName: d.merchantName,
      bankCategory: d.bankCategory,
      checkNumber: d.checkNumber,
    })
    tx.update(downloadedTransactions).set({ entryId: newId }).where(eq(downloadedTransactions.id, d.id)).run()
    return { manualId: entryId, newId }
  })
}

/** Typed-in entries a new download could be matched to by hand (same account and amount). */
export function matchCandidates(db: Conn, entryId: number): MatchCandidate[] {
  const entry = db.select().from(registerEntries).where(eq(registerEntries.id, entryId)).get()
  if (!entry) throw new HTTPException(404, { message: 'Entry not found' })
  return db
    .select({
      id: registerEntries.id,
      date: registerEntries.date,
      payeeName: registerEntries.payeeName,
      amountCents: registerEntries.amountCents,
      checkNumber: registerEntries.checkNumber,
      memo: registerEntries.memo,
    })
    .from(registerEntries)
    .leftJoin(downloadedTransactions, eq(downloadedTransactions.entryId, registerEntries.id))
    .where(
      and(
        eq(registerEntries.accountId, entry.accountId),
        eq(registerEntries.amountCents, entry.amountCents),
        eq(registerEntries.cleared, 'uncleared'),
        isNull(downloadedTransactions.id),
        sql`${registerEntries.id} <> ${entry.id}`,
        sql`${registerEntries.date} between ${addDays(entry.date, -MANUAL_MATCH_DAYS)} and ${addDays(entry.date, MANUAL_MATCH_DAYS)}`,
      ),
    )
    .all()
    .sort((a, b) => Math.abs(daysBetween(entry.date, a.date)) - Math.abs(daysBetween(entry.date, b.date)))
}

/**
 * Match a new download entry to a typed-in entry by hand: the download moves
 * to your entry (keeping your category), and the entry made from it goes away.
 */
export function matchEntry(db: DB, entryId: number, targetEntryId: number) {
  return db.transaction((tx) => {
    const entry = tx.select().from(registerEntries).where(eq(registerEntries.id, entryId)).get()
    if (!entry) throw new HTTPException(404, { message: 'Entry not found' })
    const d = downloadOf(tx, entryId)
    if (entry.reviewStatus !== 'new' || !d) throw new HTTPException(400, { message: 'Only a new downloaded entry can be matched' })
    const ok = matchCandidates(tx, entryId).some((c) => c.id === targetEntryId)
    if (!ok) throw new HTTPException(400, { message: 'That entry can’t be matched to this download' })
    tx.update(downloadedTransactions).set({ entryId: targetEntryId }).where(eq(downloadedTransactions.id, d.id)).run()
    tx.update(registerEntries).set({ reviewStatus: 'matched', cleared: 'cleared' }).where(eq(registerEntries.id, targetEntryId)).run()
    deleteEntry(tx, entryId)
    return targetEntryId
  })
}

/** Bank rules, for the review screens. */
export function listBankRules(db: Conn) {
  return db.select().from(importRules).where(eq(importRules.source, BANK_SOURCE)).orderBy(asc(importRules.label)).all()
}

