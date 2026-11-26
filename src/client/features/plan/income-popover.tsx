import type { ReactNode } from 'react'

import { MoneyInput } from '@/components/money-input'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { formatDate, type YearMonth } from '@shared/dates'
import type { IncomeSource, PlanPayday } from '@shared/types'

import { useUpsertIncome } from './api'

/** Edit what each paycheck is expected to bring on one payday. */
export function IncomePopover({
  month,
  payday,
  sources,
  children,
}: {
  month: YearMonth
  payday: PlanPayday
  sources: IncomeSource[]
  children: ReactNode
}) {
  const upsert = useUpsertIncome(month)
  // Sources paying this day first, then the rest (for an odd extra check).
  const paying = new Set(payday.income.map((i) => i.incomeSourceId))
  const ordered = [...sources].sort((a, b) => Number(paying.has(b.id)) - Number(paying.has(a.id)))

  return (
    <Popover>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent className="w-72" align="end">
        <div className="space-y-3">
          <div>
            <div className="font-medium">Income on {formatDate(payday.date)}</div>
            <p className="text-xs text-muted-foreground">Expected take-home for this payday only.</p>
          </div>
          {ordered.length === 0 && <p className="text-sm text-muted-foreground">Add a paycheck on the Income page first.</p>}
          {ordered.map((s) => {
            const row = payday.income.find((i) => i.incomeSourceId === s.id)
            return (
              <div key={s.id} className="grid grid-cols-[1fr_8rem] items-center gap-2">
                <Label htmlFor={`inc-${payday.id}-${s.id}`} className={row ? undefined : 'text-muted-foreground'}>
                  {s.name}
                </Label>
                <MoneyInput
                  id={`inc-${payday.id}-${s.id}`}
                  className="h-8"
                  value={row?.expectedCents ?? null}
                  placeholder="0"
                  onChange={(cents) =>
                    upsert.mutate({ paydayId: payday.id, incomeSourceId: s.id, expectedCents: cents ?? 0 })
                  }
                />
              </div>
            )
          })}
        </div>
      </PopoverContent>
    </Popover>
  )
}
