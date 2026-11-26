/**
 * Write a parsed spreadsheet into the database (one transaction).
 *
 * Matching is by loose name (case, spaces and punctuation ignored), so
 * re-importing updates rather than duplicates. Existing payees, accounts and
 * categories keep their settings; only missing ones are created.
 */
import { eq } from 'drizzle-orm'

import { payDatesInMonth } from '@shared/paydays'
import type { ImportPreview, ImportResult } from '@shared/types'
import type { DB } from '../db'
import {
  accounts,
  allocations,
  categories,
  debts,
  debtSnapshots,
  incomeSources,
  months,
  paydayIncome,
  paydays,
  payees,
} from '../db/schema'
import { nameKey, type ParsedWorkbook } from './xlsx'

export const IMPORTED_INCOME = 'Imported income'

/** Rough account type from its name; easy to change on the Accounts page. */
function guessAccountType(name: string) {
  return /card|capital one|chase|citi|discover|amex|synchrony|credit/i.test(name) ? 'credit' : 'checking'
}

function existingKeys(db: DB) {
  return {
    accounts: new Map(db.select().from(accounts).all().map((a) => [nameKey(a.name), a])),
    categories: new Map(db.select().from(categories).all().map((c) => [nameKey(c.name), c])),
    payees: new Map(db.select().from(payees).all().map((p) => [nameKey(p.name), p])),
    debts: new Map(db.select().from(debts).all().map((d) => [nameKey(d.name), d])),
    months: new Set(db.select({ id: months.id }).from(months).all().map((m) => m.id)),
  }
}

/** What an import would do, without changing anything. */
export function previewImport(db: DB, parsed: ParsedWorkbook): ImportPreview {
  const have = existingKeys(db)
  const count = (names: string[], map: Map<string, unknown>) => ({
    total: names.length,
    new: names.filter((n) => !map.has(nameKey(n))).length,
  })
  return {
    months: parsed.months.map((m) => ({
      id: m.id,
      sheet: m.sheet,
      paydays: m.paydays.length,
      incomeCents: m.paydays.reduce((s, p) => s + p.incomeCents, 0),
      plannedCents: m.paydays.reduce((s, p) => s + p.allocations.reduce((t, a) => t + a.cents, 0), 0),
      exists: have.months.has(m.id),
    })),
    categories: count(parsed.categories, have.categories),
    accounts: count(parsed.accounts, have.accounts),
    payees: count(
      parsed.payees.map((p) => p.name),
      have.payees,
    ),
    funds: parsed.payees.filter((p) => p.isFund).map((p) => p.name),
    debts: parsed.debts.map((d) => ({
      name: d.name,
      balanceCents: d.snapshots.at(-1)?.balanceCents ?? 0,
      minPaymentCents: d.minPaymentCents,
      exists: have.debts.has(nameKey(d.name)),
    })),
    warnings: parsed.warnings,
  }
}

