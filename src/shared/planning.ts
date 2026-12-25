/**
 * Pure planning math for a month: totals, "left to assign", and the helpers
 * that fill a plan (defaults, copy last month, split a bill).
 */
import { addMonths, daysInMonth, type ISODate, type YearMonth } from './dates'
import { splitEvenly, sumCents } from './money'
import type { MonthPlan, Payee, PlanAllocation } from './types'

export type AllocationWrite = { paydayId: number; payeeId: number; plannedCents: number }

export const allocKey = (paydayId: number, payeeId: number) => `${paydayId}:${payeeId}`

/** Actual spent for one allocation: transactions win over the quick entry (D12). */
export function allocationActual(a: Pick<PlanAllocation, 'actualCents' | 'txnCents' | 'txnCount'>) {
  return a.txnCount > 0 ? a.txnCents : a.actualCents
}

export type PaydaySummary = {
  incomeCents: number
  /** null when no actual income has been entered for this payday. */
  actualIncomeCents: number | null
  /** Carried over from earlier paychecks. Counts toward left, not income. */
  rolloverCents: number
  plannedCents: number
  /** Income plus rollover minus planned. Zero means every dollar has a job. */
  leftCents: number
}

export type PlanSummary = {
  paydays: Map<number, PaydaySummary>
  payeePlanned: Map<number, number>
  categoryPlanned: Map<number, number>
  month: { incomeCents: number; rolloverCents: number; plannedCents: number; leftCents: number }
}

export function summarizePlan(plan: Pick<MonthPlan, 'paydays' | 'allocations' | 'payees'>): PlanSummary {
  const paydays = new Map<number, PaydaySummary>()
  for (const p of plan.paydays) {
    const actuals = p.income.filter((i) => i.actualCents !== null)
    paydays.set(p.id, {
      incomeCents: sumCents(p.income.map((i) => i.expectedCents)),
      actualIncomeCents: actuals.length ? sumCents(actuals.map((i) => i.actualCents)) : null,
      rolloverCents: p.rolloverCents,
      plannedCents: 0,
      leftCents: 0,
    })
  }

  const categoryOf = new Map(plan.payees.map((p) => [p.id, p.categoryId]))
  const payeePlanned = new Map<number, number>()
  const categoryPlanned = new Map<number, number>()

  for (const a of plan.allocations) {
    const day = paydays.get(a.paydayId)
    if (day) day.plannedCents += a.plannedCents
    payeePlanned.set(a.payeeId, (payeePlanned.get(a.payeeId) ?? 0) + a.plannedCents)
    const cat = categoryOf.get(a.payeeId)
    if (cat !== undefined) categoryPlanned.set(cat, (categoryPlanned.get(cat) ?? 0) + a.plannedCents)
  }

  for (const day of paydays.values()) day.leftCents = day.incomeCents + day.rolloverCents - day.plannedCents

  const days = [...paydays.values()]
  const incomeCents = sumCents(days.map((d) => d.incomeCents))
  const rolloverCents = sumCents(days.map((d) => d.rolloverCents))
  const plannedCents = sumCents(days.map((d) => d.plannedCents))
  return {
    paydays,
    payeePlanned,
    categoryPlanned,
    month: { incomeCents, rolloverCents, plannedCents, leftCents: incomeCents + rolloverCents - plannedCents },
  }
}

type PaydayRef = { id: number; date: ISODate }

/**
 * A payday's day-of-month within its budget month. A payday moved into the
 * previous month (paid early for a holiday) counts as day 0, one moved into
 * the next month as day 32.
 */
export function budgetDay(date: ISODate, ym: YearMonth) {
  const m = date.slice(0, 7)
  return m < ym ? 0 : m > ym ? 32 : Number(date.slice(8, 10))
}

/**
 * Which paydays should fund a monthly bill: the ones on or before its due day.
 * If none are (e.g. due the 1st, likely next month's bill), use them all.
 */
