import { useState } from 'react'

import { SearchSelect, type SearchGroup } from '@/components/search-select'
import { incomeHooks } from '@/features/income/api'
import { categoryHooks, payeeHooks } from '@/features/payees/api'
import { PayeeDialog } from '@/features/payees/payee-dialog'
import { cn } from '@/lib/utils'
import type { ImportTarget } from '@shared/types'

const USE_CATEGORY = 'category'

const encode = (t: ImportTarget | null) => (t ? (t.target === 'ignore' ? 'ignore' : `${t.target}:${t.targetId}`) : '')

function decode(v: string): ImportTarget | null {
  if (v === 'ignore') return { target: 'ignore', targetId: null }
  const [target, id] = v.split(':')
  return target === 'payee' || target === 'income' ? { target, targetId: Number(id) } : null
}

/**
 * Where a Quicken category/payee goes: a budget payee, a paycheck, or ignore.
 * With `allowUseCategory`, null means "use the category's mapping".
 */
export function TargetSelect({
  value,
  onChange,
  allowUseCategory,
  optional,
  ariaLabel,
  className,
}: {
  value: ImportTarget | null
  onChange: (t: ImportTarget | null) => void
  allowUseCategory?: boolean
  /** Leaving it empty is fine (don't flag it). */
  optional?: boolean
  ariaLabel: string
  className?: string
}) {
  const { data: categories = [] } = categoryHooks.useList()
  const { data: payees = [] } = payeeHooks.useList()
  const { data: sources = [] } = incomeHooks.useList()
  const current = encode(value) || (allowUseCategory ? USE_CATEGORY : '')
  // Missing a payee? Make it right here so the import in progress isn't lost.
  const [creating, setCreating] = useState<{ name: string }>()

  const groups: SearchGroup[] = [
    {
      options: [
        ...(allowUseCategory ? [{ value: USE_CATEGORY, label: 'Use its category’s mapping' }] : []),
        { value: 'ignore', label: 'Ignore (transfers, card payments)' },
      ],
    },
    {
      label: 'Pay received',
      options: sources.map((s) => ({
        value: `income:${s.id}`,
        label: `${s.name}’s paycheck`,
      })),
    },
    ...[...categories]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((c) => ({
        label: c.name,
        options: payees
          .filter(
            (p) => p.categoryId === c.id && (!p.archived || (value?.target === 'payee' && value.targetId === p.id)),
          )
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((p) => ({ value: `payee:${p.id}`, label: p.name })),
      })),
  ]

  return (
    <>
      <SearchSelect
        value={current}
        onChange={(v) => onChange(v === USE_CATEGORY ? null : decode(v))}
        groups={groups}
        ariaLabel={ariaLabel}
        placeholder={optional ? 'Optional' : 'Choose where this goes…'}
        searchPlaceholder="Search payees…"
        emptyText="No payee matches."
        className={cn(!current && !optional && 'border-warning', className)}
        onCreate={(name) => setCreating({ name })}
        createLabel="New payee"
      />
      <PayeeDialog
        open={!!creating}
        onOpenChange={(o) => !o && setCreating(undefined)}
        defaultName={creating?.name}
        onCreated={(p) => onChange({ target: 'payee', targetId: p.id })}
      />
    </>
  )
}
