import { SearchSelect, type SearchGroup } from '@/components/search-select'
import { accountHooks } from '@/features/accounts/api'
import { incomeHooks } from '@/features/income/api'
import { categoryHooks, payeeHooks } from '@/features/payees/api'
import { cn } from '@/lib/utils'

import { decodeTarget, encodeTarget, type SplitTarget } from './targets'

/** Budget line, paycheck, transfer to another account, or uncategorized. */
export function CategorySelect({
  value,
  onChange,
  accountId,
  allowTransfer = true,
  ariaLabel,
  className,
}: {
  value: SplitTarget
  onChange: (t: SplitTarget) => void
  /** The register's own account (left out of transfer choices). */
  accountId?: number
  allowTransfer?: boolean
  ariaLabel: string
  className?: string
}) {
  const { data: categories = [] } = categoryHooks.useList()
  const { data: payees = [] } = payeeHooks.useList()
  const { data: sources = [] } = incomeHooks.useList()
  const { data: accounts = [] } = accountHooks.useList()
  const current = encodeTarget(value)

  const groups: SearchGroup[] = [
    { options: [{ value: 'uncategorized', label: 'Uncategorized' }] },
    ...[...categories]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((c) => ({
        label: c.name,
        options: payees
          .filter((p) => p.categoryId === c.id && (!p.archived || (value.kind === 'budget' && value.payeeId === p.id)))
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((p) => ({ value: `budget:${p.id}`, label: p.name })),
      })),
    { label: 'Pay received', options: sources.map((s) => ({ value: `income:${s.id}`, label: `${s.name}’s paycheck` })) },
    ...(allowTransfer
      ? [
          {
            label: 'Transfer to/from',
            options: accounts
              .filter((a) => a.id !== accountId && (!a.archived || (value.kind === 'transfer' && value.transferAccountId === a.id)))
              .map((a) => ({ value: `transfer:${a.id}`, label: `[${a.name}]` })),
          },
        ]
      : []),
  ].filter((g) => g.options.length)

  return (
    <SearchSelect
      value={current}
      onChange={(v) => onChange(decodeTarget(v))}
      groups={groups}
      ariaLabel={ariaLabel}
      placeholder="Uncategorized"
      searchPlaceholder="Search categories…"
      emptyText="Nothing matches."
      className={cn(value.kind === 'uncategorized' && 'text-muted-foreground', className)}
    />
  )
}
