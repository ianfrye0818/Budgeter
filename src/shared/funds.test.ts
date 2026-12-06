import { describe, expect, it } from 'vitest'

import { carriedInto, computeFund, type FundMovement } from './funds'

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

describe('carriedInto', () => {
  const today = '2026-12-05'
  const none = { cents: 0, date: null }
  const rolling = () => 120000 // spends a full month: $300 x 4
  // Groceries: $1,200 a month in; Nov spent $930, Dec has $150 logged so far.
  const contributions = [mv('2026-11-06', 120000), mv('2026-12-03', 120000), mv('2027-01-01', 120000)]
  const spending = [mv('2026-11-08', 93000), mv('2026-12-04', 15000)]

  it('uses what really happened for this month and earlier ones', () => {
    expect(carriedInto(none, contributions, spending, '2026-11', today, rolling)).toBe(0)
    expect(carriedInto(none, contributions, spending, '2026-12', today, rolling)).toBe(27000)
  })

  it('projects months ahead: a rolling fund spends a full month', () => {
    expect(carriedInto(none, contributions, spending, '2027-01', today, rolling)).toBe(27000)
    expect(carriedInto(none, contributions, spending, '2027-02', today, rolling)).toBe(27000)
    // Planning $270 less in December uses up the leftover.
    const less = [mv('2026-11-06', 120000), mv('2026-12-03', 93000)]
    expect(carriedInto(none, less, spending, '2027-01', today, rolling)).toBe(0)
    // Already spent more than planned this month: that counts instead.
    const overspent = [...spending, mv('2026-12-05', 130000)]
    expect(carriedInto(none, contributions, overspent, '2027-01', today, rolling)).toBe(27000 + 120000 - 145000)
  })

  it('projects a fund saving for a bill: it builds up, then pays the bill when due', () => {
    // Progressive: $124 a month toward $744, due in February.
    const saved = ['2026-11-06', '2026-12-03', '2027-01-01', '2027-02-05', '2027-03-05'].map((d) => mv(d, 12400))
    const bill = (m: string) => (m === '2027-02' ? 74400 : 0)
    expect(carriedInto(none, saved, [], '2027-02', today, bill)).toBe(3 * 12400)
    expect(carriedInto(none, saved, [], '2027-03', today, bill)).toBe(4 * 12400 - 74400)
  })

  it('ignores activity before the opening date', () => {
    const opening = { cents: 5000, date: '2026-12-01' }
    expect(carriedInto(opening, contributions, spending, '2026-12', today, rolling)).toBe(5000)
    expect(carriedInto(opening, contributions, spending, '2027-01', today, rolling)).toBe(5000)
  })

  it('does not charge a bill due before the fund started', () => {
    // Christmas: due in December, but the fund starts Jan 1.
    const opening = { cents: 0, date: '2027-01-01' }
    const bill = (m: string) => (m.endsWith('-12') ? 120000 : 0)
    expect(carriedInto(opening, [mv('2027-01-01', 10000)], [], '2027-01', today, bill)).toBe(0)
    expect(carriedInto(opening, [mv('2027-01-08', 10000)], [], '2027-02', today, bill)).toBe(10000)
  })
})
