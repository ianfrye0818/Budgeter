import { Plus, Trash2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'

import { MoneyInput } from '@/components/money-input'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { Textarea } from '@/components/ui/textarea'
import { accountHooks } from '@/features/accounts/api'
import { useCreateTransaction, useDeleteTransaction, useTransactions } from '@/features/transactions/api'
import { cn } from '@/lib/utils'
import { formatDate, monthOf, todayISO } from '@shared/dates'
import { formatCents, sumCents } from '@shared/money'
import type { MonthPlan } from '@shared/types'

import { useUpsertAllocation } from './api'

export type CellRef = { paydayId: number; payeeId: number }

const DEFAULT = 'default'

/** Per-cell options: pay from a different account, a note, and its transactions. */
export function CellDetailsDialog({
  plan,
  cell,
  onOpenChange,
}: {
  plan: MonthPlan
  cell: CellRef | undefined
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Dialog open={!!cell} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        {cell && (
          <CellForm key={`${cell.paydayId}:${cell.payeeId}`} plan={plan} cell={cell} onDone={() => onOpenChange(false)} />
        )}
      </DialogContent>
    </Dialog>
  )
}

function CellForm({ plan, cell, onDone }: { plan: MonthPlan; cell: CellRef; onDone: () => void }) {
  const { data: accounts = [] } = accountHooks.useList()
  const upsert = useUpsertAllocation(plan.month.id)
  const payee = plan.payees.find((p) => p.id === cell.payeeId)
  const payday = plan.paydays.find((p) => p.id === cell.paydayId)
  const alloc = plan.allocations.find((a) => a.paydayId === cell.paydayId && a.payeeId === cell.payeeId)
  const defaultAccount = accounts.find((a) => a.id === payee?.defaultAccountId)

  const [accountId, setAccountId] = useState(alloc?.accountId ? String(alloc.accountId) : DEFAULT)
  const [note, setNote] = useState(alloc?.note ?? '')

  function submit(e: FormEvent) {
    e.preventDefault()
    upsert.mutate(
      { ...cell, accountId: accountId === DEFAULT ? null : Number(accountId), note },
      { onSuccess: onDone },
    )
  }

  return (
    <div className="grid gap-5">
      <DialogHeader>
        <DialogTitle>{payee?.name}</DialogTitle>
        <DialogDescription>
          {payday && formatDate(payday.date, { weekday: 'long', month: 'long', day: 'numeric' })} · planned{' '}
          {formatCents(alloc?.plannedCents ?? 0)}
        </DialogDescription>
      </DialogHeader>

      <form id="cell-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-2">
          <Label htmlFor="cell-account">Paid from</Label>
          <Select value={accountId} onValueChange={setAccountId}>
            <SelectTrigger id="cell-account" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={DEFAULT}>
                {defaultAccount ? `Usual (${defaultAccount.name})` : 'Usual account (none set)'}
              </SelectItem>
              {accounts
                .filter((a) => !a.archived || String(a.id) === accountId)
                .map((a) => (
                  <SelectItem key={a.id} value={String(a.id)}>
                    {a.name}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-2">
          <Label htmlFor="cell-note">Note</Label>
          <Textarea id="cell-note" rows={1} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" className="min-h-9" />
        </div>
      </form>

      <Separator />
      {payday && <CellTransactions cell={cell} paydayDate={payday.date} />}

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          Close
        </Button>
        <Button type="submit" form="cell-form" disabled={upsert.isPending}>
          Save
        </Button>
      </DialogFooter>
    </div>
  )
}

/** The transactions behind a cell's actual, with a quick-add row. */
function CellTransactions({ cell, paydayDate }: { cell: CellRef; paydayDate: string }) {
  const { data: rows = [] } = useTransactions({ paydayId: cell.paydayId, payeeId: cell.payeeId })
  const create = useCreateTransaction()
  const remove = useDeleteTransaction()
  const today = todayISO()
  // Default to today when it's in this payday's month and not before the payday.
  const defaultDate = monthOf(today) === monthOf(paydayDate) && today >= paydayDate ? today : paydayDate
  const [date, setDate] = useState(defaultDate)
  const [amount, setAmount] = useState<number | null>(null)
  const [memo, setMemo] = useState('')

  function add(e: FormEvent) {
    e.preventDefault()
    if (!amount) return
    create.mutate(
      { date, payeeId: cell.payeeId, paydayId: cell.paydayId, amountCents: amount, memo },
      {
        onSuccess: () => {
          setAmount(null)
          setMemo('')
        },
      },
    )
  }

  return (
    <div className="grid gap-3">
      <div className="flex items-baseline justify-between">
        <Label>Transactions</Label>
        {rows.length > 0 && (
          <span className="text-sm text-muted-foreground tabular-nums">
            Actual = {formatCents(sumCents(rows.map((r) => r.amountCents)))}
          </span>
        )}
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          None yet. Add one below, or type a single total in Actual view instead.
        </p>
      ) : (
        <ul className="divide-y rounded-lg border text-sm">
          {rows.map((t) => (
            <li key={t.id} className="flex items-center gap-3 px-3 py-1.5">
              <span className="w-20 shrink-0 text-muted-foreground">{formatDate(t.date, { month: 'short', day: 'numeric' })}</span>
              <span className="min-w-0 flex-1 truncate">{t.memo}</span>
              <span className={cn('tabular-nums', t.amountCents < 0 && 'text-success')}>{formatCents(t.amountCents)}</span>
              <Button variant="ghost" size="icon-xs" aria-label="Delete transaction" onClick={() => remove.mutate(t.id)}>
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={add} className="grid grid-cols-[8.5rem_7rem_1fr_auto] gap-2">
        <Input type="date" aria-label="Date" value={date} onChange={(e) => setDate(e.target.value)} className="h-8" />
        <MoneyInput aria-label="Amount" value={amount} onChange={setAmount} placeholder="0" className="h-8" />
        <Input aria-label="Memo" value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="Memo" className="h-8" />
        <Button type="submit" size="sm" variant="secondary" disabled={!amount || create.isPending}>
          <Plus /> Add
        </Button>
      </form>
    </div>
  )
}