export function fundingPaydays<P extends PaydayRef>(paydays: P[], dueDay: number | null, ym: YearMonth): P[] {
  if (!dueDay) return paydays
  const before = paydays.filter((p) => budgetDay(p.date, ym) <= dueDay)
  return before.length ? before : paydays
}

/**
 * Plan amounts from each payee's typical amount, for payees that have
 * nothing planned yet this month (never overwrites).
 */
export function fillFromDefaults(
  payees: Payee[],
  paydays: PaydayRef[],
  alreadyPlanned: ReadonlySet<number>,
  /** The budget month (paydays can be moved into a neighboring month). */
  ym: YearMonth,
): AllocationWrite[] {
  if (!paydays.length) return []
  const writes: AllocationWrite[] = []
  for (const payee of payees) {
    if (payee.archived || payee.defaultAmountCents <= 0 || alreadyPlanned.has(payee.id)) continue
    // A savings goal has no set contribution: you put in what you can (D79).
    if (payee.defaultMode === 'goal') continue
    if (payee.defaultMode === 'per_payday') {
      for (const p of paydays) writes.push({ paydayId: p.id, payeeId: payee.id, plannedCents: payee.defaultAmountCents })
    } else if (payee.defaultMode === 'periodic') {
      const month = Number(ym.slice(5, 7))
      if (payee.billPlan === 'save') {
        // An even share of each bill every month (1/12 for yearly, 1/6 for every 6 months...).
        const monthly = Math.round(payee.defaultAmountCents / payee.intervalMonths)
        splitEvenly(monthly, paydays.length).forEach((cents, i) =>
          writes.push({ paydayId: paydays[i].id, payeeId: payee.id, plannedCents: cents }),
        )
      } else if (isDueMonth(payee, month)) {
        // The whole amount, but only in the months it's due.
        const targets = fundingPaydays(paydays, payee.dueDay, ym)
        splitEvenly(payee.defaultAmountCents, targets.length).forEach((cents, i) =>
          writes.push({ paydayId: targets[i].id, payeeId: payee.id, plannedCents: cents }),
        )
      }
    } else {
      const targets = fundingPaydays(paydays, payee.dueDay, ym)
      splitEvenly(payee.defaultAmountCents, targets.length).forEach((cents, i) =>
        writes.push({ paydayId: targets[i].id, payeeId: payee.id, plannedCents: cents }),
      )
    }
  }
  return writes.filter((w) => w.plannedCents !== 0)
}

/**
 * Copy last month's plan onto this month's paydays by position
 * (1st payday -> 1st payday, ...). When the payday counts differ:
 * - fewer paydays now: monthly bills fold the extra into the last payday,
 *   per-payday items drop it.
 * - more paydays now: per-payday items repeat (their typical amount, or the
 *   last value), monthly bills get nothing extra.
 * Periodic bills paid in one lump are never copied (last month's lump
 * belongs to last month); use fillFromDefaults for those. Savings goals
 * aren't copied either: what went in last month was whatever you could spare.
 */
export function copyPlan(
  previous: { paydayIds: number[]; allocations: Pick<PlanAllocation, 'paydayId' | 'payeeId' | 'plannedCents'>[] },
  currentPaydayIds: number[],
  payees: Payee[],
): AllocationWrite[] {
  const m = currentPaydayIds.length
  const n = previous.paydayIds.length
  if (!m || !n) return []

  const position = new Map(previous.paydayIds.map((id, i) => [id, i]))
  const payeeById = new Map(payees.map((p) => [p.id, p]))
  const byPayee = new Map<number, number[]>()
  for (const a of previous.allocations) {
    const i = position.get(a.paydayId)
    if (i === undefined || !a.plannedCents) continue
    const values = byPayee.get(a.payeeId) ?? new Array<number>(n).fill(0)
    values[i] += a.plannedCents
    byPayee.set(a.payeeId, values)
  }

  const writes: AllocationWrite[] = []
  for (const [payeeId, prev] of byPayee) {
    const payee = payeeById.get(payeeId)
    if (!payee || payee.archived || isPeriodicLump(payee) || payee.defaultMode === 'goal') continue
    const perPayday = payee.defaultMode === 'per_payday'
    const next = new Array<number>(m).fill(0)
    for (let i = 0; i < Math.min(n, m); i++) next[i] = prev[i]
    if (n > m && !perPayday) next[m - 1] += sumCents(prev.slice(m))
    if (m > n && perPayday) {
      const repeat = payee.defaultAmountCents || prev[n - 1]
      for (let i = n; i < m; i++) next[i] = repeat
    }
    next.forEach((cents, i) => {
      if (cents) writes.push({ paydayId: currentPaydayIds[i], payeeId, plannedCents: cents })
    })
  }
  return writes
}

