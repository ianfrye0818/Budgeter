import { describe, expect, it } from 'vitest'

import {
  allocationActual,
  budgetDay,
  checkFundMonth,
  copyPlan,
  fillFromDefaults,
  dueMonthsOf,
  expectedForMonth,
  fundingPaydays,
  goalMonthPlan,
  goalPace,
  goalPassed,
  isDueMonth,
  nextDueDate,
  plannedByAccount,
  splitAcross,
  summarizeActuals,
  summarizePlan,
  typicalMonthlyCents,
} from './planning'
import type { Payee, PlanAllocation, PlanPayday } from './types'

const payee = (id: number, over: Partial<Payee> = {}): Payee => ({
  id,
  categoryId: 1,
  name: `P${id}`,
  defaultAccountId: null,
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
  ...over,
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

// November 2026 from the spreadsheet
const nov: PlanPayday[] = [
  { id: 1, date: '2026-11-06', scheduledDate: null, rolloverCents: 0, notes: null, income: [{ incomeSourceId: 1, expectedCents: 90000, actualCents: null }, { incomeSourceId: 2, expectedCents: 160000, actualCents: null }] },
  { id: 2, date: '2026-11-13', scheduledDate: null, rolloverCents: 0, notes: null, income: [{ incomeSourceId: 1, expectedCents: 90000, actualCents: 90000 }] },
  { id: 3, date: '2026-11-20', scheduledDate: null, rolloverCents: 0, notes: null, income: [{ incomeSourceId: 1, expectedCents: 90000, actualCents: null }, { incomeSourceId: 2, expectedCents: 160000, actualCents: null }] },
  { id: 4, date: '2026-11-27', scheduledDate: null, rolloverCents: 0, notes: null, income: [{ incomeSourceId: 1, expectedCents: 90000, actualCents: null }] },
]
const RENT = 10
const GROCERIES = 11

describe('summarizePlan', () => {
  it('computes left to assign per payday and for the month', () => {
    const payees = [payee(RENT, { categoryId: 7 }), payee(GROCERIES, { categoryId: 8 })]
    const allocations = [alloc(1, RENT, 70000), alloc(3, RENT, 42000), ...[1, 2, 3, 4].map((d) => alloc(d, GROCERIES, 30000))]
    const s = summarizePlan({ paydays: nov, allocations, payees })

    expect(s.paydays.get(1)).toEqual({ incomeCents: 250000, actualIncomeCents: null, rolloverCents: 0, plannedCents: 100000, leftCents: 150000 })
    expect(s.paydays.get(2)?.actualIncomeCents).toBe(90000)
    expect(s.payeePlanned.get(RENT)).toBe(112000)
    expect(s.categoryPlanned.get(8)).toBe(120000)
    expect(s.month).toEqual({ incomeCents: 680000, rolloverCents: 0, plannedCents: 232000, leftCents: 448000 })
  })

  it('adds rollover to left to assign without counting it as income', () => {
    const paydays = nov.map((p) => (p.id === 2 ? { ...p, rolloverCents: 12345 } : p.id === 3 ? { ...p, rolloverCents: -5000 } : p))
    const s = summarizePlan({ paydays, allocations: [alloc(2, GROCERIES, 90000)], payees: [payee(GROCERIES)] })

    expect(s.paydays.get(2)).toMatchObject({ incomeCents: 90000, rolloverCents: 12345, leftCents: 12345 })
    expect(s.paydays.get(3)).toMatchObject({ incomeCents: 250000, rolloverCents: -5000, leftCents: 245000 })
    expect(s.month).toEqual({ incomeCents: 680000, rolloverCents: 7345, plannedCents: 90000, leftCents: 597345 })
  })

  it('leaves rollover out of actuals', () => {
    const paydays = nov.map((p) => (p.id === 2 ? { ...p, rolloverCents: 12345 } : p))
    const a = summarizeActuals({ paydays, allocations: [], payees: [] })
    expect(a.paydays.get(2)?.receivedCents).toBe(90000)
    expect(a.month).toMatchObject({ expectedIncomeCents: 680000, receivedCents: 90000, netCents: 90000 })
  })
})

describe('allocationActual', () => {
  it('prefers transactions over the quick entry', () => {
    expect(allocationActual(alloc(1, 1, 0, { actualCents: 500 }))).toBe(500)
    expect(allocationActual(alloc(1, 1, 0, { actualCents: 500, txnCents: 725, txnCount: 2 }))).toBe(725)
    expect(allocationActual(alloc(1, 1, 0))).toBeNull()
  })
})

describe('fundingPaydays', () => {
  it('uses paydays on or before the due day, else all of them', () => {
    expect(fundingPaydays(nov, 20, '2026-11').map((p) => p.id)).toEqual([1, 2, 3])
    expect(fundingPaydays(nov, 1, '2026-11').map((p) => p.id)).toEqual([1, 2, 3, 4])
    expect(fundingPaydays(nov, null, '2026-11').map((p) => p.id)).toEqual([1, 2, 3, 4])
  })

  it('treats a payday moved into the previous month as the start of the month', () => {
    // January 2027: the Jan 1 payday was paid early on Dec 31
    const jan = [
      { id: 1, date: '2026-12-31' },
      { id: 2, date: '2027-01-08' },
      { id: 3, date: '2027-01-15' },
    ]
    expect(fundingPaydays(jan, 5, '2027-01').map((p) => p.id)).toEqual([1])
    expect(budgetDay('2026-12-31', '2027-01')).toBe(0)
    expect(budgetDay('2027-02-01', '2027-01')).toBe(32)
    expect(budgetDay('2027-01-15', '2027-01')).toBe(15)
    // A lump-sum bill due in January still lands in January
    const due = payee(30, { defaultMode: 'periodic', defaultAmountCents: 12000, dueMonth: 1, billPlan: 'lump' })
    expect(fillFromDefaults([due], jan, new Set(), '2027-01').reduce((t, w) => t + w.plannedCents, 0)).toBe(12000)
  })
})

describe('fillFromDefaults', () => {
  it('splits monthly bills and repeats per-payday amounts, skipping planned payees', () => {
    const payees = [
      payee(RENT, { defaultAmountCents: 112000, dueDay: 13 }),
      payee(GROCERIES, { defaultAmountCents: 30000, defaultMode: 'per_payday' }),
      payee(12, { defaultAmountCents: 11800 }), // already planned
      payee(13, { defaultAmountCents: 5000, archived: true }),
      payee(14), // no default
    ]
    const writes = fillFromDefaults(payees, nov, new Set([12]), '2026-11')
    expect(writes.filter((w) => w.payeeId === RENT)).toEqual([
      { paydayId: 1, payeeId: RENT, plannedCents: 56000 },
      { paydayId: 2, payeeId: RENT, plannedCents: 56000 },
    ])
    expect(writes.filter((w) => w.payeeId === GROCERIES).map((w) => w.plannedCents)).toEqual([30000, 30000, 30000, 30000])
    expect(writes.some((w) => [12, 13, 14].includes(w.payeeId))).toBe(false)
  })
})

describe('copyPlan', () => {
  const payees = [payee(RENT), payee(GROCERIES, { defaultMode: 'per_payday', defaultAmountCents: 30000 })]
  const octIds = [101, 102, 103, 104, 105] // October has 5 paydays
  const octAllocs = [
    alloc(101, RENT, 70000),
    alloc(103, RENT, 42000),
    alloc(105, RENT, 1000),
    ...octIds.map((id) => alloc(id, GROCERIES, 30000)),
  ]

  it('maps by position and folds extra monthly amounts into the last payday', () => {
    const writes = copyPlan({ paydayIds: octIds, allocations: octAllocs }, [1, 2, 3, 4], payees)
    expect(writes.filter((w) => w.payeeId === RENT)).toEqual([
      { paydayId: 1, payeeId: RENT, plannedCents: 70000 },
      { paydayId: 3, payeeId: RENT, plannedCents: 42000 },
      { paydayId: 4, payeeId: RENT, plannedCents: 1000 },
    ])
    // per-payday groceries: 4 x 300, the 5th is dropped
    expect(writes.filter((w) => w.payeeId === GROCERIES)).toHaveLength(4)
  })

  it('repeats per-payday items into an extra payday', () => {
    const fourIds = [1, 2, 3, 4]
    const novAllocs = [alloc(1, RENT, 70000), ...fourIds.map((id) => alloc(id, GROCERIES, 30000))]
    const writes = copyPlan({ paydayIds: fourIds, allocations: novAllocs }, octIds, payees)
    expect(writes.filter((w) => w.payeeId === GROCERIES).map((w) => w.paydayId)).toEqual(octIds)
    expect(writes.filter((w) => w.payeeId === RENT)).toEqual([{ paydayId: 101, payeeId: RENT, plannedCents: 70000 }])
  })

  it('skips archived payees', () => {
    const writes = copyPlan({ paydayIds: [1], allocations: [alloc(1, RENT, 5)] }, [9], [payee(RENT, { archived: true })])
    expect(writes).toEqual([])
  })
})

describe('splitAcross', () => {
  it('spreads over chosen paydays in payday order and zeroes the rest', () => {
    expect(splitAcross(112001, [3, 1], [1, 2, 3, 4], RENT)).toEqual([
      { paydayId: 1, payeeId: RENT, plannedCents: 56001 },
      { paydayId: 2, payeeId: RENT, plannedCents: 0 },
      { paydayId: 3, payeeId: RENT, plannedCents: 56000 },
      { paydayId: 4, payeeId: RENT, plannedCents: 0 },
    ])
  })
})

describe('plannedByAccount', () => {
  it('groups by allocation account, then payee default, then unassigned', () => {
    const payees = [payee(RENT, { defaultAccountId: 1 }), payee(GROCERIES, { defaultAccountId: 2 }), payee(12)]
    const allocations = [
      alloc(1, RENT, 70000),
      alloc(3, RENT, 42000, { accountId: 3 }), // paid from a different account this time
      alloc(1, GROCERIES, 30000),
      alloc(2, GROCERIES, 30000),
      alloc(1, 12, 1000),
      alloc(2, 12, 0), // ignored
    ]
    const groups = plannedByAccount({ allocations, payees })
    expect(groups.map((g) => [g.accountId, g.totalCents])).toEqual([
      [1, 70000],
      [2, 60000],
      [3, 42000],
      [null, 1000],
    ])
    expect(groups[1].byPayday.get(2)).toBe(30000)
    expect(groups[0].payees).toEqual([{ payeeId: RENT, totalCents: 70000 }])
  })
})

describe('summarizeActuals', () => {
  it('compares actuals to plan only where actuals exist', () => {
    const payees = [payee(RENT, { categoryId: 7 }), payee(GROCERIES, { categoryId: 8 })]
    const allocations = [
      alloc(1, RENT, 70000, { actualCents: 70000 }),
      alloc(1, GROCERIES, 30000, { actualCents: 10000, txnCents: 34210, txnCount: 3 }), // transactions win
      alloc(2, GROCERIES, 30000), // no actual yet
      alloc(3, GROCERIES, 0, { actualCents: 1500 }), // unplanned spending
    ]
    const s = summarizeActuals({ paydays: nov, allocations, payees })
    expect(s.paydays.get(1)).toEqual({
      receivedCents: null,
      spentCents: 104210,
      plannedForEnteredCents: 100000,
      varianceCents: -4210,
      enteredCount: 2,
    })
    expect(s.paydays.get(2)).toMatchObject({ receivedCents: 90000, spentCents: 0, enteredCount: 0 })
    expect(s.payeeActual.get(GROCERIES)).toBe(35710)
    expect(s.categoryActual.get(7)).toBe(70000)
    expect(s.month).toEqual({
      expectedIncomeCents: 680000,
      receivedCents: 90000,
      spentCents: 105710,
      plannedCents: 130000,
      varianceCents: -5710,
      netCents: 90000 - 105710,
    })
  })
})

describe('bills due every few months', () => {
  const carTaxes = payee(20, { defaultMode: 'periodic', defaultAmountCents: 60000, dueMonth: 11, dueDay: 15, billPlan: 'lump' })
  const amazon = payee(21, { defaultMode: 'periodic', defaultAmountCents: 13900, dueMonth: 3, billPlan: 'save', isFund: true })
  const insurance = payee(22, { defaultMode: 'periodic', intervalMonths: 6, defaultAmountCents: 48000, dueMonth: 5, dueDay: 20, billPlan: 'lump' })
  const every4 = { dueMonth: 3, intervalMonths: 4 }

  it('plans a lump-sum bill only in its due months, before the due day', () => {
    expect(fillFromDefaults([carTaxes], nov, new Set(), '2026-11')).toEqual([
      { paydayId: 1, payeeId: 20, plannedCents: 30000 },
      { paydayId: 2, payeeId: 20, plannedCents: 30000 },
    ])
    expect(fillFromDefaults([carTaxes], [{ id: 9, date: '2026-12-04' }], new Set(), '2026-12')).toEqual([])
    // every 6 months from May -> also due in November
    expect(fillFromDefaults([insurance], nov, new Set(), '2026-11').map((w) => w.plannedCents)).toEqual([16000, 16000, 16000])
    expect(fillFromDefaults([insurance], [{ id: 9, date: '2026-12-04' }], new Set(), '2026-12')).toEqual([])
  })

  it('saves an even share every month for a save-up bill', () => {
    const writes = fillFromDefaults([amazon], nov, new Set(), '2026-11')
    expect(writes.map((w) => w.plannedCents)).toEqual([290, 290, 289, 289]) // 139.00 / 12 = 11.58, extra cents first
    const sixMonthly = fillFromDefaults([{ ...insurance, billPlan: 'save' }], nov, new Set(), '2026-11')
    expect(sixMonthly.reduce((s, w) => s + w.plannedCents, 0)).toBe(8000) // $480 / 6
  })

  it('never copies a lump-sum bill into the next month', () => {
    const writes = copyPlan(
      { paydayIds: [1, 2], allocations: [alloc(1, 20, 30000), alloc(1, 21, 290)] },
      [5, 6],
      [carTaxes, amazon],
    )
    expect(writes).toEqual([{ paydayId: 5, payeeId: 21, plannedCents: 290 }])
  })

  it('knows which months a bill is due and when it is next due', () => {
    expect(dueMonthsOf(every4)).toEqual([3, 7, 11])
    expect(dueMonthsOf({ dueMonth: 11, intervalMonths: 3 })).toEqual([2, 5, 8, 11])
    expect(isDueMonth(every4, 7)).toBe(true)
    expect(isDueMonth(every4, 8)).toBe(false)
    expect(nextDueDate(carTaxes, '2026-11-26')).toBe('2027-11-15')
    expect(nextDueDate(carTaxes, '2026-11-10')).toBe('2026-11-15')
    expect(nextDueDate(insurance, '2026-11-26')).toBe('2027-05-20')
    expect(nextDueDate({ ...every4, dueDay: 31 }, '2026-12-01')).toBe('2027-03-31')
    expect(nextDueDate({ dueMonth: 2, intervalMonths: 12, dueDay: 31 }, '2027-01-01')).toBe('2027-02-28')
    expect(nextDueDate({ dueMonth: null, intervalMonths: 12, dueDay: 1 }, '2027-01-01')).toBeNull()
  })

  it('counts its share toward a typical month', () => {
    expect(typicalMonthlyCents(carTaxes)).toBe(5000)
    expect(typicalMonthlyCents(insurance)).toBe(8000)
  })
})

describe('expectedForMonth', () => {
  it('follows each kind of payee setup', () => {
    expect(expectedForMonth(payee(1, { defaultAmountCents: 112000 }), 4, 11)).toBe(112000)
    expect(expectedForMonth(payee(1, { defaultAmountCents: 30000, defaultMode: 'per_payday' }), 5, 10)).toBe(150000)
    const sixMonthly = payee(1, { defaultMode: 'periodic', intervalMonths: 6, defaultAmountCents: 48000, dueMonth: 5 })
    expect(expectedForMonth(sixMonthly, 4, 11)).toBe(8000) // saving $80 a month
    expect(expectedForMonth({ ...sixMonthly, billPlan: 'lump' }, 4, 11)).toBe(48000) // due in Nov
    expect(expectedForMonth({ ...sixMonthly, billPlan: 'lump' }, 4, 12)).toBeNull() // not due in Dec
  })

  it('has no expectation without a typical amount, or when archived', () => {
    expect(expectedForMonth(payee(1), 4, 11)).toBeNull()
    expect(expectedForMonth(payee(1, { defaultAmountCents: 500, archived: true }), 4, 11)).toBeNull()
  })
})

describe('checkFundMonth', () => {
  const groceries = payee(1, { isFund: true, defaultMode: 'per_payday', defaultAmountCents: 30000 })
  const christmas = payee(2, { isFund: true, defaultMode: 'periodic', dueMonth: 12, intervalMonths: 12, defaultAmountCents: 120000 })

  it('a rolling fund is full with one month of its usual amount', () => {
    expect(checkFundMonth(groceries, 4, 12, 0, 120000)).toMatchObject({ kind: 'month', fullCents: 120000, shortCents: 0, overCents: 0 })
    expect(checkFundMonth(groceries, 5, 12, 0, 120000)).toMatchObject({ fullCents: 150000, shortCents: 30000 })
  })

  it('counts money carried in toward full', () => {
    // $100 left from last month: $1,100 is enough, the usual $1,200 is $100 over.
    expect(checkFundMonth(groceries, 4, 12, 10000, 110000)).toMatchObject({ neededCents: 110000, shortCents: 0, overCents: 0 })
    expect(checkFundMonth(groceries, 4, 12, 10000, 120000)).toMatchObject({ overCents: 10000 })
    // Overspent by $50 last month: it takes $1,250 to be full again.
    expect(checkFundMonth(groceries, 4, 12, -5000, 120000)).toMatchObject({ neededCents: 125000, shortCents: 5000 })
  })

  it('ignores less than a dollar either way', () => {
    expect(checkFundMonth(groceries, 4, 12, 0, 120099)).toMatchObject({ overCents: 0 })
    expect(checkFundMonth(groceries, 4, 12, 0, 119901)).toMatchObject({ shortCents: 0 })
  })

  it('over is never more than what is planned', () => {
    expect(checkFundMonth(groceries, 4, 12, 200000, 30000)).toMatchObject({ neededCents: 0, overCents: 30000 })
    expect(checkFundMonth(groceries, 4, 12, 200000, 0)).toMatchObject({ shortCents: 0, overCents: 0 })
  })

  it('a fund saving for a bill is full at the bill amount', () => {
    expect(checkFundMonth(christmas, 4, 3, 30000, 10000)).toMatchObject({ kind: 'goal', fullCents: 120000, neededCents: 10000, shortCents: 0, overCents: 0 })
    // Nearly saved: only $50 more needed this month, so the usual $100 is $50 over.
    expect(checkFundMonth(christmas, 4, 11, 115000, 10000)).toMatchObject({ neededCents: 5000, overCents: 5000 })
    // Fully saved: nothing needed, no shortfall for planning $0.
    expect(checkFundMonth(christmas, 4, 11, 120000, 0)).toMatchObject({ neededCents: 0, shortCents: 0, overCents: 0 })
  })

  it('skips payees that are not funds, have no amount, or are paid when due', () => {
    expect(checkFundMonth({ ...groceries, isFund: false }, 4, 12, 0, 0)).toBeNull()
    expect(checkFundMonth({ ...groceries, defaultAmountCents: 0 }, 4, 12, 0, 0)).toBeNull()
    expect(checkFundMonth({ ...christmas, billPlan: 'lump' }, 4, 12, 0, 0)).toBeNull()
  })
})

describe('savings goals (D79)', () => {
  const vacation = payee(40, { isFund: true, defaultMode: 'goal', defaultAmountCents: 300000, goalDate: '2027-06-15' })

  it('are never filled, copied, expected or counted as a monthly cost', () => {
    expect(fillFromDefaults([vacation], nov, new Set(), '2026-11')).toEqual([])
    expect(copyPlan({ paydayIds: [1], allocations: [alloc(1, 40, 5000)] }, [9], [vacation])).toEqual([])
    expect(expectedForMonth(vacation, 4, 11)).toBeNull()
    expect(typicalMonthlyCents(vacation)).toBe(0)
  })

  it('are never short, and are funded once saved + planned reaches the goal', () => {
    expect(checkFundMonth(vacation, 4, 11, 100000, 0)).toMatchObject({ kind: 'target', shortCents: 0, overCents: 0, funded: false })
    expect(checkFundMonth(vacation, 4, 11, 250000, 50000)).toMatchObject({ funded: true, overCents: 0 })
    expect(checkFundMonth(vacation, 4, 11, 250000, 49950)).toMatchObject({ funded: true }) // within a dollar
    expect(checkFundMonth(vacation, 4, 11, 250000, 70000)).toMatchObject({ funded: true, overCents: 20000 })
    expect(checkFundMonth(vacation, 4, 11, 320000, 0)).toMatchObject({ funded: true, overCents: 0 })
  })

  it('stop being checked after the month of their date', () => {
    expect(goalPassed(vacation, '2027-06')).toBe(false)
    expect(goalPassed(vacation, '2027-07')).toBe(true)
    expect(goalPassed({ ...vacation, goalDate: null }, '2099-01')).toBe(false)
    expect(goalPassed({ ...vacation, defaultMode: 'monthly' }, '2099-01')).toBe(false)
  })

  it('suggests a pace per payday until the date', () => {
    const fridays = (from: string, to: string) =>
      ['2026-12-11', '2026-12-18', '2026-12-25', '2027-01-01'].filter((d) => d >= from && d <= to)
    const goal = { goalCents: 300000, goalDate: '2027-01-01', balanceCents: 100000 }
    expect(goalPace(goal, fridays, '2026-12-07')).toEqual({ perPaydayCents: 50000, paydays: 4 })
    expect(goalPace({ ...goal, goalDate: null }, fridays, '2026-12-07')).toBeNull()
    expect(goalPace({ ...goal, balanceCents: 300000 }, fridays, '2026-12-07')).toBeNull()
    expect(goalPace(goal, fridays, '2027-01-02')).toBeNull()
  })
})

describe('goal month plan (D80)', () => {
  const goal = { goalCents: 300000, goalDate: '2027-01-08', openingDate: null }
  const dec = [
    { id: 1, date: '2026-12-04', plannedCents: 0 },
    { id: 2, date: '2026-12-11', plannedCents: 0 },
    { id: 3, date: '2026-12-18', plannedCents: 0 },
    { id: 4, date: '2026-12-25', plannedCents: 0 },
  ]

  it('spreads what is left over this month and later paydays', () => {
    // $2,000 left over 4 + 2 paydays: $333.34 each → month share $1,333.34 → $1,334.
    expect(goalMonthPlan(goal, 100000, dec, 2)).toMatchObject({ monthCents: 133400, perPaydayCents: 33400, toGoCents: 200000 })
  })

  it('suggests less per empty payday once some are planned, but keeps the month share', () => {
    const planned = dec.map((p) => (p.id === 1 ? { ...p, plannedCents: 100000 } : p))
    // $1,000 to go over 3 empty + 2 later paydays.
    expect(goalMonthPlan(goal, 100000, planned, 2)).toMatchObject({ monthCents: 133400, perPaydayCents: 20000, toGoCents: 100000 })
  })

  it('only counts paydays after the fund starts and on or before the date', () => {
    const r = goalMonthPlan({ ...goal, goalDate: '2026-12-18', openingDate: '2026-12-05' }, 0, dec, 0)
    expect([...r.eligible]).toEqual([2, 3])
    expect(r).toMatchObject({ monthCents: 300000, perPaydayCents: 150000 })
  })

  it('has no suggestion without a date, or once the goal is covered', () => {
    expect(goalMonthPlan({ ...goal, goalDate: null }, 100000, dec, 0)).toMatchObject({ monthCents: null, perPaydayCents: null, toGoCents: 200000 })
    expect(goalMonthPlan(goal, 300000, dec, 2)).toMatchObject({ monthCents: 0, perPaydayCents: null, toGoCents: 0 })
  })
})
