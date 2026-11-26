import { useState, type ComponentProps } from 'react'

import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { centsToInput, parseMoney } from '@shared/money'

type Props = Omit<ComponentProps<'input'>, 'value' | 'onChange' | 'type'> & {
  value: number | null
  onChange: (cents: number | null) => void
}

/**
 * Dollar amount field. Accepts "1,234.56" and simple math ("700+420", "1200/2").
 * Calls onChange with cents when the field loses focus or Enter is pressed.
 */
export function MoneyInput({ value, onChange, className, onBlur, onKeyDown, ...props }: Props) {
  const [draft, setDraft] = useState<string | null>(null)
  const text = draft ?? centsToInput(value)
  const invalid = draft !== null && draft.trim() !== '' && parseMoney(draft) === null

  function commit() {
    if (draft === null) return
    const parsed = parseMoney(draft)
    if (draft.trim() === '' || parsed !== null) onChange(parsed)
    setDraft(null)
  }

  return (
    <div className="relative">
      <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-sm text-muted-foreground">
        $
      </span>
      <Input
        {...props}
        inputMode="decimal"
        autoComplete="off"
        className={cn('pl-6 tabular-nums', className)}
        aria-invalid={invalid || undefined}
        value={text}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={(e) => {
          commit()
          onBlur?.(e)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit()
          if (e.key === 'Escape') setDraft(null)
          onKeyDown?.(e)
        }}
      />
    </div>
  )
}
