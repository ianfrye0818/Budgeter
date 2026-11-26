import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, SelectValue } from '@/components/ui/select'
import { incomeHooks } from '@/features/income/api'
import { categoryHooks, payeeHooks } from '@/features/payees/api'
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

  return (
    <Select value={current} onValueChange={(v) => onChange(v === USE_CATEGORY ? null : decode(v))}>
      <SelectTrigger
        aria-label={ariaLabel}
        className={cn('w-full', !current && 'text-muted-foreground', !current && !optional && 'border-warning', className)}
      >
        <SelectValue placeholder={optional ? 'Optional' : 'Choose where this goes…'} />
      </SelectTrigger>
      <SelectContent>
        {allowUseCategory && <SelectItem value={USE_CATEGORY}>Use its category’s mapping</SelectItem>}
        <SelectItem value="ignore">Ignore (transfers, card payments)</SelectItem>
        {sources.length > 0 && (
          <SelectGroup>
            <SelectSeparator />
            <SelectLabel>Pay received</SelectLabel>
            {sources.map((s) => (
              <SelectItem key={s.id} value={`income:${s.id}`}>
                {s.name}’s paycheck
              </SelectItem>
            ))}
          </SelectGroup>
        )}
        {[...categories]
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((c) => {
            const items = payees
              .filter((p) => p.categoryId === c.id && (!p.archived || (value?.target === 'payee' && value.targetId === p.id)))
              .sort((a, b) => a.name.localeCompare(b.name))
            if (!items.length) return null
            return (
              <SelectGroup key={c.id}>
                <SelectSeparator />
                <SelectLabel>{c.name}</SelectLabel>
                {items.map((p) => (
                  <SelectItem key={p.id} value={`payee:${p.id}`}>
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
