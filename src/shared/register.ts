/**
 * Account register rules shared by the server and the client.
 *
 * Amounts use the bank's sign: negative = money out of the account (or a
 * charge on a card), positive = money in (or a card payment/refund).
 * Budget transactions use the opposite sign (positive = spent), so a split
 * of -$40 to Groceries is a $40 Groceries transaction.
 */
import type { ClearedState, RegisterBalances, SplitKind } from './types'

export type SplitLike = {
  amountCents: number
  kind: SplitKind
  payeeId?: number | null
  incomeSourceId?: number | null
  transferAccountId?: number | null
}

/** Why a set of splits isn't valid for an entry of `amountCents`, or null if it is. */
export function splitsError(amountCents: number, splits: SplitLike[], accountId?: number): string | null {
  if (!splits.length) return 'An entry needs at least one category line'
  const sum = splits.reduce((s, x) => s + x.amountCents, 0)
  if (sum !== amountCents) return 'The split lines must add up to the entry amount'
  for (const s of splits) {
    if (s.kind === 'budget' && !s.payeeId) return 'Choose a budget line for each budget split'
    if (s.kind === 'income' && !s.incomeSourceId) return 'Choose a paycheck for each income split'
    if (s.kind === 'transfer') {
      if (!s.transferAccountId) return 'Choose the account for the transfer'
      if (accountId !== undefined && s.transferAccountId === accountId) return 'An account can’t transfer to itself'
      if (splits.length > 1) return 'A transfer can’t be split with other categories'
    }
  }
  return null
}

/** One uncategorized line for the whole amount. */
export const wholeSplit = (amountCents: number): SplitLike[] => [{ amountCents, kind: 'uncategorized' }]

/** A register split's amount as a budget transaction amount (positive = spent). */
export const budgetCents = (splitAmountCents: number) => -splitAmountCents

/** Register order: by date, then by when it was entered. */
export function compareEntries(a: { date: string; id: number }, b: { date: string; id: number }) {
  return a.date < b.date ? -1 : a.date > b.date ? 1 : a.id - b.id
}

/**
 * Running balance after each entry (in register order) and the totals for
 * the header. `entries` may be in any order.
 */
export function registerBalances<E extends { id: number; date: string; amountCents: number; cleared: ClearedState }>(
  openingCents: number,
  entries: E[],
  bank: { cents: number | null; at: string | null } = { cents: null, at: null },
): { rows: (E & { runningBalanceCents: number })[]; balances: RegisterBalances } {
  let running = openingCents
  let cleared = openingCents
  let reconciled = openingCents
  const rows = [...entries].sort(compareEntries).map((e) => {
    running += e.amountCents
    if (e.cleared !== 'uncleared') cleared += e.amountCents
    if (e.cleared === 'reconciled') reconciled += e.amountCents
    return { ...e, runningBalanceCents: running }
  })
  return {
    rows,
    balances: {
      openingCents,
      registerCents: running,
      clearedCents: cleared,
      reconciledCents: reconciled,
      bankCents: bank.cents,
      bankAt: bank.at,
    },
  }
}

/**
 * Reconcile: the statement balance should equal the previously reconciled
 * balance plus the entries checked off. Returns the difference (0 = balanced).
 */
export function reconcileDifference(reconciledCents: number, checkedAmounts: number[], statementCents: number) {
  return statementCents - checkedAmounts.reduce((s, a) => s + a, reconciledCents)
}
