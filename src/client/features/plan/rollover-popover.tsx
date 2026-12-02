import type { ReactNode } from 'react'

import { MoneyInput } from '@/components/money-input'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { formatDate, type YearMonth } from '@shared/dates'
import type { PlanPayday } from '@shared/types'

import { useUpdatePayday } from './api'

/** Edit the money carried over into one payday from earlier paychecks. */
export function RolloverPopover({ month, payday, children }: { month: YearMonth; payday: PlanPayday; children: ReactNode }) {
  const update = useUpdatePayday(month)
  const id = `rollover-${payday.id}`

  return (
    <Popover>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent className="w-72" align="end">
        <div className="space-y-3">
          <div>
            <div className="font-medium">Rolled over into {formatDate(payday.date)}</div>
            <p className="text-xs text-muted-foreground">
              Money left from earlier paychecks. It adds to what this payday has to assign but doesn't count as income.
              Use a negative amount if you overspent.
            </p>
          </div>
          <div className="grid grid-cols-[1fr_8rem] items-center gap-2">
            <Label htmlFor={id}>Amount</Label>
            <MoneyInput
              commitOnBlur
              autoFocus
              id={id}
              className="h-8"
              value={payday.rolloverCents || null}
              placeholder="0"
              onChange={(cents) => update.mutate({ id: payday.id, rolloverCents: cents ?? 0 })}
            />
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )
}
