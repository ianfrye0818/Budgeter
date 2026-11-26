import { useState, type ComponentProps } from 'react'

import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { centsToInput, parseMoney } from '@shared/money'

type Props = Omit<ComponentProps<'input'>, 'value' | 'onChange' | 'type'> & {
  value: number | null
  onChange: (cents: number | null) => void
  /**
   * Only call onChange when the field loses focus or Enter is pressed, and
   * only if the value changed. Use this when onChange saves to the server.
   * By default onChange fires on every keystroke, so forms always submit
   * the current value.
   */
  commitOnBlur?: boolean
}

/** Dollar amount field. Accepts "1,234.56" and simple math ("700+420", "1200/2"). */
export function MoneyInput({ value, onChange, commitOnBlur, className, onBlur, onKeyDown, ...props }: Props) {
  const [draft, setDraft] = useState<string | null>(null)
  // Last value we reported. If the parent changes `value` to something else
  // (e.g. a form reset after submit), drop the in-progress text.
  const [reported, setReported] = useState(value)
  if (!commitOnBlur && draft !== null && value !== reported) {
    setDraft(null)
    setReported(value)
  }
  const text = draft ?? centsToInput(value)
  const invalid = draft !== null && draft.trim() !== '' && parseMoney(draft) === null

  function commit() {
    if (draft === null) return
    const parsed = parseMoney(draft)
    if ((draft.trim() === '' || parsed !== null) && parsed !== value) onChange(parsed)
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
        onChange={(e) => {
          setDraft(e.target.value)
          if (!commitOnBlur) {
            const parsed = parseMoney(e.target.value)
            setReported(parsed)
            onChange(parsed)
          }
        }}
        onBlur={(e) => {
          if (commitOnBlur) commit()
          else setDraft(null)
          onBlur?.(e)
        }}
        onKeyDown={(e) => {
          if (commitOnBlur && e.key === 'Enter') commit()
          if (e.key === 'Escape' && commitOnBlur) setDraft(null)
          onKeyDown?.(e)
        }}
      />
    </div>
  )
}
