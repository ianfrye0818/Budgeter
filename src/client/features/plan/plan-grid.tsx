import { CalendarClock, Receipt } from 'lucide-react'
import { Fragment, useMemo, type ReactNode } from 'react'

import { GridCell } from '@/components/grid-cell'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { plural } from '@/lib/format'
import { cn } from '@/lib/utils'
import { addDays, formatDate, monthEnd, todayISO } from '@shared/dates'
import { formatCents, formatPlain } from '@shared/money'
import {
  allocationActual,
  allocKey,
  checkFundMonth,
  expectedForMonth,
  goalMonthPlan,
  goalPassed,
  summarizeActuals,
  summarizePlan,
  type FundMonthCheck,
} from '@shared/planning'
import { activePayDates } from '@shared/paydays'
import type { MonthPlan, Payee, PlanAllocation } from '@shared/types'
import { FundPopover } from '@/features/funds/fund-popover'

import { useUpsertAllocation } from './api'
import { AssignRestPopover } from './assign-rest-popover'
import type { CellRef } from './cell-details-dialog'
import { IncomePopover } from './income-popover'
import { LeftBadge, VarianceBadge } from './left-badge'
import { amountMatches, parseSearch, textMatches } from '@/lib/search'
import { RolloverPopover } from './rollover-popover'
import { FundWarning, ShortfallWarning } from './shortfall-warning'

export type GridMode = 'plan' | 'actual'

type Props = {
  plan: MonthPlan
  /** 'plan' edits planned amounts; 'actual' edits what really happened. */
  mode: GridMode
  /** Extra content for each payee's name cell (row actions). */
  renderPayeeActions?: (payee: Payee) => ReactNode
  /** Extra content in each payday's header (payday actions). */
  renderPaydayActions?: (paydayId: number) => ReactNode
  /** Right-click on a cell: account override, note, transactions. */
  onCellDetails?: (cell: CellRef) => void
  /** Edit a payee (from a sinking fund's popover). */
  onEditPayee?: (payee: Payee) => void
  /** Each sinking fund's balance carried into this month, by payee id. */
  fundCarried?: Map<number, number>
  /** Show only payees matching this name or amount (see lib/search). */
  search?: string
}

