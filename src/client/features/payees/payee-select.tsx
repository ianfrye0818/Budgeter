import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn } from '@/lib/utils'

import { categoryHooks, payeeHooks } from './api'

/** Payee picker grouped by category. `allLabel` adds an "all payees" option (value ''). */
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
  const ALL = '__all'

  return (
    <Select
      value={value ? String(value) : allLabel ? ALL : ''}
      onValueChange={(v) => onChange(v === ALL ? undefined : Number(v))}
    >
      <SelectTrigger id={id} className={cn('w-full', className)}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {allLabel && <SelectItem value={ALL}>{allLabel}</SelectItem>}
        {categories.map((c) => {
          const items = payees.filter((p) => p.categoryId === c.id && (!p.archived || p.id === value))
          if (!items.length) return null
          return (
            <SelectGroup key={c.id}>
              <SelectLabel>{c.name}</SelectLabel>
              {items.map((p) => (
                <SelectItem key={p.id} value={String(p.id)}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectGroup>
          )
        })}
      </SelectContent>
    </Select>
  )
}
