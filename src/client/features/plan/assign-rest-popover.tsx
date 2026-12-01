import { useState, type ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select'
import { formatCents } from '@shared/money'
import { allocKey } from '@shared/planning'
import type { MonthPlan } from '@shared/types'

import { useUpsertAllocation } from './api'

/**
 * Zero a payday in one step: add whatever is left (or take back what's over)
 * to one payee's amount on that payday.
 */
export function AssignRestPopover({
  plan,
  paydayId,
  leftCents,
  children,
}: {
  plan: MonthPlan
  paydayId: number
  leftCents: number
  children: ReactNode
}) {
  const upsert = useUpsertAllocation(plan.month.id)
  const [open, setOpen] = useState(false)
  const [payeeId, setPayeeId] = useState<string>('')
  const planned = new Map(plan.allocations.map((a) => [allocKey(a.paydayId, a.payeeId), a.plannedCents]))
  const current = payeeId ? (planned.get(allocKey(paydayId, Number(payeeId))) ?? 0) : 0
  const after = current + leftCents
  const active = plan.payees.filter((p) => !p.archived)

  function apply() {
    upsert.mutate(
      { paydayId, payeeId: Number(payeeId), plannedCents: after },
      { onSuccess: () => setOpen(false) },
    )
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent className="w-80" align="end">
        <div className="space-y-3">
          <div>
            <div className="font-medium">
              {leftCents > 0 ? `Assign the remaining ${formatCents(leftCents)}` : `Take back ${formatCents(-leftCents)}`}
            </div>
            <p className="text-xs text-muted-foreground">
              {leftCents > 0 ? 'Add it to one payee so this payday zeroes out.' : 'Reduce one payee so this payday zeroes out.'}
            </p>
          </div>
          <Select value={payeeId} onValueChange={setPayeeId}>
            <SelectTrigger className="w-full" aria-label="Payee">
              <SelectValue placeholder="Choose a payee…" />
            </SelectTrigger>
            <SelectContent>
              {plan.categories.map((c) => {
                const items = active.filter((p) => p.categoryId === c.id)
                if (!items.length) return null
                return (
                  <SelectGroup key={c.id}>
                    <SelectLabel>{c.name}</SelectLabel>
                    {items.map((p) => (
                      <SelectItem key={p.id} value={String(p.id)}>
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                )
              })}
            </SelectContent>
          </Select>
          {payeeId && (
            <p className="text-sm text-muted-foreground tabular-nums">
              {formatCents(current)} → <span className="font-medium text-foreground">{formatCents(after)}</span>
              {after < 0 && <span className="text-destructive"> (can't go below $0)</span>}
            </p>
          )}
          <Button className="w-full" disabled={!payeeId || after < 0 || upsert.isPending} onClick={apply}>
            Zero this payday
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
