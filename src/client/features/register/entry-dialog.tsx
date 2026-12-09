import { Plus, Split, Trash2, X } from 'lucide-react'
import { useState, type FormEvent } from 'react'

import { MoneyInput } from '@/components/money-input'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { formatDate, todayISO } from '@shared/dates'
import { formatCents } from '@shared/money'
import type { SplitInput } from '@shared/schemas'
import type { AccountType, RegisterEntry } from '@shared/types'

import { useAccept, useCreateEntry, useDeleteEntry, useUpdateEntry } from './api'
import { CategorySelect } from './category-select'
import { UNCATEGORIZED, type SplitTarget } from './targets'
import { directionLabels, STATUS_TEXT } from './format'
import { StatusIcon } from './status-icon'

type Direction = 'out' | 'in'
type Line = SplitTarget & { key: number; cents: number | null; memo: string }

let nextKey = 1
const line = (t: SplitTarget = UNCATEGORIZED, cents: number | null = null, memo = ''): Line => ({ ...t, key: nextKey++, cents, memo })

/** Add (entry undefined) or edit a register entry. */
export function EntryDialog({
  open,
  onOpenChange,
  accountId,
  accountType,
  entry,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  accountId: number
  accountType: AccountType
  entry?: RegisterEntry
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        {open && (
          <EntryForm key={entry?.id ?? 'new'} accountId={accountId} accountType={accountType} entry={entry} onDone={() => onOpenChange(false)} />
        )}
      </DialogContent>
    </Dialog>
  )
}

