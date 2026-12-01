/**
 * Importing actuals from a Quicken CSV export.
 *
 * Each row resolves to a target through remembered rules: a rule for the
 * Quicken payee wins over a rule for its category. Targets are
 *   payee  -> a transaction (spending positive, refunds negative)
 *   income -> pay received for that paycheck on the nearest payday
 *   ignore -> skipped (transfers, credit card payments)
 *
 * Re-importing replaces Quicken transactions previously imported for the
 * file's date range, so corrections made in Quicken carry over. Transactions
 * typed in by hand are never touched.
 */
import { and, eq, gte, isNotNull, lte } from 'drizzle-orm'

import { addDays, daysBetween, monthOf, type ISODate } from '@shared/dates'
import { nameKey } from '@shared/names'
import { fingerprints, isTransferCategory, parseQuicken, type QuickenRow } from '@shared/quicken'
import type { ActualsPreview, ActualsResult, ImportRule, ImportTarget } from '@shared/types'
import type { DB } from '../db'
import { accounts, importFiles, importRules, incomeSources, months, paydayIncome, paydays, payees, settings, transactions } from '../db/schema'
import { paydayForDate } from './plan'

const SOURCE = 'quicken'
/** How far a deposit can be from a payday and still count as that payday's pay. */
const INCOME_WINDOW_DAYS = 7

type Tx = Parameters<Parameters<DB['transaction']>[0]>[0]
type Conn = DB | Tx

/** Settings key for the catch-all payee that unmapped spending goes to. */
const FALLBACK_KEY = 'quicken.fallbackPayeeId'

/** The remembered catch-all payee, if it still exists. */
export function getFallbackPayeeId(db: Conn): number | null {
  const value = db.select().from(settings).where(eq(settings.key, FALLBACK_KEY)).get()?.value
  const id = value ? Number(value) : null
  if (!id) return null
  return db.select({ id: payees.id }).from(payees).where(eq(payees.id, id)).get() ? id : null
}

function setFallbackPayeeId(db: Conn, id: number | null) {
  if (id === null) {
    db.delete(settings).where(eq(settings.key, FALLBACK_KEY)).run()
  } else {
    db.insert(settings)
      .values({ key: FALLBACK_KEY, value: String(id) })
      .onConflictDoUpdate({ target: settings.key, set: { value: String(id) } })
      .run()
  }
}

function savedRules(db: Conn) {
  const rows = db.select().from(importRules).where(eq(importRules.source, SOURCE)).all()
  const byKind = { category: new Map<string, ImportTarget>(), payee: new Map<string, ImportTarget>() }
  for (const r of rows) byKind[r.kind].set(r.key, { target: r.target, targetId: r.targetId })
  return byKind
}

/** The last segment of a Quicken category: "Bills:Utilities:Electric" -> "Electric". */
const leaf = (category: string) => category.split(':').at(-1) ?? category

function suggester(db: Conn) {
  const payeeByKey = new Map(
    db
      .select()
      .from(payees)
      .all()
      .filter((p) => !p.archived)
      .map((p) => [nameKey(p.name), p.id]),
  )
  const sources = db.select().from(incomeSources).all()

  return {
    category(label: string, inCents: number, outCents: number): ImportTarget | null {
      if (isTransferCategory(label)) return { target: 'ignore', targetId: null }
      const id = payeeByKey.get(nameKey(leaf(label))) ?? payeeByKey.get(nameKey(label))
      if (id) return { target: 'payee', targetId: id }
      if (/income|salary|paycheck|wages|payroll/i.test(label) && inCents > outCents) {
        // Only one paycheck? Then the category can go straight to it.
        const active = sources.filter((s) => s.active)
        return active.length === 1 ? { target: 'income', targetId: active[0].id } : null
      }
      return null
    },
    payee(label: string): ImportTarget | null {
      const id = payeeByKey.get(nameKey(label))
      if (id) return { target: 'payee', targetId: id }
      // "Jamie Paycheck" -> the Jamie income source
      const source = sources.find((s) => nameKey(s.name) && nameKey(label).includes(nameKey(s.name)))
      return source ? { target: 'income', targetId: source.id } : null
    },
  }
}

function range(rows: QuickenRow[]) {
  if (!rows.length) return null
  const dates = rows.map((r) => r.date).sort()
  return { from: dates[0], to: dates.at(-1)! }
}

