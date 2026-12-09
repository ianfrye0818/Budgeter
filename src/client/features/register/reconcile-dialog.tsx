import { useMemo, useState } from 'react'

import { MoneyInput } from '@/components/money-input'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'
import { formatDate, todayISO } from '@shared/dates'
import { formatCents } from '@shared/money'
import { reconcileDifference } from '@shared/register'
import type { RegisterView } from '@shared/types'

import { useReconcile } from './api'

/**
 * Quicken-style reconcile: enter the statement's date and ending balance,
 * tick what's on the statement, and finish once the difference is zero.
 */
export function ReconcileDialog({ view, open, onOpenChange }: { view: RegisterView; open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">{open && <ReconcileForm view={view} onDone={() => onOpenChange(false)} />}</DialogContent>
    </Dialog>
  )
}

function ReconcileForm({ view, onDone }: { view: RegisterView; onDone: () => void }) {
  const owed = view.account.type === 'credit' || view.account.type === 'loan'
  const [statementDate, setStatementDate] = useState(todayISO())
  // Cards: the statement shows what you owe as a positive number.
  const [statementInput, setStatementInput] = useState<number | null>(null)
  const statementCents = statementInput === null ? null : owed ? -statementInput : statementInput
  const open = useMemo(() => view.entries.filter((e) => e.cleared !== 'reconciled' && e.date <= statementDate), [view.entries, statementDate])
  const [checked, setChecked] = useState<Set<number>>(() => new Set(view.entries.filter((e) => e.cleared === 'cleared').map((e) => e.id)))
  const reconcile = useReconcile()

  const picked = open.filter((e) => checked.has(e.id))
  const difference = statementCents === null ? null : reconcileDifference(view.balances.reconciledCents, picked.map((e) => e.amountCents), statementCents)

  function toggle(id: number) {
    setChecked((s) => {
      const next = new Set(s)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  return (
    <div className="grid gap-4">
      <DialogHeader>
        <DialogTitle>Reconcile {view.account.name}</DialogTitle>
        <DialogDescription>
          Last reconciled balance {formatCents(owed ? -view.balances.reconciledCents : view.balances.reconciledCents)}
          {owed && ' owed'}. Tick each entry that’s on the statement.
        </DialogDescription>
      </DialogHeader>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-2">
          <Label htmlFor="stmt-date">Statement date</Label>
          <Input id="stmt-date" type="date" value={statementDate} onChange={(e) => setStatementDate(e.target.value)} />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="stmt-balance">{owed ? 'Ending balance owed' : 'Ending balance'}</Label>
          <MoneyInput id="stmt-balance" value={statementInput} onChange={setStatementInput} />
        </div>
      </div>
      <div className="max-h-80 overflow-y-auto rounded-md border">
        {open.length === 0 ? (
          <p className="p-4 text-sm text-muted-foreground">Nothing left to reconcile up to this date.</p>
        ) : (
          open
            .slice()
            .reverse()
            .map((e) => (
              <label key={e.id} className="flex cursor-pointer items-center gap-3 border-b px-3 py-2 text-sm last:border-b-0 hover:bg-muted/50">
                <Checkbox checked={checked.has(e.id)} onCheckedChange={() => toggle(e.id)} />
                <span className="w-24 text-muted-foreground">{formatDate(e.date)}</span>
                <span className="flex-1 truncate">{e.payeeName || 'No payee'}</span>
                <span className={cn('tabular-nums', e.amountCents > 0 && 'text-success')}>{formatCents(e.amountCents)}</span>
              </label>
            ))
        )}
      </div>
      <div className="flex items-center justify-between text-sm">
        <span className="text-muted-foreground">{picked.length} checked</span>
        <span className={cn('font-medium', difference === 0 ? 'text-success' : 'text-destructive')}>
          {difference === null ? 'Enter the ending balance' : difference === 0 ? 'Balanced' : `Difference ${formatCents(difference)}`}
        </span>
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button
          disabled={difference !== 0 || statementCents === null || reconcile.isPending}
          onClick={() =>
            statementCents !== null &&
            reconcile.mutate(
              { accountId: view.account.id, statementDate, statementBalanceCents: statementCents, entryIds: picked.map((e) => e.id) },
              { onSuccess: onDone },
            )
          }
        >
          Finish reconcile
        </Button>
      </DialogFooter>
    </div>
  )
}
