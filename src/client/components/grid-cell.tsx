import { useRef, useState, type KeyboardEvent } from 'react'
import { toast } from 'sonner'

import { focusGridCell } from '@/lib/grid'
import { cn } from '@/lib/utils'
import { centsToInput, formatPlain, parseMoney } from '@shared/money'

type Props = {
  grid: string
  row: number
  col: number
  value: number | null
  /** Called with the new amount when it actually changes. */
  onCommit: (cents: number | null) => void
  /** What an emptied cell means: 0 for planned amounts, null for "not entered". */
  emptyValue?: 0 | null
  readOnly?: boolean
  placeholder?: string
  title?: string
  ariaLabel: string
  className?: string
}

/**
 * Spreadsheet-style money cell. Shows "1,234.56"; on focus shows the raw
 * number. Enter / ↓ commits and moves down, Shift+Enter / ↑ moves up,
 * Tab moves right (native), Esc cancels. Accepts math like 700+420.
 */
export function GridCell({
  grid,
  row,
  col,
  value,
  onCommit,
  emptyValue = 0,
  readOnly,
  placeholder,
  title,
  ariaLabel,
  className,
}: Props) {
  const [draft, setDraftState] = useState<string | null>(null)
  // Mirror of `draft` that updates synchronously: Enter commits and moves focus,
  // and the resulting blur must not commit the same edit a second time.
  const draftRef = useRef<string | null>(null)
  // Text the cell had when focused, to tell a real edit from just passing through.
  const initialRef = useRef<string | null>(null)
  const cancelled = useRef(false)
  const justFocused = useRef(false)

  function setDraft(next: string | null) {
    draftRef.current = next
    setDraftState(next)
  }

  function commit() {
    if (draftRef.current === null) return
    const text = draftRef.current.trim()
    setDraft(null)
    if (cancelled.current) {
      cancelled.current = false
      return
    }
    // Compare with the focused text, not `value`: a refetch may have brought in
    // someone else's newer amount, and an untouched cell must not undo it.
    if (text === initialRef.current) return
    const next = text === '' ? emptyValue : parseMoney(text)
    if (next === null && text !== '') {
      toast.error(`Couldn't read "${text}" as an amount`)
      return
    }
    if (next !== (value ?? emptyValue)) onCommit(next)
  }

  function move(delta: number) {
    focusGridCell(grid, row + delta, col)
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      commit()
      move(e.key === 'ArrowUp' || (e.key === 'Enter' && e.shiftKey) ? -1 : 1)
    } else if (e.key === 'Escape') {
      cancelled.current = true
      e.currentTarget.blur()
    }
  }

  const shown = draft ?? (value ? formatPlain(value) : '')

  return (
    <input
      data-grid={grid}
      data-row={row}
      data-col={col}
      aria-label={ariaLabel}
      title={title}
      readOnly={readOnly}
      placeholder={placeholder}
      inputMode="decimal"
      autoComplete="off"
      spellCheck={false}
      value={shown}
      onFocus={(e) => {
        if (!readOnly) {
          // Swap in the raw number and select it right away, so typing replaces it.
          const raw = centsToInput(value)
          e.currentTarget.value = raw
          initialRef.current = raw
          setDraft(raw)
        }
        e.currentTarget.select()
        justFocused.current = true
      }}
      onMouseUp={(e) => {
        // A click's mouseup would otherwise drop the selection we just made.
        if (justFocused.current) e.preventDefault()
        justFocused.current = false
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={onKeyDown}
      className={cn(
        'h-8 w-full min-w-0 rounded-md bg-transparent px-2 text-right text-sm tabular-nums outline-none',
        'placeholder:text-muted-foreground/40 hover:bg-muted/60 focus:bg-background focus:ring-2 focus:ring-ring/60',
        readOnly && 'cursor-default text-muted-foreground hover:bg-transparent focus:ring-1',
        className,
      )}
    />
  )
}