export function previewActuals(db: DB, csv: string): ActualsPreview | { error: string } {
  const parsed = parseQuicken(csv)
  if (parsed.error) return { error: parsed.error }
  const rows = parsed.rows
  const rules = savedRules(db)
  const suggest = suggester(db)

  const started = new Set(db.select({ id: months.id }).from(months).all().map((m) => m.id))
  const monthStats = new Map<string, { rows: number; outCents: number; inCents: number }>()
  const cats = new Map<string, ActualsPreview['categories'][number]>()
  const pays = new Map<string, ActualsPreview['payees'][number] & { catSet: Set<string> }>()

  for (const r of rows) {
    const m = monthStats.get(monthOf(r.date)) ?? { rows: 0, outCents: 0, inCents: 0 }
    m.rows++
    if (r.amountCents < 0) m.outCents -= r.amountCents
    else m.inCents += r.amountCents
    monthStats.set(monthOf(r.date), m)

    const ck = nameKey(r.category) || '(none)'
    const c = cats.get(ck) ?? { key: ck, label: r.category || '(no category)', count: 0, outCents: 0, inCents: 0, rule: null, suggestion: null }
    c.count++
    if (r.amountCents < 0) c.outCents -= r.amountCents
    else c.inCents += r.amountCents
    cats.set(ck, c)

    if (r.payee) {
      const pk = nameKey(r.payee)
      const p = pays.get(pk) ?? { key: pk, label: r.payee, categories: [], catSet: new Set(), count: 0, netCents: 0, rule: null, suggestion: null }
      p.count++
      p.netCents += r.amountCents
      p.catSet.add(r.category)
      pays.set(pk, p)
    }
  }

  for (const c of cats.values()) {
    c.rule = rules.category.get(c.key) ?? null
    c.suggestion = c.rule ? null : suggest.category(c.label, c.inCents, c.outCents)
  }
  const payeeList = [...pays.values()].map(({ catSet, ...p }) => ({
    ...p,
    categories: [...catSet],
    rule: rules.payee.get(p.key) ?? null,
    // Only suggest payee-level rules for income (e.g. two paychecks in one category).
    suggestion: rules.payee.has(p.key) ? null : (() => {
      const s = suggest.payee(p.label)
      return s?.target === 'income' ? s : null
    })(),
  }))

  const accountByKey = new Map(db.select().from(accounts).all().map((a) => [nameKey(a.name), a.id]))
  const accountLabels = [...new Set(rows.map((r) => r.account).filter(Boolean))]
  const span = range(rows)
  const previouslyImported = span
    ? db
        .select({ id: transactions.id })
        .from(transactions)
        .where(and(eq(transactions.source, SOURCE), gte(transactions.date, span.from), lte(transactions.date, span.to)))
        .all().length
    : 0

  return {
    rowCount: rows.length,
    columns: parsed.columns as Record<string, string>,
    skipped: parsed.skipped,
    months: [...monthStats.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([id, s]) => ({ id, started: started.has(id), ...s })),
    range: span,
    categories: [...cats.values()].sort((a, b) => b.outCents + b.inCents - (a.outCents + a.inCents)),
    payees: payeeList.sort((a, b) => a.label.localeCompare(b.label)),
    accounts: accountLabels.map((label) => ({ label, accountId: accountByKey.get(nameKey(label)) ?? null })),
    previouslyImported,
    fallbackPayeeId: getFallbackPayeeId(db),
  }
}

/** Upsert one mapping rule ('clear' forgets it). */
export function saveRule(db: Conn, r: ImportRule) {
  const where = and(eq(importRules.source, SOURCE), eq(importRules.kind, r.kind), eq(importRules.key, r.key))
  if (r.target === 'clear') return void db.delete(importRules).where(where).run()
  db.insert(importRules)
    .values({ source: SOURCE, ...r, target: r.target })
    .onConflictDoUpdate({
      target: [importRules.source, importRules.kind, importRules.key],
      set: { label: r.label, target: r.target, targetId: r.targetId, updatedAt: new Date().toISOString() },
    })
    .run()
}

/** The rule key for a Quicken category or payee label (blank categories share one key). */
export const ruleKey = (kind: ImportRule['kind'], label: string) =>
  nameKey(label) || (kind === 'category' ? '(none)' : '')

/** The payday whose pay a deposit on `date` is: the closest one within a week (any month). */
function nearestPayday(db: Conn, date: ISODate) {
  const candidates = db
    .select({ id: paydays.id, date: paydays.date })
    .from(paydays)
    .where(and(gte(paydays.date, addDays(date, -INCOME_WINDOW_DAYS)), lte(paydays.date, addDays(date, INCOME_WINDOW_DAYS))))
    .all()
  return candidates.sort((a, b) => Math.abs(daysBetween(date, a.date)) - Math.abs(daysBetween(date, b.date)))[0]?.id ?? null
}

