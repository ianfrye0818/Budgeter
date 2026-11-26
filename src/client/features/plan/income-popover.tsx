import type { ReactNode } from 'react'

import { MoneyInput } from '@/components/money-input'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { formatDate, type YearMonth } from '@shared/dates'
import { centsToInput } from '@shared/money'
import type { IncomeSource, PlanPayday } from '@shared/types'

import { useUpsertIncome } from './api'

/** Edit what each paycheck is expected to bring on one payday. */
export function IncomePopover({
  month,
  payday,
  sources,
  field = 'expected',
  children,
}: {
  month: YearMonth
  payday: PlanPayday
  sources: IncomeSource[]
  /** Edit what was expected, or what actually arrived. */
  field?: 'expected' | 'actual'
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
            <div className="font-medium">
              {field === 'actual' ? 'Pay received' : 'Income'} on {formatDate(payday.date)}
            </div>
            <p className="text-xs text-muted-foreground">
              {field === 'actual'
                ? 'What actually hit the account. Leave blank until it arrives.'
                : 'Expected take-home for this payday only.'}
            </p>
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
                  commitOnBlur
                  id={`inc-${payday.id}-${s.id}`}
                  className="h-8"
                  value={field === 'actual' ? (row?.actualCents ?? null) : (row?.expectedCents ?? null)}
                  placeholder={field === 'actual' && row ? centsToInput(row.expectedCents) || '0' : '0'}
                  onChange={(cents) =>
                    upsert.mutate(
                      field === 'actual'
                        ? { paydayId: payday.id, incomeSourceId: s.id, actualCents: cents }
                        : { paydayId: payday.id, incomeSourceId: s.id, expectedCents: cents ?? 0 },
                    )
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
