import { Check, CircleHelp, Sparkles, X } from 'lucide-react'
import { useMemo, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useRememberRule } from '@/features/import/api'
import { PayeeSelect } from '@/features/payees/payee-select'
import { useUpdateTransaction } from '@/features/transactions/api'
import { plural } from '@/lib/format'
import { formatDate } from '@shared/dates'
import { nameKey } from '@shared/names'
import { formatCents } from '@shared/money'
import { unplannedSpending } from '@shared/results'
import type { MonthPlan, Transaction } from '@shared/types'

type Moved = { txn: Transaction; payeeId: number; saved?: string }

/**
 * Money that went somewhere the plan didn't cover (payees with $0 planned,
 * e.g. the Quicken catch-all), by Quicken category, with a quick way to move
 * each transaction to the budget line it really belongs to — and to teach the
 * next import to do the same.
 */
export function UnplannedCard({ plan, transactions }: { plan: MonthPlan; transactions: Transaction[] }) {
  const unplanned = useMemo(() => unplannedSpending(plan, transactions), [plan, transactions])
  const update = useUpdateTransaction()
  const remember = useRememberRule()
  const [moved, setMoved] = useState<Moved>()
  const payeeName = new Map(plan.payees.map((p) => [p.id, p.name]))
  if (!unplanned.payees.length && !moved) return null

  const stillUnplanned = unplanned.payees.flatMap((p) => p.groups.flatMap((g) => g.transactions))

  function move(txn: Transaction, payeeId: number) {
    update.mutate({ id: txn.id, payeeId }, { onSuccess: () => setMoved({ txn, payeeId }) })
  }

  /** The Quicken category/payee of the moved row, and other listed rows that share it. */
  function matching(kind: 'category' | 'payee') {
    const of = (t: Transaction) => (kind === 'category' ? t.sourceCategory : t.sourcePayee) ?? ''
    const label = moved ? of(moved.txn) : ''
    if (!moved || !label) return null
    const others = stillUnplanned.filter((t) => t.id !== moved.txn.id && nameKey(of(t)) === nameKey(label))
    return { label, others, more: others.length ? ` (+${others.length} more)` : '' }
  }

  /** Save "always send this Quicken category/payee here", and move the matching rows still listed. */
  async function learn(kind: 'category' | 'payee') {
    const match = matching(kind)
    if (!moved || !match) return
    try {
      await remember.mutateAsync({ kind, label: match.label, target: 'payee', targetId: moved.payeeId })
      await Promise.all(match.others.map((t) => update.mutateAsync({ id: t.id, payeeId: moved.payeeId })))
      const also = match.others.length ? `; moved ${plural(match.others.length, 'more transaction')} too` : ''
      setMoved({
        ...moved,
        saved: `Quicken “${match.label}” will go to ${payeeName.get(moved.payeeId)} from now on${also}.`,
      })
    } catch {
      // the mutation cache already showed the error
    }
  }

  const byCategory = matching('category')
  const byPayee = matching('payee')
  // Same name in both columns (e.g. a payee-less row) — offering both would be noise.
  const showPayee = byPayee && (!byCategory || nameKey(byPayee.label) !== nameKey(byCategory.label))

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
        {moved && (
          <div className="flex items-start gap-3 rounded-lg border bg-muted/40 px-3 py-2.5 text-sm" role="status">
            {moved.saved ? (
              <Check className="mt-0.5 size-4 shrink-0 text-success" />
            ) : (
              <Sparkles className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            )}
            <div className="min-w-0 flex-1 space-y-2">
              <p>
                Moved {moved.txn.memo ?? 'it'} ({formatCents(moved.txn.amountCents)}) to{' '}
                <span className="font-medium">{payeeName.get(moved.payeeId)}</span>.
                {moved.saved ? <span className="text-muted-foreground"> {moved.saved}</span> : null}
              </p>
              {!moved.saved && (byCategory || showPayee) && (
                <div className="flex flex-wrap gap-2">
                  {byCategory && (
                    <Button size="sm" variant="outline" disabled={remember.isPending} onClick={() => learn('category')}>
                      Always send Quicken “{byCategory.label}” here{byCategory.more}
                    </Button>
                  )}
                  {showPayee && byPayee && (
                    <Button size="sm" variant="outline" disabled={remember.isPending} onClick={() => learn('payee')}>
                      Just “{byPayee.label}” here{byPayee.more}
                    </Button>
                  )}
                </div>
              )}
            </div>
            <Button variant="ghost" size="icon-sm" aria-label="Dismiss" onClick={() => setMoved(undefined)}>
              <X />
            </Button>
          </div>
        )}

        {!unplanned.payees.length && (
          <p className="text-sm text-muted-foreground">Nothing unplanned left this month.</p>
        )}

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
                    {g.category ? `Quicken: ${g.category}` : 'Logged in the app'} ·{' '}
                    {plural(g.transactions.length, 'transaction')}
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
                        onChange={(payeeId) => payeeId && move(t, payeeId)}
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