export function applyActuals(
  db: DB,
  csv: string,
  newRules: ImportRule[],
  /** Catch-all payee for unmapped spending: a payee id, null to turn it off, undefined to keep the saved one. */
  fallback?: number | null,
  fileName?: string,
): ActualsResult | { error: string } {
  const parsed = parseQuicken(csv)
  if (parsed.error) return { error: parsed.error }
  const rows = parsed.rows
  const ids = fingerprints(rows)
  const result: ActualsResult = {
    transactionsCreated: 0,
    transactionsReplaced: 0,
    incomeUpdated: 0,
    ignored: 0,
    unmapped: 0,
    fallbackRows: 0,
    fallbackCents: 0,
    fallbackCategories: [],
    skipped: [...parsed.skipped],
  }
  const fallbackCategories = new Set<string>()

  db.transaction((tx) => {
    // 1. Remember the rules ('clear' forgets one).
    for (const r of newRules) saveRule(tx, r)
    if (fallback !== undefined) setFallbackPayeeId(tx, fallback)
    const fallbackPayeeId = getFallbackPayeeId(tx)
    const rules = savedRules(tx)
    const validPayees = new Set(tx.select({ id: payees.id }).from(payees).all().map((p) => p.id))
    const validSources = new Set(tx.select({ id: incomeSources.id }).from(incomeSources).all().map((s) => s.id))
    const accountByKey = new Map(tx.select().from(accounts).all().map((a) => [nameKey(a.name), a.id]))

    // 2. Replace what an earlier import brought in for the same dates.
    const span = range(rows)
    if (span) {
      const old = tx
        .delete(transactions)
        .where(
          and(
            eq(transactions.source, SOURCE),
            isNotNull(transactions.externalId),
            gte(transactions.date, span.from),
            lte(transactions.date, span.to),
          ),
        )
        .returning({ id: transactions.id })
        .all()
      result.transactionsReplaced = old.length
    }

    // 3. Each row -> transaction, pay received, or nothing.
    const income = new Map<string, { paydayId: number; sourceId: number; cents: number }>()
    rows.forEach((r, i) => {
      let target = rules.payee.get(nameKey(r.payee)) ?? rules.category.get(nameKey(r.category) || '(none)')
      // Unmapped spending goes to the catch-all, so totals still match Quicken.
      // Unmapped deposits don't: money coming in should be mapped on purpose.
      const viaFallback = !target && fallbackPayeeId !== null && r.amountCents < 0
      if (viaFallback) target = { target: 'payee', targetId: fallbackPayeeId }
      if (!target) {
        result.unmapped++
        return
      }
      if (target.target === 'ignore') {
        result.ignored++
        return
      }
      if (target.target === 'income') {
        if (!target.targetId || !validSources.has(target.targetId)) return void result.unmapped++
        const paydayId = nearestPayday(tx, r.date)
        if (!paydayId) {
          return void result.skipped.push({ line: r.line, reason: `no payday within a week of ${r.date} for this pay` })
        }
        const key = `${paydayId}:${target.targetId}`
        const entry = income.get(key) ?? { paydayId, sourceId: target.targetId, cents: 0 }
        entry.cents += r.amountCents
        income.set(key, entry)
        return
      }
      if (!target.targetId || !validPayees.has(target.targetId)) return void result.unmapped++
      const started = tx.select({ id: months.id }).from(months).where(eq(months.id, monthOf(r.date))).get()
      const paydayId = started ? paydayForDate(tx, r.date) : null
      if (!paydayId) {
        return void result.skipped.push({ line: r.line, reason: `${monthOf(r.date)} hasn't been started on the Weekly Plan` })
      }
      tx.insert(transactions)
        .values({
          date: r.date,
          paydayId,
          payeeId: target.targetId,
          accountId: accountByKey.get(nameKey(r.account)) ?? null,
          // Quicken: negative = money out. Here: positive = spent.
          amountCents: -r.amountCents,
          memo: [r.payee, r.memo].filter(Boolean).join(' · ') || null,
          source: SOURCE,
          externalId: ids[i],
          sourceCategory: r.category || null,
          sourcePayee: r.payee || null,
        })
        .run()
      result.transactionsCreated++
      if (viaFallback) {
        result.fallbackRows++
        result.fallbackCents -= r.amountCents
        fallbackCategories.add(r.category || '(no category)')
      }
    })

    // 4. Pay received = the total of that paycheck's deposits for the payday.
    for (const e of income.values()) {
      tx.insert(paydayIncome)
        .values({ paydayId: e.paydayId, incomeSourceId: e.sourceId, expectedCents: 0, actualCents: e.cents })
        .onConflictDoUpdate({ target: [paydayIncome.paydayId, paydayIncome.incomeSourceId], set: { actualCents: e.cents } })
        .run()
      result.incomeUpdated++
    }

    // 5. Keep the file so its mappings can be changed and re-imported later.
    if (span) {
      // Earlier imports inside these dates were just replaced, so drop them from the list.
      tx.delete(importFiles)
        .where(and(eq(importFiles.source, SOURCE), gte(importFiles.dateFrom, span.from), lte(importFiles.dateTo, span.to)))
        .run()
      tx.insert(importFiles)
        .values({
          source: SOURCE,
          fileName: fileName?.trim() || 'Quicken export.csv',
          csv,
          dateFrom: span.from,
          dateTo: span.to,
          rowCount: rows.length,
          transactionCount: result.transactionsCreated,
        })
        .run()
    }
  })
  result.fallbackCategories = [...fallbackCategories].sort()

  return result
}

