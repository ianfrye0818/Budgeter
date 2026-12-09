import { Split, X } from 'lucide-react'
import { useId, useRef, useState, type KeyboardEvent } from 'react'

import { MoneyInput } from '@/components/money-input'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { TableCell, TableRow } from '@/components/ui/table'
import { todayISO } from '@shared/dates'
import type { RegisterRow } from '@shared/types'

import { useCreateEntry, useMemorizedPayees, useUpdateEntry } from './api'
import { CategorySelect } from './category-select'
import { StatusIcon } from './status-icon'
import { UNCATEGORIZED, type SplitTarget } from './targets'

/**
 * A register row you type straight into, like Quicken: Date, Num, Payee,
 * Category, Payment/Deposit. Enter saves, Escape cancels. A new payee name is
 * simply kept; a known one fills in its last category and amount (QuickFill).
 * Split entries keep their lines; "Split" opens the full editor.
 */
export function EntryRow({
  accountId,
  entry,
  defaultDate,
  onSaved,
  onCancel,
  onOpenSplit,
}: {
  accountId: number
  /** Omit for the blank row that adds a new entry. */
  entry?: RegisterRow
  defaultDate?: string
  onSaved: (date: string) => void
  onCancel?: () => void
  onOpenSplit?: () => void
}) {
  const listId = useId()
  const { data: memorized = [] } = useMemorizedPayees()
  const create = useCreateEntry()
  const update = useUpdateEntry()
  const rowRef = useRef<HTMLTableRowElement>(null)

  const isSplit = (entry?.splits.length ?? 0) > 1
  const [date, setDate] = useState(entry?.date ?? defaultDate ?? todayISO())
  const [num, setNum] = useState(entry?.checkNumber ?? '')
  const [payee, setPayee] = useState(entry?.payeeName ?? '')
  const [memo, setMemo] = useState(entry?.memo ?? '')
  const [target, setTarget] = useState<SplitTarget>(entry && !isSplit ? entry.splits[0] ?? UNCATEGORIZED : UNCATEGORIZED)
  const [out, setOut] = useState<number | null>(entry && entry.amountCents < 0 ? -entry.amountCents : null)
  const [inn, setInn] = useState<number | null>(entry && entry.amountCents > 0 ? entry.amountCents : null)
  const amountCents = (inn ?? 0) - (out ?? 0)
  const saving = create.isPending || update.isPending

  /** QuickFill: a payee you've used before brings its category and amount (only into empty fields). */
  function choosePayee(name: string) {
    setPayee(name)
    if (entry) return
    const known = memorized.find((m) => m.name.toLowerCase() === name.trim().toLowerCase())
    if (!known) return
    if (known.split && target.kind === 'uncategorized') setTarget({ ...UNCATEGORIZED, ...known.split })
    if (out === null && inn === null) {
      if (known.amountCents < 0) setOut(-known.amountCents)
      else setInn(known.amountCents)
    }
  }

  function save() {
    if (!date || amountCents === 0 || saving) return
    const fields = { date, payeeName: payee.trim(), amountCents, checkNumber: num.trim() || null, memo: memo.trim() || null }
    // Split entries keep their lines unless the amount changed (then the server asks for new lines).
    const splits = isSplit ? undefined : [{ amountCents, kind: target.kind, payeeId: target.payeeId, incomeSourceId: target.incomeSourceId, transferAccountId: target.transferAccountId }]
    const done = () => onSaved(date)
    if (entry) update.mutate({ id: entry.id, ...fields, splits }, { onSuccess: done })
    else
      create.mutate(
        { accountId, ...fields, splits },
        {
          onSuccess: () => {
            setNum('')
            setPayee('')
            setMemo('')
            setTarget(UNCATEGORIZED)
            setOut(null)
            setInn(null)
            done()
            rowRef.current?.querySelector<HTMLInputElement>('input[name="payee"]')?.focus()
          },
        },
      )
  }

  function onKeyDown(e: KeyboardEvent) {
    // Ignore keys from popovers (the category list), which React bubbles through portals.
    if (!rowRef.current?.contains(e.target as Node)) return
    if (e.key === 'Enter') {
      e.preventDefault()
      save()
    } else if (e.key === 'Escape' && onCancel) {
      e.preventDefault()
      onCancel()
    }
  }

  return (
    <TableRow ref={rowRef} onKeyDown={onKeyDown} className="bg-muted/40 hover:bg-muted/40" data-editing data-new-entry={entry ? undefined : ''}>
      <TableCell className="align-top">{entry && <StatusIcon entry={entry} />}</TableCell>
      <TableCell className="align-top">
        <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Date" className="h-8 w-36 px-2" />
      </TableCell>
      <TableCell className="align-top">
        <Input value={num} onChange={(e) => setNum(e.target.value)} aria-label="Check number" className="h-8 w-14 px-2" maxLength={20} />
      </TableCell>
      <TableCell className="align-top">
        <div className="grid gap-1">
          <Input
            name="payee"
            list={listId}
            value={payee}
            onChange={(e) => choosePayee(e.target.value)}
            placeholder="Payee"
            aria-label="Payee"
            className="h-8 px-2"
            maxLength={120}
            autoFocus={!!entry}
          />
          <datalist id={listId}>
            {memorized.slice(0, 500).map((m) => (
              <option key={m.name} value={m.name} />
            ))}
          </datalist>
          <Input value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="Memo" aria-label="Memo" className="h-7 px-2 text-xs" />
        </div>
      </TableCell>
      <TableCell className="align-top">
        {isSplit ? (
          <Button variant="outline" size="sm" className="h-8 w-full justify-start" onClick={onOpenSplit}>
            <Split /> Split ({entry!.splits.length} lines)
          </Button>
        ) : (
          <div className="flex gap-1">
            <CategorySelect value={target} onChange={setTarget} accountId={accountId} ariaLabel="Category" className="h-8 min-w-0 flex-1" />
            {entry && onOpenSplit && (
              <Button variant="ghost" size="icon-sm" aria-label="Split" title="Split" onClick={onOpenSplit}>
                <Split />
              </Button>
            )}
          </div>
        )}
      </TableCell>
      <TableCell className="align-top" />
      <TableCell className="align-top">
        <MoneyInput value={out} onChange={(v) => { setOut(v === null ? null : Math.abs(v)); if (v) setInn(null) }} aria-label="Payment" className="h-8 text-right" />
      </TableCell>
      <TableCell className="align-top">
        <MoneyInput value={inn} onChange={(v) => { setInn(v === null ? null : Math.abs(v)); if (v) setOut(null) }} aria-label="Deposit" className="h-8 text-right" />
      </TableCell>
      <TableCell className="text-right align-top">
        <Button size="sm" className="h-8" disabled={saving || amountCents === 0 || !date} onClick={save}>
          {entry ? 'Save' : 'Enter'}
        </Button>
      </TableCell>
      <TableCell className="align-top">
        {onCancel && (
          <Button variant="ghost" size="icon-sm" aria-label="Cancel" onClick={onCancel}>
            <X />
          </Button>
        )}
      </TableCell>
    </TableRow>
  )
}
