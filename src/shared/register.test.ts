import { describe, expect, it } from 'vitest'

import { budgetCents, reconcileDifference, registerBalances, splitsError } from './register'

describe('splitsError', () => {
  it('accepts lines that add up', () => {
    expect(
      splitsError(-10000, [
        { amountCents: -6000, kind: 'budget', payeeId: 1 },
        { amountCents: -4000, kind: 'uncategorized' },
      ]),
    ).toBeNull()
  })

  it.each([
    [[{ amountCents: -100, kind: 'budget' as const, payeeId: 1 }], 'add up'],
    [[{ amountCents: -10000, kind: 'budget' as const }], 'budget line'],
    [[{ amountCents: -10000, kind: 'income' as const }], 'paycheck'],
    [[{ amountCents: -10000, kind: 'transfer' as const }], 'account'],
    [[], 'at least one'],
  ])('rejects %j', (splits, message) => {
    expect(splitsError(-10000, splits)).toMatch(message)
  })

  it('rejects transfers to the same account or mixed with other lines', () => {
    expect(splitsError(-100, [{ amountCents: -100, kind: 'transfer', transferAccountId: 3 }], 3)).toMatch('itself')
    expect(
      splitsError(-100, [
        { amountCents: -50, kind: 'transfer', transferAccountId: 2 },
        { amountCents: -50, kind: 'uncategorized' },
      ]),
    ).toMatch('can’t be split')
  })
})

describe('registerBalances', () => {
  it('runs balances in date then id order and totals cleared/reconciled', () => {
    const { rows, balances } = registerBalances(100000, [
      { id: 3, date: '2026-12-02', amountCents: -2000, cleared: 'uncleared' as const },
      { id: 1, date: '2026-12-01', amountCents: -5000, cleared: 'reconciled' as const },
      { id: 2, date: '2026-12-01', amountCents: 20000, cleared: 'cleared' as const },
    ])
    expect(rows.map((r) => [r.id, r.runningBalanceCents])).toEqual([
      [1, 95000],
      [2, 115000],
      [3, 113000],
    ])
    expect(balances).toMatchObject({ registerCents: 113000, clearedCents: 115000, reconciledCents: 95000 })
  })
})

describe('budgetCents / reconcileDifference', () => {
  it('flips the sign for the budget', () => {
    expect(budgetCents(-4000)).toBe(4000)
    expect(budgetCents(500)).toBe(-500)
  })
  it('is zero when the checked entries bring the balance to the statement', () => {
    expect(reconcileDifference(1000, [-300, 500], 1200)).toBe(0)
    expect(reconcileDifference(1000, [-300], 1200)).toBe(500)
  })
})
