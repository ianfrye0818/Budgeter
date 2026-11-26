import { useState, type FormEvent } from 'react'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { accountHooks } from '@/features/accounts/api'
import { formatDate } from '@shared/dates'
import type { MonthPlan } from '@shared/types'

import { useUpsertAllocation } from './api'

export type CellRef = { paydayId: number; payeeId: number }

const DEFAULT = 'default'

/** Per-cell options: pay from a different account this time, and a note. */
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
      <DialogContent className="sm:max-w-md">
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
    <form onSubmit={submit} className="grid gap-5">
      <DialogHeader>
        <DialogTitle>{payee?.name}</DialogTitle>
        <DialogDescription>{payday && formatDate(payday.date, { weekday: 'long', month: 'long', day: 'numeric' })}</DialogDescription>
      </DialogHeader>
      <div className="grid gap-2">
        <Label htmlFor="cell-account">Paid from</Label>
        <Select value={accountId} onValueChange={setAccountId}>
          <SelectTrigger id="cell-account" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={DEFAULT}>
              {defaultAccount ? `Usual account (${defaultAccount.name})` : 'Usual account (none set)'}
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
        <Textarea id="cell-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" />
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={upsert.isPending}>
          Save
        </Button>
      </DialogFooter>
    </form>
  )
}
