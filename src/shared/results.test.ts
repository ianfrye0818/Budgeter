import { describe, expect, it } from 'vitest'

import { accountResults, categoryResults, overBudget, unplannedSpending } from './results'
import type { MonthPlan, Payee, PlanAllocation, Transaction } from './types'

const payee = (id: number, categoryId: number, defaultAccountId: number | null = null): Payee => ({
  id,
  categoryId,
  name: `P${id}`,
  defaultAccountId,
  defaultAmountCents: 0,
  defaultMode: 'monthly',
  dueDay: null,
  dueMonth: null,
  intervalMonths: 12,
  billPlan: 'save',
  goalDate: null,
  isFund: false,
  fundOpeningCents: 0,
  fundOpeningDate: null,
  notes: null,
  sortOrder: 0,
  archived: false,
})

const alloc = (paydayId: number, payeeId: number, plannedCents: number, over: Partial<PlanAllocation> = {}): PlanAllocation => ({
  paydayId,
  payeeId,
  plannedCents,
  actualCents: null,
  accountId: null,
  note: null,
  txnCents: 0,
  txnCount: 0,
  ...over,
})

const plan: MonthPlan = {
  month: { id: '2026-11', notes: null },
  paydays: [
    { id: 1, date: '2026-11-06', scheduledDate: null, rolloverCents: 0, notes: null, income: [] },
    { id: 2, date: '2026-11-13', scheduledDate: null, rolloverCents: 0, notes: null, income: [] },
  ],
  incomeSources: [],
  categories: [
    { id: 1, name: 'Housing', sortOrder: 0, archived: false },
    { id: 2, name: 'Food', sortOrder: 1, archived: false },
    { id: 3, name: 'Empty', sortOrder: 2, archived: false },
  ],
  payees: [payee(10, 1, 100), payee(11, 2, 200), payee(12, 2), payee(13, 2)],
  allocations: [
    alloc(1, 10, 56000, { actualCents: 56000 }), // rent on plan
    alloc(2, 10, 56000), // not entered yet
    alloc(1, 11, 30000, { actualCents: 5000, txnCents: 34210, txnCount: 2 }), // groceries over (txns win)
    alloc(2, 12, 0, { actualCents: 1500, accountId: 300 }), // unplanned spending
  ],
}

describe('categoryResults', () => {
  it('rolls payees into categories and skips empty ones', () => {
    const r = categoryResults(plan)
    expect(r.map((c) => c.categoryId)).toEqual([1, 2])
    expect(r[0]).toMatchObject({ plannedCents: 112000, actualCents: 56000, differenceCents: 56000 - 56000 })
    expect(r[1]).toMatchObject({ plannedCents: 30000, actualCents: 35710, differenceCents: -4210 - 1500 })
    expect(r[1].payees.map((p) => p.payeeId)).toEqual([11, 12]) // payee 13 has nothing
  })
})

describe('overBudget', () => {
  it('lists overspent payees, worst first', () => {
    expect(overBudget(plan).map((p) => [p.payeeId, p.differenceCents])).toEqual([
      [11, -4210],
      [12, -1500],
    ])
  })
})

describe('accountResults', () => {
  it('counts transactions by their account and quick actuals by the cell account', () => {
    const r = accountResults(plan, [
      { accountId: 200, amountCents: 30000 },
      { accountId: 400, amountCents: 4210 }, // paid groceries with a different card
    ])
    expect(r).toEqual([
      { accountId: 100, plannedCents: 112000, actualCents: 56000 },
      { accountId: 200, plannedCents: 30000, actualCents: 30000 },
      { accountId: 300, plannedCents: 0, actualCents: 1500 },
      { accountId: 400, plannedCents: 0, actualCents: 4210 },
    ])
  })
})

describe('unplannedSpending', () => {
  const txn = (id: number, payeeId: number, amountCents: number, sourceCategory: string | null): Transaction => ({
    id,
    date: '2026-11-10',
    paydayId: 1,
    paydayDate: '2026-11-06',
    payeeId,
    accountId: null,
    amountCents,
    memo: null,
    sourceCategory,
    sourcePayee: null,
  })

  it('lists spending on payees with nothing planned, grouped by source category', () => {
    const unbudgeted = 40
    const withCatchAll: MonthPlan = {
      ...plan,
      payees: [...plan.payees, payee(unbudgeted, 2)],
      allocations: [
        ...plan.allocations,
        alloc(1, unbudgeted, 0, { txnCents: 4200 + 1549 + 1000, txnCount: 3 }),
        alloc(2, unbudgeted, 0, { actualCents: 300 }), // typed in on the plan
      ],
    }
    const txns = [txn(1, unbudgeted, 4200, 'Shopping:Clothing'), txn(2, unbudgeted, 1549, 'Entertainment'), txn(3, unbudgeted, 1000, 'Shopping:Clothing'), txn(4, 11, 999, 'Food')]
    const r = unplannedSpending(withCatchAll, txns)
    // payee 12 (unplanned $15 typed in) and the catch-all; planned payees are excluded
    expect(r.payees.map((p) => [p.payeeId, p.actualCents])).toEqual([
      [unbudgeted, 7049],
      [12, 1500],
    ])
    expect(r.totalCents).toBe(7049 + 1500)
    const catchAll = r.payees[0]
    expect(catchAll.groups.map((g) => [g.category, g.cents, g.transactions.length])).toEqual([
      ['Shopping:Clothing', 5200, 2],
      ['Entertainment', 1549, 1],
    ])
    expect(catchAll.quickCents).toBe(300)
  })
})
