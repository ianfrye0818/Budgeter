import { SearchSelect, type SearchGroup } from '@/components/search-select'

import { categoryHooks, payeeHooks } from './api'

const ALL = '__all'

/**
 * Searchable payee picker grouped by category. `allLabel` adds an "all
 * payees" option at the top (reported as undefined).
 */
export function PayeeSelect({
  value,
  onChange,
  id,
  allLabel,
  placeholder = 'Choose a payee…',
  className,
}: {
  value: number | undefined
  onChange: (payeeId: number | undefined) => void
  id?: string
  allLabel?: string
  placeholder?: string
  className?: string
}) {
  const { data: categories = [] } = categoryHooks.useList()
  const { data: payees = [] } = payeeHooks.useList()

  const groups: SearchGroup[] = [
    ...(allLabel ? [{ options: [{ value: ALL, label: allLabel }] }] : []),
    ...categories.map((c) => ({
      label: c.name,
      options: payees
        .filter((p) => p.categoryId === c.id && (!p.archived || p.id === value))
        .map((p) => ({ value: String(p.id), label: p.name })),
    })),
  ]

  return (
    <SearchSelect
      id={id}
      value={value ? String(value) : allLabel ? ALL : ''}
      onChange={(v) => onChange(v === ALL ? undefined : Number(v))}
      groups={groups}
      placeholder={placeholder}
      searchPlaceholder="Search payees…"
      emptyText="No payee matches."
      className={className}
    />
  )
}
