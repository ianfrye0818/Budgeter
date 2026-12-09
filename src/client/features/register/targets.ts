import { accountHooks } from '@/features/accounts/api'
import { incomeHooks } from '@/features/income/api'
import { payeeHooks } from '@/features/payees/api'
import type { RegisterSplit, SplitKind } from '@shared/types'

export type SplitTarget = Pick<RegisterSplit, 'kind' | 'payeeId' | 'incomeSourceId' | 'transferAccountId'>

export const UNCATEGORIZED: SplitTarget = { kind: 'uncategorized', payeeId: null, incomeSourceId: null, transferAccountId: null }

export function encodeTarget(t: SplitTarget) {
  if (t.kind === 'budget') return `budget:${t.payeeId}`
  if (t.kind === 'income') return `income:${t.incomeSourceId}`
  if (t.kind === 'transfer') return `transfer:${t.transferAccountId}`
  return 'uncategorized'
}

export function decodeTarget(v: string): SplitTarget {
  const [kind, raw] = v.split(':') as [SplitKind, string | undefined]
  const id = Number(raw)
  if (kind === 'budget') return { ...UNCATEGORIZED, kind, payeeId: id }
  if (kind === 'income') return { ...UNCATEGORIZED, kind, incomeSourceId: id }
  if (kind === 'transfer') return { ...UNCATEGORIZED, kind, transferAccountId: id }
  return UNCATEGORIZED
}

/** A label for a split's category, for read-only display. */
export function useTargetLabel() {
  const { data: payees = [] } = payeeHooks.useList()
  const { data: sources = [] } = incomeHooks.useList()
  const { data: accounts = [] } = accountHooks.useList()
  return (t: SplitTarget) => {
    if (t.kind === 'budget') return payees.find((p) => p.id === t.payeeId)?.name ?? 'Budget line'
    if (t.kind === 'income') return `${sources.find((s) => s.id === t.incomeSourceId)?.name ?? 'Paycheck'} pay`
    if (t.kind === 'transfer') return `[${accounts.find((a) => a.id === t.transferAccountId)?.name ?? 'Account'}]`
    return 'Uncategorized'
  }
}

