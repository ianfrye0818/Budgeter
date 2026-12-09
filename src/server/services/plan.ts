/**
 * Month plan data access: building the plan response, creating months and
 * writing allocations. Routes stay thin and call into here.
 */
import { and, asc, desc, eq, gte, inArray, lt, lte, sql } from 'drizzle-orm'

import { addDays, daysBetween, monthOf, type ISODate, type YearMonth } from '@shared/dates'
import { generatePaydays } from '@shared/paydays'
import { copyPlan, fillFromDefaults, isPeriodicLump, type AllocationWrite } from '@shared/planning'
import type { MonthListItem, MonthPlan, PlanAllocation } from '@shared/types'
import type { DB } from '../db'
import {
  allocations,
  categories,
  incomeSources,
  months,
  paydayIncome,
  paydays,
  payees,
  transactions,
} from '../db/schema'

type Tx = Parameters<Parameters<DB['transaction']>[0]>[0]
type Conn = DB | Tx

export function listMonths(db: DB): MonthListItem[] {
  const income = db
    .select({ monthId: paydays.monthId, cents: sql<number>`coalesce(sum(${paydayIncome.expectedCents}), 0)` })
    .from(paydays)
    .leftJoin(paydayIncome, eq(paydayIncome.paydayId, paydays.id))
    .groupBy(paydays.monthId)
    .all()
  const planned = db
    .select({ monthId: paydays.monthId, cents: sql<number>`coalesce(sum(${allocations.plannedCents}), 0)` })
    .from(paydays)
    .leftJoin(allocations, eq(allocations.paydayId, paydays.id))
    .groupBy(paydays.monthId)
    .all()
  const counts = db
    .select({ monthId: paydays.monthId, n: sql<number>`count(*)` })
    .from(paydays)
    .groupBy(paydays.monthId)
    .all()

  const incomeBy = new Map(income.map((r) => [r.monthId, r.cents]))
  const plannedBy = new Map(planned.map((r) => [r.monthId, r.cents]))
  const countBy = new Map(counts.map((r) => [r.monthId, r.n]))
  return db
    .select()
    .from(months)
    .orderBy(desc(months.id))
    .all()
    .map((m) => ({
      id: m.id,
      paydayCount: countBy.get(m.id) ?? 0,
      incomeCents: incomeBy.get(m.id) ?? 0,
      plannedCents: plannedBy.get(m.id) ?? 0,
    }))
}

export function monthExists(db: Conn, ym: YearMonth) {
  return !!db.select({ id: months.id }).from(months).where(eq(months.id, ym)).get()
}

/** Everything the planner grid needs for one month, or null if it doesn't exist. */
export function loadPlan(db: DB, ym: YearMonth): MonthPlan | null {
  const month = db.select().from(months).where(eq(months.id, ym)).get()
  if (!month) return null

  const days = db.select().from(paydays).where(eq(paydays.monthId, ym)).orderBy(asc(paydays.date)).all()
  const dayIds = days.map((d) => d.id)
  const income = dayIds.length
    ? db.select().from(paydayIncome).where(inArray(paydayIncome.paydayId, dayIds)).all()
    : []
  const allocs = dayIds.length
    ? db.select().from(allocations).where(inArray(allocations.paydayId, dayIds)).all()
    : []
  const txnGroups = dayIds.length
    ? db
        .select({
          paydayId: transactions.paydayId,
          payeeId: transactions.payeeId,
          cents: sql<number>`sum(${transactions.amountCents})`,
          n: sql<number>`count(*)`,
        })
        .from(transactions)
        .where(inArray(transactions.paydayId, dayIds))
        .groupBy(transactions.paydayId, transactions.payeeId)
        .all()
    : []

  // Merge transaction totals into allocations (creating virtual rows if needed).
  const byKey = new Map<string, PlanAllocation>()
  for (const a of allocs) {
    byKey.set(`${a.paydayId}:${a.payeeId}`, {
      paydayId: a.paydayId,
      payeeId: a.payeeId,
      plannedCents: a.plannedCents,
      actualCents: a.actualCents,
      accountId: a.accountId,
      note: a.note,
      txnCents: 0,
      txnCount: 0,
    })
  }
  for (const g of txnGroups) {
    const key = `${g.paydayId}:${g.payeeId}`
    const row = byKey.get(key) ?? {
      paydayId: g.paydayId,
      payeeId: g.payeeId,
      plannedCents: 0,
      actualCents: null,
      accountId: null,
      note: null,
      txnCents: 0,
      txnCount: 0,
    }
    row.txnCents = g.cents
    row.txnCount = g.n
    byKey.set(key, row)
  }
  const planAllocations = [...byKey.values()]

  const usedPayees = new Set(planAllocations.map((a) => a.payeeId))
  const usedSources = new Set(income.map((i) => i.incomeSourceId))

  return {
    month: { id: month.id, notes: month.notes },
    paydays: days.map((d) => ({
      id: d.id,
      date: d.date,
      scheduledDate: d.scheduledDate,
      rolloverCents: d.rolloverCents,
      notes: d.notes,
      income: income
        .filter((i) => i.paydayId === d.id)
        .map((i) => ({ incomeSourceId: i.incomeSourceId, expectedCents: i.expectedCents, actualCents: i.actualCents })),
    })),
    allocations: planAllocations,
    incomeSources: db
      .select()
      .from(incomeSources)
      .orderBy(asc(incomeSources.sortOrder), asc(incomeSources.name))
      .all()
      .filter((s) => s.active || usedSources.has(s.id)),
    categories: db.select().from(categories).orderBy(asc(categories.sortOrder), asc(categories.name)).all(),
    payees: db
      .select()
      .from(payees)
      .orderBy(asc(payees.sortOrder), asc(payees.name))
      .all()
      .filter((p) => !p.archived || usedPayees.has(p.id)),
  }
}

