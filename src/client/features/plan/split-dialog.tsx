import { useState, type FormEvent } from 'react'

import { MoneyInput } from '@/components/money-input'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { formatDate } from '@shared/dates'
import { formatCents, sumCents } from '@shared/money'
import { fundingPaydays, splitAcross } from '@shared/planning'
import type { MonthPlan, Payee } from '@shared/types'

import { useBatchAllocations } from './api'

/** Spread one amount for a payee across chosen paydays (e.g. rent over two paychecks). */
export function SplitDialog({
  plan,
  payee,
  onOpenChange,
}: {
  plan: MonthPlan
  payee: Payee | undefined
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Dialog open={!!payee} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {payee && <SplitForm key={payee.id} plan={plan} payee={payee} onDone={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function SplitForm({ plan, payee, onDone }: { plan: MonthPlan; payee: Payee; onDone: () => void }) {
  const batch = useBatchAllocations(plan.month.id)
  const current = plan.allocations.filter((a) => a.payeeId === payee.id && a.plannedCents)
  const currentTotal = sumCents(current.map((a) => a.plannedCents))

  const [amount, setAmount] = useState<number | null>(
    // A savings goal's amount is the whole goal, not something to plan this month.
    currentTotal || (payee.defaultMode === 'goal' ? 0 : payee.defaultAmountCents) || null,
  )
  const [chosen, setChosen] = useState<number[]>(() =>
    current.length
      ? current.map((a) => a.paydayId)
      : fundingPaydays(plan.paydays, payee.dueDay, plan.month.id).map((p) => p.id),
  )

  const allIds = plan.paydays.map((p) => p.id)
  const preview = new Map(splitAcross(amount ?? 0, chosen, allIds, payee.id).map((w) => [w.paydayId, w.plannedCents]))

  function toggle(id: number, on: boolean) {
    setChosen((ids) => (on ? [...ids, id] : ids.filter((x) => x !== id)))
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    batch.mutate(splitAcross(amount ?? 0, chosen, allIds, payee.id), { onSuccess: onDone })
  }

  return (
    <form onSubmit={submit} className="grid gap-5">
      <DialogHeader>
        <DialogTitle>Split {payee.name}</DialogTitle>
        <DialogDescription>Spread the amount evenly over the paydays you pick. Others are set to $0.</DialogDescription>
      </DialogHeader>
      <div className="grid gap-2">
        <Label htmlFor="split-amount">Amount this month</Label>
        <MoneyInput id="split-amount" value={amount} onChange={setAmount} autoFocus />
      </div>
      <div className="grid gap-1">
        <Label>Paydays</Label>
        {plan.paydays.map((p) => (
          <label
            key={p.id}
            className="flex cursor-pointer items-center gap-3 rounded-md px-2 py-1.5 text-sm hover:bg-muted/60"
          >
            <Checkbox checked={chosen.includes(p.id)} onCheckedChange={(v) => toggle(p.id, v === true)} />
            <span className="flex-1">{formatDate(p.date)}</span>
            <span className="text-muted-foreground tabular-nums">
              {chosen.includes(p.id) ? formatCents(preview.get(p.id) ?? 0) : '—'}
            </span>
          </label>
        ))}
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={batch.isPending || chosen.length === 0}>
          Split
        </Button>
      </DialogFooter>
    </form>
  )
}