/** Spread one amount over the chosen paydays; every other payday gets 0. */
export function splitAcross(totalCents: number, chosen: number[], allPaydayIds: number[], payeeId: number) {
  // Keep payday order so leftover cents land on the earliest payday.
  const ordered = allPaydayIds.filter((id) => chosen.includes(id))
  const parts = splitEvenly(totalCents, ordered.length)
  const amount = new Map(ordered.map((id, i) => [id, parts[i]]))
  return allPaydayIds.map((paydayId) => ({ paydayId, payeeId, plannedCents: amount.get(paydayId) ?? 0 }))
}

/**
 * Rough monthly cost of a payee: per-payday amounts count ~4.33 times (52 weeks / 12).
 * A savings goal has no monthly cost; its amount is a target, not a bill.
 */
export function typicalMonthlyCents(p: Pick<Payee, 'defaultAmountCents' | 'defaultMode' | 'intervalMonths'>) {
  if (p.defaultMode === 'goal') return 0
  if (p.defaultMode === 'per_payday') return Math.round((p.defaultAmountCents * 52) / 12)
  if (p.defaultMode === 'periodic') return Math.round(p.defaultAmountCents / p.intervalMonths)
  return p.defaultAmountCents
}

export const isPeriodicLump = (p: Pick<Payee, 'defaultMode' | 'billPlan'>) =>
  p.defaultMode === 'periodic' && p.billPlan === 'lump'

type Schedule = Pick<Payee, 'dueMonth' | 'intervalMonths'>

/** Is a periodic bill due in this calendar month (1-12)? */
export function isDueMonth(p: Schedule, month: number) {
  if (!p.dueMonth || !p.intervalMonths) return false
  const diff = (((month - p.dueMonth) % p.intervalMonths) + p.intervalMonths) % p.intervalMonths
  return diff === 0
}

/** Every calendar month (1-12) a periodic bill is due, in order: every 4 months from March -> [3, 7, 11]. */
export function dueMonthsOf(p: Schedule): number[] {
  return Array.from({ length: 12 }, (_, i) => i + 1).filter((m) => isDueMonth(p, m))
}

/** Next time a periodic bill is due, on or after `from` (day defaults to the 1st, clamped to month length). */
export function nextDueDate(p: Schedule & Pick<Payee, 'dueDay'>, from: ISODate): ISODate | null {
  if (!p.dueMonth) return null
  let ym = from.slice(0, 7)
  for (let i = 0; i < 13; i++, ym = addMonths(ym, 1)) {
    if (!isDueMonth(p, Number(ym.slice(5, 7)))) continue
    const day = Math.min(p.dueDay ?? 1, daysInMonth(ym))
    const date = `${ym}-${String(day).padStart(2, '0')}`
    if (date >= from) return date
  }
  return null
}

export type AccountPlan = {
  /** null = no account set on the payee or the allocation. */
  accountId: number | null
  totalCents: number
  byPayday: Map<number, number>
  payees: { payeeId: number; totalCents: number }[]
}

/**
 * Planned money grouped by the account it gets paid from (the spreadsheet's
 * Bill / Amount / Account panel). An allocation's own account wins over the
 * payee's default.
 */
