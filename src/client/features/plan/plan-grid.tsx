import { PiggyBank } from 'lucide-react'
import { Fragment, useMemo, type ReactNode } from 'react'

import { GridCell } from '@/components/grid-cell'
import { cn } from '@/lib/utils'
import { formatDate, todayISO } from '@shared/dates'
import { formatCents, formatPlain } from '@shared/money'
import { allocKey, summarizePlan } from '@shared/planning'
import type { MonthPlan, Payee, PlanAllocation } from '@shared/types'

import { useUpsertAllocation } from './api'
import { AssignRestPopover } from './assign-rest-popover'
import type { CellRef } from './cell-details-dialog'
import { IncomePopover } from './income-popover'
import { LeftBadge } from './left-badge'

const GRID = 'plan'

type Props = {
  plan: MonthPlan
  /** Extra content for each payee's name cell (row actions). */
  renderPayeeActions?: (payee: Payee) => ReactNode
  /** Extra content in each payday's header (payday actions). */
  renderPaydayActions?: (paydayId: number) => ReactNode
  /** Right-click on a cell: account override and note. */
  onCellDetails?: (cell: CellRef) => void
}

/** Payee rows × payday columns. Each payday column should end at $0 left. */
export function PlanGrid({ plan, renderPayeeActions, renderPaydayActions, onCellDetails }: Props) {
  const month = plan.month.id
  const upsert = useUpsertAllocation(month)
  const summary = useMemo(() => summarizePlan(plan), [plan])

  const byKey = useMemo(() => {
    const m = new Map<string, PlanAllocation>()
    for (const a of plan.allocations) m.set(allocKey(a.paydayId, a.payeeId), a)
    return m
  }, [plan.allocations])
  const plannedAt = (paydayId: number, payeeId: number) => byKey.get(allocKey(paydayId, payeeId))?.plannedCents ?? 0

  // Categories in order, each with its payees; empty categories are hidden.
  const groups = useMemo(
    () =>
      plan.categories
        .map((category) => ({ category, payees: plan.payees.filter((p) => p.categoryId === category.id) }))
        .filter((g) => g.payees.length > 0),
    [plan.categories, plan.payees],
  )
  // Keyboard navigation row number for each payee, in display order.
  const rowOf = useMemo(() => new Map(groups.flatMap((g) => g.payees).map((p, i) => [p.id, i])), [groups])

  // Highlight the payday we're currently living on (latest one on/before today).
  const today = todayISO()
  const currentPaydayId = [...plan.paydays].reverse().find((p) => p.date <= today && today.slice(0, 7) === month)?.id

  const colClass = (paydayId: number) => cn(paydayId === currentPaydayId && 'bg-primary/[0.03] dark:bg-primary/[0.05]')

  return (
    <div className="max-h-[calc(100svh-15rem)] min-h-64 overflow-auto rounded-xl border bg-card">
      <table className="w-full border-separate border-spacing-0 text-sm">
        <thead className="sticky top-0 z-20 bg-card">
          <tr>
            <th className="sticky left-0 z-30 min-w-52 border-b bg-card px-4 py-2.5 text-left font-medium text-muted-foreground">
              Payday
            </th>
            {plan.paydays.map((p) => (
              <th key={p.id} className={cn('min-w-36 border-b px-2 py-2.5 text-right font-medium', colClass(p.id))}>
                <div className="flex items-center justify-end gap-1">
                  {p.id === currentPaydayId && <span className="size-1.5 rounded-full bg-primary" title="Current payday" />}
                  <span>{formatDate(p.date)}</span>
                  {renderPaydayActions?.(p.id)}
                </div>
              </th>
            ))}
            <th className="min-w-32 border-b border-l px-4 py-2.5 text-right font-medium">Month</th>
          </tr>
          <tr>
            <th className="sticky left-0 z-30 border-b bg-card px-4 py-2 text-left font-normal text-muted-foreground">
              Income
            </th>
            {plan.paydays.map((p) => (
              <td key={p.id} className={cn('border-b px-2 py-1 text-right', colClass(p.id))}>
                <IncomePopover month={month} payday={p} sources={plan.incomeSources}>
                  <button
                    type="button"
                    className="h-8 w-full rounded-md px-2 text-right font-semibold tabular-nums hover:bg-muted/60"
                    aria-label={`Edit income for ${formatDate(p.date)}`}
                  >
                    {formatCents(summary.paydays.get(p.id)?.incomeCents ?? 0)}
                  </button>
                </IncomePopover>
              </td>
            ))}
            <td className="border-b border-l px-4 py-1 text-right font-semibold tabular-nums">
              {formatCents(summary.month.incomeCents)}
            </td>
          </tr>
          <tr>
            <th className="sticky left-0 z-30 border-b-2 bg-card px-4 py-2 text-left font-normal text-muted-foreground">
              Left to assign
            </th>
            {plan.paydays.map((p) => {
              const left = summary.paydays.get(p.id)?.leftCents ?? 0
              return (
                <td key={p.id} className={cn('border-b-2 px-2 py-2 text-right', colClass(p.id))}>
                  {left === 0 ? (
                    <LeftBadge cents={0} />
                  ) : (
                    <AssignRestPopover plan={plan} paydayId={p.id} leftCents={left}>
                      <button type="button" className="rounded-full" aria-label={`Zero ${formatDate(p.date)}`}>
                        <LeftBadge cents={left} className="cursor-pointer hover:brightness-110" />
                      </button>
                    </AssignRestPopover>
                  )}
                </td>
              )
            })}
            <td className="border-b-2 border-l px-4 py-2 text-right">
              <LeftBadge cents={summary.month.leftCents} />
            </td>
          </tr>
        </thead>

        <tbody>
          {groups.map(({ category, payees }) => (
            <Fragment key={category.id}>
              <tr className="bg-grid-group">
                <th
                  scope="rowgroup"
                  className="sticky left-0 z-10 border-b bg-grid-group px-4 py-1.5 text-left text-xs font-semibold tracking-wide text-muted-foreground uppercase"
                >
                  {category.name}
                </th>
                {plan.paydays.map((p) => {
                  const sub = payees.reduce((s, payee) => s + plannedAt(p.id, payee.id), 0)
                  return (
                    <td key={p.id} className="border-b px-4 py-1.5 text-right text-xs text-muted-foreground tabular-nums">
                      {sub ? formatPlain(sub) : ''}
                    </td>
                  )
                })}
                <td className="border-b border-l px-4 py-1.5 text-right text-xs font-medium text-muted-foreground tabular-nums">
                  {formatPlain(summary.categoryPlanned.get(category.id) ?? 0)}
                </td>
              </tr>
              {payees.map((payee) => {
                const row = rowOf.get(payee.id) ?? 0
                const total = summary.payeePlanned.get(payee.id) ?? 0
                return (
                  <tr key={payee.id} className="group/row hover:bg-grid-hover">
                    <th
                      scope="row"
                      className="sticky left-0 z-10 border-b bg-card px-4 py-0 text-left font-normal group-hover/row:bg-grid-hover"
                    >
                      <div className="flex items-center gap-1.5">
                        <span className={cn('truncate', payee.archived && 'text-muted-foreground line-through')}>
                          {payee.name}
                        </span>
                        {payee.isFund && <PiggyBank className="size-3.5 shrink-0 text-muted-foreground" aria-label="Sinking fund" />}
                        <span className="ml-auto">{renderPayeeActions?.(payee)}</span>
                      </div>
                    </th>
                    {plan.paydays.map((p, col) => {
                      const alloc = byKey.get(allocKey(p.id, payee.id))
                      const flagged = !!(alloc?.note || alloc?.accountId)
                      return (
                        <td
                          key={p.id}
                          className={cn('relative border-b px-1 py-0.5', colClass(p.id))}
                          onContextMenu={(e) => {
                            if (!onCellDetails) return
                            e.preventDefault()
                            onCellDetails({ paydayId: p.id, payeeId: payee.id })
                          }}
                        >
                          {flagged && (
                            <span
                              className="pointer-events-none absolute top-1 right-1 size-1.5 rounded-full bg-primary/70"
                              aria-hidden
                            />
                          )}
                          <GridCell
                            grid={GRID}
                            row={row}
                            col={col}
                            value={alloc?.plannedCents ?? 0}
                            title={alloc?.note ?? undefined}
                            ariaLabel={`${payee.name} on ${formatDate(p.date)}`}
                            onCommit={(cents) =>
                              upsert.mutate({ paydayId: p.id, payeeId: payee.id, plannedCents: cents ?? 0 })
                            }
                          />
                        </td>
                      )
                    })}
                    <td className="border-b border-l px-4 py-0.5 text-right font-medium tabular-nums">
                      {total ? formatPlain(total) : <span className="text-muted-foreground/50">—</span>}
                    </td>
                  </tr>
                )
              })}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  )
}