export function applyImport(
  db: DB,
  parsed: ParsedWorkbook,
  options: { months?: string[]; replaceMonths?: boolean } = {},
): ImportResult {
  const wanted = options.months ? new Set(options.months) : null
  const result: ImportResult = {
    monthsCreated: [],
    monthsReplaced: [],
    monthsSkipped: [],
    categoriesCreated: 0,
    accountsCreated: 0,
    payeesCreated: 0,
    debtsCreated: 0,
    snapshotsAdded: 0,
  }

  db.transaction((tx) => {
    const have = existingKeys(tx as unknown as DB)

    // Accounts
    const accountId = new Map<string, number>()
    for (const [key, a] of have.accounts) accountId.set(key, a.id)
    for (const name of parsed.accounts) {
      const key = nameKey(name)
      if (accountId.has(key)) continue
      const row = tx
        .insert(accounts)
        .values({ name, type: guessAccountType(name), sortOrder: accountId.size })
        .returning()
        .get()
      accountId.set(key, row.id)
      result.accountsCreated++
    }

    // Categories, in spreadsheet order
    const categoryId = new Map<string, number>()
    for (const [key, c] of have.categories) categoryId.set(key, c.id)
    for (const name of parsed.categories) {
      const key = nameKey(name)
      if (categoryId.has(key)) continue
      const row = tx.insert(categories).values({ name, sortOrder: 100 + categoryId.size }).returning().get()
      categoryId.set(key, row.id)
      result.categoriesCreated++
    }

    // Payees
    const payeeId = new Map<string, number>()
    for (const [key, p] of have.payees) payeeId.set(key, p.id)
    for (const p of parsed.payees) {
      const key = nameKey(p.name)
      if (payeeId.has(key)) continue
      const row = tx
        .insert(payees)
        .values({
          name: p.name,
          categoryId: categoryId.get(nameKey(p.category))!,
          defaultAccountId: p.account ? (accountId.get(nameKey(p.account)) ?? null) : null,
          defaultAmountCents: Math.max(0, p.defaultAmountCents),
          defaultMode: p.defaultMode,
          dueDay: p.dueDay,
          isFund: p.isFund,
          sortOrder: p.order,
        })
        .returning()
        .get()
      payeeId.set(key, row.id)
      result.payeesCreated++
    }

    // Income: use the real paychecks when their schedule matches the sheet,
    // otherwise record the sheet's number under "Imported income".
    const sources = tx.select().from(incomeSources).where(eq(incomeSources.active, true)).all()
    let importedSourceId: number | null =
      tx.select().from(incomeSources).where(eq(incomeSources.name, IMPORTED_INCOME)).get()?.id ?? null
    const importedSource = () => {
      importedSourceId ??= tx
        .insert(incomeSources)
        .values({ name: IMPORTED_INCOME, frequency: 'none', amountCents: 0, active: false, sortOrder: 99 })
        .returning()
        .get().id
      return importedSourceId
    }

    // Months
    for (const m of parsed.months) {
      if (wanted && !wanted.has(m.id)) continue
      if (have.months.has(m.id)) {
        if (!options.replaceMonths) {
          result.monthsSkipped.push(m.id)
          continue
        }
        tx.delete(months).where(eq(months.id, m.id)).run()
        result.monthsReplaced.push(m.id)
      } else {
        result.monthsCreated.push(m.id)
      }
      tx.insert(months).values({ id: m.id }).run()

      for (const p of m.paydays) {
        const day = tx.insert(paydays).values({ monthId: m.id, date: p.date }).returning().get()
        const paying = sources.filter((s) => payDatesInMonth(s, m.id).includes(p.date))
        const scheduled = paying.reduce((sum, s) => sum + s.amountCents, 0)
        if (paying.length && scheduled === p.incomeCents) {
          for (const s of paying) {
            tx.insert(paydayIncome).values({ paydayId: day.id, incomeSourceId: s.id, expectedCents: s.amountCents }).run()
          }
        } else if (p.incomeCents) {
          tx.insert(paydayIncome).values({ paydayId: day.id, incomeSourceId: importedSource(), expectedCents: p.incomeCents }).run()
        }

        // Same payee twice on one payday (e.g. "Misc 1" in two sections) is combined.
        const totals = new Map<number, number>()
        for (const a of p.allocations) {
          const id = payeeId.get(nameKey(a.payee))
          if (id) totals.set(id, (totals.get(id) ?? 0) + a.cents)
        }
        for (const [id, cents] of totals) {
          tx.insert(allocations).values({ paydayId: day.id, payeeId: id, plannedCents: cents }).run()
        }
      }
    }

    // Debts with their balance history
    for (const d of parsed.debts) {
      const key = nameKey(d.name)
      let id = have.debts.get(key)?.id
      if (!id) {
        id = tx
          .insert(debts)
          .values({
            name: d.name,
            minPaymentCents: d.minPaymentCents,
            payeeId: payeeId.get(key) ?? null,
            sortOrder: have.debts.size + result.debtsCreated,
          })
          .returning()
          .get().id
        result.debtsCreated++
      }
      for (const s of d.snapshots) {
        const inserted = tx
          .insert(debtSnapshots)
          .values({ debtId: id, date: s.date, balanceCents: s.balanceCents })
          .onConflictDoNothing()
          .returning()
          .get()
        if (inserted) result.snapshotsAdded++
      }
    }
  })

  return result
}