export function plannedByAccount(plan: Pick<MonthPlan, 'allocations' | 'payees'>): AccountPlan[] {
  const payeeById = new Map(plan.payees.map((p) => [p.id, p]))
  const groups = new Map<number | null, AccountPlan & { payeeTotals: Map<number, number> }>()
  for (const a of plan.allocations) {
    if (!a.plannedCents) continue
    const accountId = a.accountId ?? payeeById.get(a.payeeId)?.defaultAccountId ?? null
    const g =
      groups.get(accountId) ??
      ({ accountId, totalCents: 0, byPayday: new Map(), payees: [], payeeTotals: new Map() } as AccountPlan & {
        payeeTotals: Map<number, number>
      })
    g.totalCents += a.plannedCents
    g.byPayday.set(a.paydayId, (g.byPayday.get(a.paydayId) ?? 0) + a.plannedCents)
    g.payeeTotals.set(a.payeeId, (g.payeeTotals.get(a.payeeId) ?? 0) + a.plannedCents)
    groups.set(accountId, g)
  }
  return [...groups.values()]
    .map(({ payeeTotals, ...g }) => ({
      ...g,
      payees: [...payeeTotals].map(([payeeId, totalCents]) => ({ payeeId, totalCents })).sort((x, y) => y.totalCents - x.totalCents),
    }))
    .sort((x, y) => (x.accountId === null ? 1 : y.accountId === null ? -1 : y.totalCents - x.totalCents))
}

export type PaydayActuals = {
  /** Sum of actual income entered; null if none entered yet. */
  receivedCents: number | null
  spentCents: number
  /** Planned amount of only the cells that have an actual. */
  plannedForEnteredCents: number
  /** plannedForEntered - spent: positive = under plan so far, negative = over. */
  varianceCents: number
  enteredCount: number
}

export type ActualsSummary = {
  paydays: Map<number, PaydayActuals>
  /** Actual per payee for the month (only payees with at least one actual). */
  payeeActual: Map<number, number>
  categoryActual: Map<number, number>
  month: {
    expectedIncomeCents: number
    receivedCents: number
    spentCents: number
    plannedCents: number
    varianceCents: number
    /** Income received minus spent. */
    netCents: number
  }
}

/** Plan vs actual for a month. Cells without an actual don't count toward variance. */
export function summarizeActuals(plan: Pick<MonthPlan, 'paydays' | 'allocations' | 'payees'>): ActualsSummary {
  const paydays = new Map<number, PaydayActuals>()
  let expectedIncomeCents = 0
  for (const p of plan.paydays) {
    const entered = p.income.filter((i) => i.actualCents !== null)
    expectedIncomeCents += sumCents(p.income.map((i) => i.expectedCents))
    paydays.set(p.id, {
      receivedCents: entered.length ? sumCents(entered.map((i) => i.actualCents)) : null,
      spentCents: 0,
      plannedForEnteredCents: 0,
      varianceCents: 0,
      enteredCount: 0,
    })
  }

  const categoryOf = new Map(plan.payees.map((p) => [p.id, p.categoryId]))
  const payeeActual = new Map<number, number>()
  const categoryActual = new Map<number, number>()
  let plannedCents = 0

  for (const a of plan.allocations) {
    plannedCents += a.plannedCents
    const actual = allocationActual(a)
    if (actual === null) continue
    const day = paydays.get(a.paydayId)
    if (day) {
      day.spentCents += actual
      day.plannedForEnteredCents += a.plannedCents
      day.varianceCents = day.plannedForEnteredCents - day.spentCents
      day.enteredCount++
    }
    payeeActual.set(a.payeeId, (payeeActual.get(a.payeeId) ?? 0) + actual)
    const cat = categoryOf.get(a.payeeId)
    if (cat !== undefined) categoryActual.set(cat, (categoryActual.get(cat) ?? 0) + actual)
  }

  const days = [...paydays.values()]
  const receivedCents = sumCents(days.map((d) => d.receivedCents))
  const spentCents = sumCents(days.map((d) => d.spentCents))
  return {
    paydays,
    payeeActual,
    categoryActual,
    month: {
      expectedIncomeCents,
      receivedCents,
      spentCents,
      plannedCents,
      varianceCents: sumCents(days.map((d) => d.varianceCents)),
      netCents: receivedCents - spentCents,
    },
  }
}

