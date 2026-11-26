import { CircleHelp } from 'lucide-react'
import { useMemo } from 'react'

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { PayeeSelect } from '@/features/payees/payee-select'
import { useUpdateTransaction } from '@/features/transactions/api'
import { plural } from '@/lib/format'
import { formatDate } from '@shared/dates'
import { formatCents } from '@shared/money'
import { unplannedSpending } from '@shared/results'
import type { MonthPlan, Transaction } from '@shared/types'

/**
 * Money that went somewhere the plan didn't cover (payees with $0 planned,
 * e.g. the Quicken catch-all), by Quicken category, with a quick way to move
 * each transaction to the budget line it really belongs to.
 */
export function UnplannedCard({ plan, transactions }: { plan: MonthPlan; transactions: Transaction[] }) {
  const unplanned = useMemo(() => unplannedSpending(plan, transactions), [plan, transactions])
  const update = useUpdateTransaction()
  const payeeName = new Map(plan.payees.map((p) => [p.id, p.name]))
  if (!unplanned.payees.length) return null

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <CircleHelp className="size-4 text-warning" /> Unplanned spending · {formatCents(unplanned.totalCents)}
        </CardTitle>
        <CardDescription>
          Spending on payees with nothing planned this month. Move a transaction to the line it belongs to, or plan for
          it next month.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {unplanned.payees.map((p) => (
          <section key={p.payeeId} className="space-y-2">
            <div className="flex items-baseline justify-between border-b pb-1.5">
              <span className="font-medium">{payeeName.get(p.payeeId)}</span>
              <span className="font-semibold tabular-nums">{formatCents(p.actualCents)}</span>
            </div>
            {p.groups.map((g) => (
              <div key={g.category ?? 'none'} className="space-y-1">
                <div className="flex items-baseline justify-between text-sm text-muted-foreground">
                  <span>
                    {g.category ? `Quicken: ${g.category}` : 'Logged in the app'} · {plural(g.transactions.length, 'transaction')}
                  </span>
                  <span className="tabular-nums">{formatCents(g.cents)}</span>
                </div>
                <ul className="divide-y rounded-lg border text-sm">
                  {g.transactions.map((t) => (
                    <li key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5">
                      <span className="w-14 shrink-0 text-muted-foreground">
                        {formatDate(t.date, { month: 'short', day: 'numeric' })}
                      </span>
                      <span className="min-w-0 flex-1 truncate">{t.memo ?? '—'}</span>
                      <span className="tabular-nums">{formatCents(t.amountCents)}</span>
                      <PayeeSelect
                        value={undefined}
                        onChange={(payeeId) => payeeId && update.mutate({ id: t.id, payeeId })}
                        placeholder="Move to…"
                        className="h-8 w-48"
                      />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            {p.quickCents !== 0 && (
              <p className="text-sm text-muted-foreground">
                {formatCents(p.quickCents)} typed straight into the plan’s Actual view.
              </p>
            )}
          </section>
        ))}
      </CardContent>
    </Card>
  )
}
