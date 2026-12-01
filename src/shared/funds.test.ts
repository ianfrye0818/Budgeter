import { describe, expect, it } from 'vitest'

import { computeFund, type FundMovement } from './funds'

const mv = (date: string, cents: number): FundMovement => ({ date, month: date.slice(0, 7), cents })

describe('computeFund', () => {
  // Christmas fund: $200 on three paydays a month, opening $400 on Nov 1.
  const contributions = [
    mv('2026-10-30', 20000), // before opening date: already in the opening balance
    mv('2026-11-06', 20000),
    mv('2026-11-20', 20000),
    mv('2026-11-27', 20000),
    mv('2026-12-04', 20000),
  ]
  const spending = [mv('2026-11-15', 12500), mv('2026-12-02', 30000)]

  it('adds past contributions, subtracts spending, after the opening date', () => {
    const f = computeFund({ cents: 40000, date: '2026-11-01' }, contributions, spending, '2026-11-26')
    expect(f).toMatchObject({ contributedCents: 40000, spentCents: 12500, balanceCents: 67500 })
    // Nov 27 and Dec 4 are still to come
    expect(f.projectedCents).toBe(67500 + 40000)
    expect(f.months).toEqual([{ month: '2026-11', contributedCents: 40000, spentCents: 12500, endBalanceCents: 67500 }])
  })

  it('carries the balance month to month', () => {
    const f = computeFund({ cents: 40000, date: '2026-11-01' }, contributions, spending, '2026-12-31')
    expect(f.months.map((m) => m.endBalanceCents)).toEqual([87500, 77500])
    expect(f.balanceCents).toBe(77500)
  })

  it('counts everything when there is no opening date', () => {
    const f = computeFund({ cents: 0, date: null }, contributions, spending, '2026-12-31')
    expect(f.contributedCents).toBe(100000)
    expect(f.balanceCents).toBe(100000 - 42500)
  })

  it('can go negative when more is spent than saved', () => {
    const f = computeFund({ cents: 0, date: null }, [mv('2026-11-06', 5000)], [mv('2026-11-07', 9000)], '2026-11-30')
    expect(f.balanceCents).toBe(-4000)
  })
})