/**
 * What a payee's setup says this month should get, or null if it has no
 * typical amount. Used to warn when the plan comes up short.
 */
export function expectedForMonth(
  p: Pick<Payee, 'defaultAmountCents' | 'defaultMode' | 'intervalMonths' | 'dueMonth' | 'billPlan' | 'archived'>,
  paydayCount: number,
  month: number,
): number | null {
  if (p.archived || p.defaultAmountCents <= 0) return null
  // A savings goal never expects a set amount, so it's never "short" (D79).
  if (p.defaultMode === 'goal') return null
  if (p.defaultMode === 'per_payday') return p.defaultAmountCents * paydayCount
  if (p.defaultMode === 'periodic') {
    if (p.billPlan === 'save') return Math.round(p.defaultAmountCents / p.intervalMonths)
    return isDueMonth(p, month) ? p.defaultAmountCents : null
  }
  return p.defaultAmountCents
}

export type FundMonthCheck = {
  /**
   * 'month': a rolling fund (Groceries) is full with one month's worth.
   * 'goal': a fund saving toward a bill (Christmas) is full at the bill amount.
   * 'target': a savings goal (vacation) is full at its goal; it's never short (D79).
   */
  kind: 'month' | 'goal' | 'target'
  /** What "full" is this month. */
  fullCents: number
  /** The payee's usual amount for the month (for 'goal', the monthly share). */
  expectedCents: number
  /** Balance carried in from before this month (negative if overspent). */
  carriedCents: number
  plannedCents: number
  /** What this month's plan should add (never below 0). */
  neededCents: number
  shortCents: number
  /** Planned money beyond full (never more than what's planned). */
  overCents: number
  /** Carried + planned reaches full (within a dollar). */
  funded: boolean
}

/**
 * Is this month's plan for a sinking fund short of full, or over it? (D78)
 * Money carried in from earlier months counts toward full, so a fund with
 * leftovers needs less, and planning the usual amount on top of them is "over".
 * Null for payees that aren't funds, have no usual amount, or are pay-when-due bills.
 */
export function checkFundMonth(
  p: Pick<Payee, 'isFund' | 'defaultAmountCents' | 'defaultMode' | 'intervalMonths' | 'dueMonth' | 'billPlan' | 'archived'>,
  paydayCount: number,
  month: number,
  carriedCents: number,
  plannedCents: number,
): FundMonthCheck | null {
  if (!p.isFund || isPeriodicLump(p)) return null
  if (p.defaultMode === 'goal') {
    if (p.archived || p.defaultAmountCents <= 0) return null
    const fullCents = p.defaultAmountCents
    return {
      kind: 'target',
      fullCents,
      expectedCents: 0,
      carriedCents,
      plannedCents,
      neededCents: Math.max(0, fullCents - carriedCents),
      shortCents: 0,
      overCents: overFull(fullCents, carriedCents, plannedCents),
      funded: fullCents - (carriedCents + plannedCents) < 100,
    }
  }
  const expectedCents = expectedForMonth(p, paydayCount, month)
  if (expectedCents === null) return null
  const kind = p.defaultMode === 'periodic' ? 'goal' : 'month'
  const fullCents = kind === 'goal' ? p.defaultAmountCents : expectedCents
  const room = Math.max(0, fullCents - carriedCents)
  const neededCents = kind === 'goal' ? Math.min(expectedCents, room) : room
  return {
    kind,
    fullCents,
    expectedCents,
    carriedCents,
    plannedCents,
    neededCents,
    shortCents: ignoreCents(Math.max(0, neededCents - plannedCents)),
    overCents: overFull(fullCents, carriedCents, plannedCents),
    funded: fullCents - (carriedCents + plannedCents) < 100,
  }
}