/** Create a month with paydays generated from the active pay schedules. */
export function createMonth(db: DB, ym: YearMonth, fill: 'empty' | 'defaults' | 'copy') {
  db.transaction((tx) => {
    tx.insert(months).values({ id: ym }).run()
    const sources = tx.select().from(incomeSources).where(eq(incomeSources.active, true)).all()
    for (const day of generatePaydays(sources, ym)) {
      const row = tx.insert(paydays).values({ monthId: ym, date: day.date }).returning().get()
      if (day.income.length) {
        tx.insert(paydayIncome)
          .values(day.income.map((i) => ({ paydayId: row.id, ...i })))
          .run()
      }
    }
    if (fill === 'defaults') fillMonthFromDefaults(tx, ym)
    if (fill === 'copy') copyPreviousMonth(tx, ym)
  })
}

/** Insert or update planned amounts in bulk. */
export function writeAllocations(db: Conn, writes: AllocationWrite[]) {
  for (const w of writes) {
    db.insert(allocations)
      .values(w)
      .onConflictDoUpdate({
        target: [allocations.paydayId, allocations.payeeId],
        set: { plannedCents: w.plannedCents },
      })
      .run()
  }
}

function paydayRefs(db: Conn, ym: YearMonth) {
  return db
    .select({ id: paydays.id, date: paydays.date })
    .from(paydays)
    .where(eq(paydays.monthId, ym))
    .orderBy(asc(paydays.date))
    .all()
}

/** Fill payees that have nothing planned yet from their typical amounts. Returns rows written. */
export function fillMonthFromDefaults(db: Conn, ym: YearMonth) {
  const days = paydayRefs(db, ym)
  if (!days.length) return 0
  const planned = db
    .select({ payeeId: allocations.payeeId })
    .from(allocations)
    .where(and(inArray(allocations.paydayId, days.map((d) => d.id)), sql`${allocations.plannedCents} <> 0`))
    .all()
  const writes = fillFromDefaults(db.select().from(payees).all(), days, new Set(planned.map((p) => p.payeeId)), ym)
  writeAllocations(db, writes)
  return writes.length
}

/** The most recent existing month before `ym` (not necessarily the one right before). */
export function previousMonthId(db: Conn, ym: YearMonth): YearMonth | null {
  return (
    db
      .select({ id: months.id })
      .from(months)
      .where(lt(months.id, ym))
      .orderBy(desc(months.id))
      .get()?.id ?? null
  )
}

/**
 * Replace this month's planned amounts with a copy of another month's
 * (default: the closest earlier month). Actuals are left untouched.
 */
export function copyPreviousMonth(db: Conn, ym: YearMonth, from?: YearMonth) {
  const source = from ?? previousMonthId(db, ym)
  if (!source) return 0
  const prevDays = paydayRefs(db, source)
  const curDays = paydayRefs(db, ym)
  if (!prevDays.length || !curDays.length) return 0

  const prevAllocs = db
    .select()
    .from(allocations)
    .where(inArray(allocations.paydayId, prevDays.map((d) => d.id)))
    .all()
  const allPayees = db.select().from(payees).all()
  const writes = copyPlan(
    { paydayIds: prevDays.map((d) => d.id), allocations: prevAllocs },
    curDays.map((d) => d.id),
    allPayees,
  )
  // Lump-sum periodic bills aren't copied; plan them only in months they're due.
  const periodic = fillFromDefaults(allPayees.filter(isPeriodicLump), curDays, new Set(), ym)
  db.update(allocations)
    .set({ plannedCents: 0 })
    .where(inArray(allocations.paydayId, curDays.map((d) => d.id)))
    .run()
  writeAllocations(db, [...writes, ...periodic])
  return writes.length + periodic.length
}

/** Payday in `ym` that a transaction on `date` belongs to: latest payday on/before it, else the first. */
export function paydayForDate(db: Conn, date: string) {
  const ym = monthOf(date)
  const days = paydayRefs(db, ym)
  if (!days.length) return null
  const onOrBefore = days.filter((d) => d.date <= date)
  return (onOrBefore.at(-1) ?? days[0]).id
}


/** How far a deposit can be from a payday and still count as that payday's pay. */
export const INCOME_WINDOW_DAYS = 7

/** The payday whose pay a deposit on `date` is: the closest one within a week (any month). */
export function nearestPayday(db: Conn, date: ISODate) {
  const candidates = db
    .select({ id: paydays.id, date: paydays.date })
    .from(paydays)
    .where(and(gte(paydays.date, addDays(date, -INCOME_WINDOW_DAYS)), lte(paydays.date, addDays(date, INCOME_WINDOW_DAYS))))
    .all()
  return candidates.sort((a, b) => Math.abs(daysBetween(date, a.date)) - Math.abs(daysBetween(date, b.date)))[0]?.id ?? null
}