/** Payee rows × payday columns. Each payday column should end at $0 left. */
export function PlanGrid({ plan, mode, renderPayeeActions, renderPaydayActions, onCellDetails, onEditPayee, fundCarried, search = '' }: Props) {
  const month = plan.month.id
  const actualMode = mode === 'actual'
  const upsert = useUpsertAllocation(month)
  const summary = useMemo(() => summarizePlan(plan), [plan])
  const actuals = useMemo(() => summarizeActuals(plan), [plan])

  const byKey = useMemo(() => {
    const m = new Map<string, PlanAllocation>()
    for (const a of plan.allocations) m.set(allocKey(a.paydayId, a.payeeId), a)
    return m
  }, [plan.allocations])
  const at = (paydayId: number, payeeId: number) => byKey.get(allocKey(paydayId, payeeId))
  /** The number shown in a cell for the current mode. */
  const shownAt = (paydayId: number, payeeId: number) => {
    const a = at(paydayId, payeeId)
    return actualMode ? (a ? allocationActual(a) : null) : (a?.plannedCents ?? 0)
  }

  // Categories in order, each with its payees; empty categories are hidden.
  const allGroups = useMemo(
    () =>
      plan.categories
        .map((category) => ({ category, payees: plan.payees.filter((p) => p.categoryId === category.id) }))
        .filter((g) => g.payees.length > 0),
    [plan.categories, plan.payees],
  )
  const payeeCount = plan.payees.length

  // Search: keep payees whose name/category matches, or with a cell or month
  // total (in the current view) matching the amount.
  const query = useMemo(() => parseSearch(search), [search])
  const groups = query
    ? allGroups
        .map(({ category, payees }) => ({
          category,
          payees: payees.filter((payee) => {
            if (textMatches(query, payee.name, category.name)) return true
            const total = actualMode ? actuals.payeeActual.get(payee.id) : summary.payeePlanned.get(payee.id)
            return amountMatches(query, total) || plan.paydays.some((p) => amountMatches(query, shownAt(p.id, payee.id)))
          }),
        }))
        .filter((g) => g.payees.length > 0)
    : allGroups
  const visibleCount = groups.reduce((n, g) => n + g.payees.length, 0)
  /** Cell highlight for amount searches. */
  const hit = (cents: number | null | undefined) => !!query && amountMatches(query, cents)
  // Keyboard navigation row number for each payee, in display order.
  const rowOf = useMemo(() => new Map(groups.flatMap((g) => g.payees).map((p, i) => [p.id, i])), [groups])

  // Highlight the payday we're currently living on (latest one on/before today).
  const today = todayISO()
  const currentPaydayId = [...plan.paydays].reverse().find((p) => p.date <= today && today.slice(0, 7) === month)?.id

  const monthNumber = Number(month.slice(5, 7))

  const colClass = (paydayId: number) => cn(paydayId === currentPaydayId && 'bg-primary/[0.03] dark:bg-primary/[0.05]')
  const grid = `plan-${mode}`

  return (
    <div className="space-y-2">
      {query && (
        <p className="text-sm text-muted-foreground" role="status">
          {visibleCount
            ? `Showing ${visibleCount} of ${plural(payeeCount, 'payee')} matching “${search.trim()}”`
            : `No payees match “${search.trim()}” in this month’s ${actualMode ? 'actuals' : 'plan'}.`}
        </p>
      )}
      <div className="max-h-[calc(100svh-15rem)] min-h-64 overflow-auto rounded-xl border bg-card">
        <table className="w-full border-separate border-spacing-0 text-sm">
          <thead className="sticky top-0 z-20 bg-card">
            <tr>
              <th className="sticky left-0 z-30 min-w-36 border-b bg-card px-4 py-2.5 text-left font-medium text-muted-foreground sm:min-w-52">
                Payday
              </th>
              {plan.paydays.map((p) => (
                <th key={p.id} className={cn('min-w-36 border-b px-2 py-2.5 text-right font-medium', colClass(p.id))}>
                  <div className="flex items-center justify-end gap-1">
                    {p.id === currentPaydayId && <span className="size-1.5 rounded-full bg-primary" title="Current payday" />}
                    {p.scheduledDate ? (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span tabIndex={0} className="flex items-center gap-1 text-warning outline-none focus-visible:underline">
                            <CalendarClock className="size-3.5" aria-hidden />
                            {formatDate(p.date)}
                          </span>
                        </TooltipTrigger>
                        <TooltipContent>Moved from {formatDate(p.scheduledDate)}</TooltipContent>
                      </Tooltip>
                    ) : (
                      <span>{formatDate(p.date)}</span>
                    )}
                    {renderPaydayActions?.(p.id)}
                  </div>
                </th>
              ))}
              <th className="min-w-32 border-b border-l px-4 py-2.5 text-right font-medium">Month</th>
            </tr>

            <tr>
              <th className="sticky left-0 z-30 border-b bg-card px-4 py-2 text-left font-normal text-muted-foreground">
                {actualMode ? 'Pay received' : 'Income'}
              </th>
              {plan.paydays.map((p) => {
                const expected = summary.paydays.get(p.id)?.incomeCents ?? 0
                const received = actuals.paydays.get(p.id)?.receivedCents ?? null
                return (
                  <td key={p.id} className={cn('border-b px-2 py-1 text-right', colClass(p.id))}>
                    <IncomePopover
                      month={month}
                      payday={p}
                      sources={plan.incomeSources}
                      field={actualMode ? 'actual' : 'expected'}
                    >
                      <button
                        type="button"
                        className="h-8 w-full rounded-md px-2 text-right font-semibold tabular-nums hover:bg-muted/60"
                        aria-label={`Edit ${actualMode ? 'pay received' : 'income'} for ${formatDate(p.date)}`}
                      >
                        {!actualMode ? (
                          formatCents(expected)
                        ) : received === null ? (
                          <span className="font-normal text-muted-foreground">{formatCents(expected)} exp.</span>
                        ) : (
                          <span className={cn(received < expected && 'text-warning')}>{formatCents(received)}</span>
                        )}
                      </button>
                    </IncomePopover>
                  </td>
                )
              })}
              <td className="border-b border-l px-4 py-1 text-right font-semibold tabular-nums">
                {formatCents(actualMode ? actuals.month.receivedCents : summary.month.incomeCents)}
              </td>
            </tr>

            {!actualMode && (
              <tr>
                <th className="sticky left-0 z-30 border-b bg-card px-4 py-1 text-left font-normal text-muted-foreground">
                  Rolled over
                </th>
                {plan.paydays.map((p) => (
                  <td key={p.id} className={cn('border-b px-2 py-0.5 text-right', colClass(p.id))}>
                    <RolloverPopover month={month} payday={p}>
                      <button
                        type="button"
                        className={cn(
                          'h-7 w-full rounded-md px-2 text-right tabular-nums hover:bg-muted/60',
                          p.rolloverCents === 0 && 'text-muted-foreground/60',
                          p.rolloverCents < 0 && 'text-destructive',
                        )}
                        aria-label={`Edit amount rolled over into ${formatDate(p.date)}`}
                      >
                        {p.rolloverCents === 0 ? '—' : formatCents(p.rolloverCents)}
                      </button>
                    </RolloverPopover>
                  </td>
                ))}
                <td
                  className={cn(
                    'border-b border-l px-4 py-1 text-right tabular-nums',
                    summary.month.rolloverCents === 0 && 'text-muted-foreground/60',
                  )}
                >
                  {summary.month.rolloverCents === 0 ? '—' : formatCents(summary.month.rolloverCents)}
                </td>
              </tr>
            )}

            <tr>
              <th className="sticky left-0 z-30 border-b-2 bg-card px-4 py-2 text-left font-normal text-muted-foreground">
                {actualMode ? 'vs. plan' : 'Left to assign'}
              </th>
              {plan.paydays.map((p) => {
                if (actualMode) {
                  const a = actuals.paydays.get(p.id)
                  return (
                    <td key={p.id} className={cn('border-b-2 px-2 py-2 text-right', colClass(p.id))}>
                      <VarianceBadge cents={a?.varianceCents ?? 0} entered={!!a?.enteredCount} />
                    </td>
                  )
                }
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
                {actualMode ? (
                  <VarianceBadge
                    cents={actuals.month.varianceCents}
                    entered={[...actuals.paydays.values()].some((d) => d.enteredCount > 0)}
                  />
                ) : (
                  <LeftBadge cents={summary.month.leftCents} />
                )}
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
                    const sub = payees.reduce((s, payee) => s + (shownAt(p.id, payee.id) ?? 0), 0)
                    return (
                      <td key={p.id} className="border-b px-4 py-1.5 text-right text-xs text-muted-foreground tabular-nums">
                        {sub ? formatPlain(sub) : ''}
                      </td>
                    )
                  })}
                  <td className="border-b border-l px-4 py-1.5 text-right text-xs font-medium text-muted-foreground tabular-nums">
                    {actualMode
                      ? actuals.categoryActual.has(category.id)
                        ? formatPlain(actuals.categoryActual.get(category.id)!)
                        : '—'
                      : formatPlain(summary.categoryPlanned.get(category.id) ?? 0)}
                  </td>
                </tr>
                {payees.map((payee) => {
                  const row = rowOf.get(payee.id) ?? 0
                  const plannedTotal = summary.payeePlanned.get(payee.id) ?? 0
                  const actualTotal = actuals.payeeActual.get(payee.id)
                  // A fund that starts after this month has nothing to check yet, and a
                  // savings goal whose date has passed has nothing left to check (D79).
                  const notStarted =
                    (payee.isFund && !!payee.fundOpeningDate && monthEnd(month) <= payee.fundOpeningDate) ||
                    goalPassed(payee, month)
                  // Planned less than the payee's setup expects for this month?
                  const expected = notStarted ? null : expectedForMonth(payee, plan.paydays.length, monthNumber)
                  // Sinking funds count what they already hold, and can also be over full (D78).
                  const carried = payee.isFund && !notStarted ? fundCarried?.get(payee.id) : undefined
                  // Only paydays after the fund's starting date add to it.
                  const fundPlanned = plan.paydays
                    .filter((p) => !payee.fundOpeningDate || p.date > payee.fundOpeningDate)
                    .reduce((sum, p) => sum + (at(p.id, payee.id)?.plannedCents ?? 0), 0)
                  const fund =
                    carried === undefined
                      ? null
                      : checkFundMonth(payee, plan.paydays.length, monthNumber, carried, fundPlanned)
                  const short = fund ? fund.shortCents > 0 : expected !== null && plannedTotal < expected
                  // A savings goal's pace this month and per empty payday (D80).
                  const goal =
                    fund?.kind === 'target' && !fund.funded
                      ? goalMonthPlan(
                          { goalCents: payee.defaultAmountCents, goalDate: payee.goalDate, openingDate: payee.fundOpeningDate },
                          fund.carriedCents,
                          plan.paydays.map((p) => ({ id: p.id, date: p.date, plannedCents: at(p.id, payee.id)?.plannedCents ?? 0 })),
                          payee.goalDate && payee.goalDate > monthEnd(month)
                            ? activePayDates(plan.incomeSources, addDays(monthEnd(month), 1), payee.goalDate).length
                            : 0,
                        )
                      : null
                  const fundNote = actualMode
                    ? carried !== undefined && fundLeftNote(payee, carried, fundPlanned, actualTotal ?? 0)
                    : fund && fundNeedNote(payee, fund, goal)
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
                          {payee.isFund && <FundPopover payee={payee} onEdit={onEditPayee} />}
                          <span className="ml-auto">{renderPayeeActions?.(payee)}</span>
                        </div>
                      </th>
                      {plan.paydays.map((p, col) => {
                        const alloc = at(p.id, payee.id)
                        const planned = alloc?.plannedCents ?? 0
                        const actual = alloc ? allocationActual(alloc) : null
                        const fromTxns = actualMode && !!alloc?.txnCount
                        const flagged = !!(alloc?.note || alloc?.accountId)
                        return (
                          <td
                            key={p.id}
                            className={cn(
                              'relative border-b px-1 py-0.5',
                              colClass(p.id),
                              hit(actualMode ? actual : planned) && 'bg-warning/20 dark:bg-warning/25',
                            )}
                            onContextMenu={(e) => {
                              if (!onCellDetails) return
                              e.preventDefault()
                              onCellDetails({ paydayId: p.id, payeeId: payee.id })
                            }}
                          >
                            {flagged && !actualMode && (
                              <span
                                className="pointer-events-none absolute top-1 right-1 size-1.5 rounded-full bg-primary/70"
                                aria-hidden
                              />
                            )}
                            {fromTxns && (
                              <Receipt
                                className="pointer-events-none absolute top-1/2 left-2 size-3 -translate-y-1/2 text-muted-foreground"
                                aria-hidden
                              />
                            )}
                            {actualMode ? (
                              <GridCell
                                grid={grid}
                                row={row}
                                col={col}
                                value={actual}
                                emptyValue={null}
                                readOnly={fromTxns}
                                placeholder={planned ? formatPlain(planned) : undefined}
                                title={
                                  fromTxns
                                    ? `${plural(alloc!.txnCount, 'transaction')}. Right-click to see them.`
                                    : planned
                                      ? `Planned ${formatCents(planned)}`
                                      : undefined
                                }
                                ariaLabel={`Actual for ${payee.name} on ${formatDate(p.date)}`}
                                className={cn(
                                  actual !== null && actual > planned && 'text-destructive',
                                  actual !== null && actual < planned && 'text-success',
                                  fromTxns && 'text-foreground',
                                )}
                                onCommit={(cents) =>
                                  upsert.mutate({ paydayId: p.id, payeeId: payee.id, actualCents: cents })
                                }
                              />
                            ) : (
                              <GridCell
                                grid={grid}
                                row={row}
                                col={col}
                                value={planned}
                                placeholder={
                                  goal?.perPaydayCents && goal.eligible.has(p.id) && !planned
                                    ? formatPlain(goal.perPaydayCents)
                                    : undefined
                                }
                                title={
                                  alloc?.note ??
                                  (goal?.perPaydayCents && goal.eligible.has(p.id) && !planned
                                    ? `About ${formatCents(goal.perPaydayCents)} here keeps ${payee.name} on pace for its goal`
                                    : undefined)
                                }
                                ariaLabel={`${payee.name} on ${formatDate(p.date)}`}
                                onCommit={(cents) =>
                                  upsert.mutate({ paydayId: p.id, payeeId: payee.id, plannedCents: cents ?? 0 })
                                }
                              />
                            )}
                          </td>
                        )
                      })}
                      <td
                        className={cn(
                          'border-b border-l px-4 py-0.5 text-right tabular-nums',
                          hit(actualMode ? actualTotal : plannedTotal) && 'bg-warning/20 dark:bg-warning/25',
                        )}
                      >
                        {actualMode ? (
                          <div className="leading-tight">
                            <div
                              className={cn(
                                'font-medium',
                                actualTotal !== undefined && actualTotal > plannedTotal && 'text-destructive',
                              )}
                            >
                              {actualTotal !== undefined ? formatPlain(actualTotal) : <span className="text-muted-foreground/50">—</span>}
                            </div>
                            {fundNote ? (
                              <FundNote note={fundNote} />
                            ) : (
                              plannedTotal > 0 && (
                                <div className="text-[11px] text-muted-foreground">of {formatPlain(plannedTotal)}</div>
                              )
                            )}
                          </div>
                        ) : (
                          <div className="leading-tight">
                            <div className="flex items-center justify-end gap-1.5">
                              {fund && (fund.shortCents > 0 || fund.overCents > 0 || (fund.kind === 'target' && fund.funded)) ? (
                                <FundWarning payee={payee} check={fund} paydayCount={plan.paydays.length} />
                              ) : short && expected !== null && (
                                <ShortfallWarning
                                  payee={payee}
                                  planned={plannedTotal}
                                  expected={expected}
                                  paydayCount={plan.paydays.length}
                                />
                              )}
                              {plannedTotal ? (
                                <span className="font-medium">{formatPlain(plannedTotal)}</span>
                              ) : (
                                <span className="text-muted-foreground/50">—</span>
                              )}
                            </div>
                            {fundNote && <FundNote note={fundNote} />}
                          </div>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

type FundNoteText = { text: string; title: string; tone?: 'bad' }

const whole = (cents: number) => formatCents(cents, { whole: true })

/** Plan view, under a fund's month total: what this month needs (D80). */
function fundNeedNote(payee: Payee, c: FundMonthCheck, goal: ReturnType<typeof goalMonthPlan> | null): FundNoteText {
  if (c.kind === 'target') {
    const by = payee.goalDate ? ` by ${formatDate(payee.goalDate, { month: 'short', day: 'numeric', year: 'numeric' })}` : ''
    const target = `${formatCents(c.fullCents)}${by}`
    if (c.funded || !goal) {
      return { text: 'goal reached', title: `${payee.name} reaches its goal of ${target} with what's saved and planned.` }
    }
    const toGo = `${formatCents(goal.toGoCents)} still to go after this month's plan.`
    return goal.monthCents !== null
      ? {
          text: `~${whole(goal.monthCents)} · ${whole(goal.toGoCents)} to go`,
          title: `About ${formatCents(goal.monthCents)} this month keeps ${payee.name} on pace for ${target}. ${toGo}`,
        }
      : {
          text: `${whole(goal.toGoCents)} to go`,
          title: `${toGo} Give ${payee.name} a goal date to get a suggested amount each payday.`,
        }
  }
  const carried = c.carriedCents
    ? c.carriedCents < 0
      ? ` It overspent ${formatCents(-c.carriedCents)} before this month.`
      : ` ${formatCents(c.carriedCents)} is already in it.`
    : ''
  const why =
    c.kind === 'goal'
      ? `${payee.name} saves ${formatCents(c.expectedCents)} a month toward ${formatCents(c.fullCents)}.${carried}`
      : `A full month of ${payee.name} is ${formatCents(c.fullCents)}.${carried}`
  return c.neededCents > 0
    ? { text: `need ${whole(c.neededCents)}`, title: `${why} This month needs ${formatCents(c.neededCents)}.` }
    : { text: 'covered', title: `${why} Nothing more is needed this month.` }
}

/** Actual view, under a fund's month total: what's left in it (D80). */
function fundLeftNote(payee: Payee, carried: number, planned: number, spent: number): FundNoteText {
  const left = carried + planned - spent
  const title =
    `${formatCents(carried)} carried in + ${formatCents(planned)} set aside this month` +
    ` − ${formatCents(spent)} spent = ${formatCents(left)}`
  if (left < 0) return { text: `${whole(-left)} over`, title, tone: 'bad' }
  return { text: `${whole(left)} ${payee.defaultMode === 'goal' ? 'saved' : 'left'}`, title }
}

function FundNote({ note }: { note: FundNoteText }) {
  return (
    <div
      className={cn('text-[11px] whitespace-nowrap', note.tone === 'bad' ? 'text-destructive' : 'text-muted-foreground')}
      title={note.title}
    >
      {note.text}
    </div>
  )
}