const overFull = (fullCents: number, carriedCents: number, plannedCents: number) =>
  ignoreCents(Math.min(Math.max(0, plannedCents), Math.max(0, carriedCents + plannedCents - fullCents)))

/**
 * A savings goal whose date is before this month is done (D79): the money was
 * likely spent, so the plan stops checking it until a new goal is set.
 */
export function goalPassed(p: Pick<Payee, 'defaultMode' | 'goalDate'>, ym: YearMonth) {
  return p.defaultMode === 'goal' && !!p.goalDate && p.goalDate < `${ym}-01`
}

/**
 * Rough amount per paycheck to reach a savings goal by its date: what's left
 * divided by the paydays from `from` through the goal date (D79). The caller
 * passes the projected balance (planned contributions included) and starts
 * `from` after the paydays already planned, so the two don't overlap.
 * Null when there's no date, nothing left to save, or no paydays left.
 */
export function goalPace(
  goal: { goalCents: number; goalDate: ISODate | null; balanceCents: number },
  payDates: (from: ISODate, to: ISODate) => ISODate[],
  from: ISODate,
): { perPaydayCents: number; paydays: number } | null {
  const left = goal.goalCents - goal.balanceCents
  if (!goal.goalDate || left <= 0 || goal.goalDate < from) return null
  const paydays = payDates(from, goal.goalDate).length
  if (!paydays) return null
  return { perPaydayCents: Math.ceil(left / paydays), paydays }
}

/**
 * What a savings goal should get this month, and per empty payday (D80).
 * The goal less what's carried in is spread evenly over this month's paydays
 * (those after the fund starts and on or before the goal date) and the pay
 * dates after this month through the goal date (`laterPaydays`).
 *
 * - `monthCents`: this month's even share, from the balance carried in, so it
 *   doesn't move while you type. Null without a goal date.
 * - `perPaydayCents`: suggestion for each empty payday this month: what's
 *   still to go after this month's plan, over the empty paydays and later
 *   ones. Null without a date or when nothing is left.
 * - `toGoCents`: goal less carried in and this month's plan.
 * Suggestions round up to whole dollars, since they're meant to be typed in.
 */
export function goalMonthPlan(
  goal: { goalCents: number; goalDate: ISODate | null; openingDate: ISODate | null },
  carriedCents: number,
  paydays: { id: number; date: ISODate; plannedCents: number }[],
  laterPaydays: number,
): { monthCents: number | null; perPaydayCents: number | null; toGoCents: number; eligible: Set<number> } {
  const eligible = paydays.filter(
    (p) => (!goal.openingDate || p.date > goal.openingDate) && (!goal.goalDate || p.date <= goal.goalDate),
  )
  const planned = sumCents(eligible.map((p) => p.plannedCents))
  const startLeft = Math.max(0, goal.goalCents - carriedCents)
  const toGoCents = Math.max(0, goal.goalCents - carriedCents - planned)
  const ids = new Set(eligible.map((p) => p.id))
  if (!goal.goalDate) return { monthCents: null, perPaydayCents: null, toGoCents, eligible: ids }
  const total = eligible.length + laterPaydays
  const monthCents = total && eligible.length ? wholeUp((startLeft * eligible.length) / total) : null
  const emptyHere = eligible.filter((p) => !p.plannedCents).length
  const perPaydayCents = toGoCents > 0 && emptyHere ? wholeUp(toGoCents / (emptyHere + laterPaydays)) : null
  return { monthCents, perPaydayCents, toGoCents, eligible: ids }
}

const wholeUp = (cents: number) => Math.ceil(cents / 100) * 100

/** Under a dollar off is rounding ($654 planned for a $653.65 bill), not worth a warning. */
const ignoreCents = (cents: number) => (cents < 100 ? 0 : cents)
