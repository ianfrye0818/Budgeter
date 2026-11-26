import { describe, expect, it } from 'vitest'

import { currentBalance, projectSnowball } from './debts'

describe('currentBalance', () => {
  const snapshots = [
    { date: '2025-11-21', balanceCents: 467500 },
    { date: '2026-06-01', balanceCents: 200000 },
  ]
  it('uses the latest snapshot and subtracts later payments', () => {
    const payments = [
      { date: '2026-05-20', cents: 38500 }, // before latest snapshot: already reflected
      { date: '2026-06-05', cents: 38500 },
      { date: '2026-07-05', cents: 38500 },
    ]
    expect(currentBalance(snapshots, payments, '2026-07-31')).toEqual({ balanceCents: 123000, asOf: '2026-06-01', paidSinceCents: 77000 })
    expect(currentBalance(snapshots, payments, '2026-03-01').balanceCents).toBe(467500)
  })
  it('never goes below zero and handles no snapshots', () => {
    expect(currentBalance(snapshots, [{ date: '2026-07-01', cents: 999999 }], '2026-08-01').balanceCents).toBe(0)
    expect(currentBalance([], [], '2026-08-01')).toEqual({ balanceCents: 0, asOf: null, paidSinceCents: 0 })
  })
})

describe('projectSnowball', () => {
  // From the spreadsheet's latest snapshot (2025-11-21), no interest for easy math
  const debts = [
    { id: 1, balanceCents: 74773, minPaymentCents: 3500, aprBps: null }, // Chase
    { id: 2, balanceCents: 180000, minPaymentCents: 1500, aprBps: null }, // Student loan
    { id: 3, balanceCents: 45794, minPaymentCents: 4200, aprBps: null }, // iPhone
  ]

  it('attacks the smallest balance first and rolls freed minimums forward', () => {
    const r = projectSnowball(debts, 20000, '2026-12')
    expect(r.order).toEqual([3, 1, 2])
    // budget = 35 + 15 + 42 + 200 = $292/mo
    expect(r.payoff.get(3)).toBe('2027-01') // 457.94 gone in month 2
    expect(r.payoff.get(1)).toBe('2027-04') // only $26.06 rolls over in Jan, then $242/mo
    // $3,005.67 total at $292/mo -> 11 months
    expect(r.payoff.get(2)).toBe('2027-10')
    expect(r.debtFreeMonth).toBe('2027-10')
    expect(r.timeline[0]).toEqual({ month: '2026-12', balanceCents: 74773 + 180000 + 45794 - 29200 })
    expect(r.timeline.at(-1)?.balanceCents).toBe(0)
  })

  it('pays off sooner with more extra, and adds interest', () => {
    const slow = projectSnowball(debts, 0, '2026-12')
    const fast = projectSnowball(debts, 50000, '2026-12')
    expect(fast.timeline.length).toBeLessThan(slow.timeline.length)

    const withApr = projectSnowball([{ id: 1, balanceCents: 100000, minPaymentCents: 10000, aprBps: 2400 }], 0, '2026-12')
    expect(withApr.totalInterestCents).toBeGreaterThan(0)
    // n = -ln(1 - 0.02*1000/100) / ln(1.02) = 11.3 -> 12 payments instead of 10
    expect(withApr.timeline.length).toBe(12)
  })

  it('reports never when payments cannot cover interest', () => {
    const r = projectSnowball([{ id: 1, balanceCents: 1000000, minPaymentCents: 100, aprBps: 3000 }], 0, '2026-12')
    expect(r.payoff.get(1)).toBeNull()
    expect(r.debtFreeMonth).toBeNull()
  })
})