function EntryForm({ accountId, accountType, entry, onDone }: { accountId: number; accountType: AccountType; entry?: RegisterEntry; onDone: () => void }) {
  const labels = directionLabels(accountType)
  const [date, setDate] = useState(entry?.date ?? todayISO())
  const [payeeName, setPayeeName] = useState(entry?.payeeName ?? '')
  const [direction, setDirection] = useState<Direction>(entry && entry.amountCents > 0 ? 'in' : 'out')
  const [amount, setAmount] = useState<number | null>(entry ? Math.abs(entry.amountCents) : null)
  const [checkNumber, setCheckNumber] = useState(entry?.checkNumber ?? '')
  const [memo, setMemo] = useState(entry?.memo ?? '')
  const sign = direction === 'out' ? -1 : 1
  const [lines, setLines] = useState<Line[]>(() =>
    entry?.splits.length ? entry.splits.map((s) => line(s, Math.abs(s.amountCents), s.memo ?? '')) : [line()],
  )
  const split = lines.length > 1

  const create = useCreateEntry()
  const update = useUpdateEntry()
  const remove = useDeleteEntry()
  const saving = create.isPending || update.isPending

  // A single line always takes the whole amount.
  const total = amount ?? 0
  const assigned = split ? lines.reduce((s, l) => s + (l.cents ?? 0), 0) : total
  const remaining = total - assigned
  const transferInSplit = split && lines.some((l) => l.kind === 'transfer')
  const valid = !!date && amount !== null && amount !== 0 && remaining === 0 && !transferInSplit

  function setLine(key: number, patch: Partial<Line>) {
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)))
  }

  function submit(accept: boolean) {
    if (!valid) return
    const splits: SplitInput[] = lines.map((l) => ({
      amountCents: sign * (split ? (l.cents ?? 0) : total),
      kind: l.kind,
      payeeId: l.payeeId,
      incomeSourceId: l.incomeSourceId,
      transferAccountId: l.transferAccountId,
      memo: split ? l.memo || null : null,
    }))
    const input = { date, payeeName, amountCents: sign * total, checkNumber: checkNumber || null, memo: memo || null, splits }
    if (entry) {
      update.mutate(
        { id: entry.id, ...input },
        {
          onSuccess: () => {
            if (accept && entry.reviewStatus !== 'reviewed') acceptAfterSave(entry.id)
            else onDone()
          },
        },
      )
    } else {
      create.mutate({ accountId, ...input }, { onSuccess: onDone })
    }
  }

  // Saving and accepting are two calls; accept only after the save worked.
  const accept = useAccept()
  function acceptAfterSave(id: number) {
    accept.mutate([id], { onSuccess: onDone })
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    submit(false)
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          {entry && <StatusIcon entry={entry} />}
          {entry ? 'Edit entry' : 'New entry'}
        </DialogTitle>
        <DialogDescription>
          {entry && entry.reviewStatus !== 'reviewed' ? STATUS_TEXT[entry.reviewStatus] + '.' : 'A transaction in this account.'}
          {entry?.cleared === 'reconciled' && ' This entry is reconciled: changing it will throw off your last reconcile.'}
        </DialogDescription>
      </DialogHeader>

      {entry?.download && (
        <div className="rounded-md border bg-muted/40 px-3 py-2 text-sm">
          <span className="text-muted-foreground">Bank says: </span>
          <span className="font-medium">{entry.download.name}</span>
          <span className="text-muted-foreground">
            {' · '}
            {formatDate(entry.download.date)} · {formatCents(entry.download.amountCents)}
            {entry.download.bankCategory && ` · ${entry.download.bankCategory.toLowerCase().replaceAll('_', ' ')}`}
          </span>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
        <div className="grid gap-2">
          <Label htmlFor="entry-date">Date</Label>
          <Input id="entry-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="entry-payee">Payee</Label>
          <Input id="entry-payee" value={payeeName} onChange={(e) => setPayeeName(e.target.value)} placeholder="Who it was paid to or from" autoFocus={!entry} maxLength={120} />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-[auto_1fr_8rem]">
        <div className="grid gap-2">
          <Label>Type</Label>
          <ToggleGroup type="single" variant="outline" value={direction} onValueChange={(v) => v && setDirection(v as Direction)}>
            <ToggleGroupItem value="out">{labels.out}</ToggleGroupItem>
            <ToggleGroupItem value="in">{labels.in}</ToggleGroupItem>
          </ToggleGroup>
        </div>
        <div className="grid gap-2">
          <Label htmlFor="entry-amount">Amount</Label>
          <MoneyInput id="entry-amount" value={amount} onChange={(v) => setAmount(v === null ? null : Math.abs(v))} required />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="entry-check">Check #</Label>
          <Input id="entry-check" value={checkNumber} onChange={(e) => setCheckNumber(e.target.value)} maxLength={20} />
        </div>
      </div>

      {!split ? (
        <div className="grid gap-2">
          <Label>Category</Label>
          <div className="flex gap-2">
            <CategorySelect value={lines[0]} onChange={(t) => setLine(lines[0].key, t)} accountId={accountId} ariaLabel="Category" className="flex-1" />
            <Button type="button" variant="outline" onClick={() => setLines([{ ...lines[0], cents: amount }, line()])}>
              <Split /> Split
            </Button>
          </div>
        </div>
      ) : (
        <div className="grid gap-2">
          <Label>Split</Label>
          <div className="grid gap-2">
            {lines.map((l) => (
              <div key={l.key} className="grid grid-cols-[1fr_8rem_1fr_auto] gap-2">
                <CategorySelect value={l} onChange={(t) => setLine(l.key, t)} accountId={accountId} allowTransfer={false} ariaLabel="Split category" />
                <MoneyInput value={l.cents} onChange={(v) => setLine(l.key, { cents: v === null ? null : Math.abs(v) })} aria-label="Split amount" />
                <Input value={l.memo} onChange={(e) => setLine(l.key, { memo: e.target.value })} placeholder="Memo" aria-label="Split memo" />
                <Button type="button" variant="ghost" size="icon" aria-label="Remove line" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>
                  <X />
                </Button>
              </div>
            ))}
          </div>
          <div className="flex items-center justify-between text-sm">
            <Button type="button" variant="ghost" size="sm" onClick={() => setLines((ls) => [...ls, line(UNCATEGORIZED, remaining > 0 ? remaining : null)])}>
              <Plus /> Add line
            </Button>
            <span className={remaining === 0 ? 'text-muted-foreground' : 'font-medium text-destructive'}>
              {remaining === 0 ? 'Fully split' : `${formatCents(Math.abs(remaining))} ${remaining > 0 ? 'left to split' : 'over'}`}
            </span>
          </div>
          {transferInSplit && <p className="text-sm text-destructive">A transfer can’t be split with other categories.</p>}
        </div>
      )}

      <div className="grid gap-2">
        <Label htmlFor="entry-memo">Memo</Label>
        <Input id="entry-memo" value={memo} onChange={(e) => setMemo(e.target.value)} maxLength={1000} />
      </div>

      <DialogFooter className="sm:justify-between">
        <div>
          {entry && (
            <Button type="button" variant="ghost" className="text-destructive" onClick={() => remove.mutate(entry.id, { onSuccess: onDone })}>
              <Trash2 /> Delete
            </Button>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={onDone}>
            Cancel
          </Button>
          {entry && entry.reviewStatus !== 'reviewed' && (
            <Button type="button" variant="outline" disabled={saving || !valid} onClick={() => submit(true)}>
              Save &amp; accept
            </Button>
          )}
          <Button type="submit" disabled={saving || !valid}>
            {entry ? 'Save' : 'Add entry'}
          </Button>
        </div>
      </DialogFooter>
    </form>
  )
}
