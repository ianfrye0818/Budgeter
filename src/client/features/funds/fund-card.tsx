import { CalendarCheck, CircleAlert, Pencil, PiggyBank } from 'lucide-react'

import { Meter } from '@/components/meter'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'
import { addDays, currentMonth, formatDate, formatMonth, todayISO, type ISODate } from '@shared/dates'
import { formatCents } from '@shared/money'
import { activePayDates } from '@shared/paydays'
import { goalPace, nextDueDate } from '@shared/planning'
import type { Fund, IncomeSource, Payee } from '@shared/types'

/** One sinking fund: balance, progress toward its goal, and recent months. */
export function FundCard({
  fund,
  payee,
  incomeSources,
  plannedThrough,
  onEdit,
  compact,
  className,
}: {
  fund: Fund
  payee?: Payee
  incomeSources: IncomeSource[]
  /** Last day of the last started month. */
  plannedThrough: ISODate | null
  onEdit: () => void
  /** Smaller, for the Weekly Plan popover: three months of history, no pace or starting balance line. */
  compact?: boolean
  className?: string
}) {
  const today = todayISO()
  const savingsGoal = payee?.defaultMode === 'goal'
  // Bills saved up month by month have a target: the bill amount by its next due date.
  // A savings goal's target is its goal, by its (optional) date (D79).
  const goal =
    (payee?.defaultMode === 'periodic' || savingsGoal) && payee.defaultAmountCents > 0 ? payee.defaultAmountCents : null
  const due = goal && payee ? (savingsGoal ? payee.goalDate : nextDueDate(payee, today)) : null
  const goalPast = savingsGoal && !!due && due < today
  // What's still to plan: the goal less the projected balance (planned contributions
  // included), over the paydays not planned yet, after the fund starts.
  const stillToPlan = savingsGoal && goal && !goalPast ? goal - fund.projectedCents : 0
  const paceFrom = addDays(
    [today, plannedThrough, fund.openingDate]
      .filter((d): d is ISODate => !!d)
      .sort()
      .at(-1)!,
    1,
  )
  const pace =
    stillToPlan > 0
      ? goalPace(
          {
            goalCents: goal!,
            goalDate: due,
            balanceCents: fund.projectedCents,
          },
          (a, b) => activePayDates(incomeSources, a, b),
          paceFrom,
        )
      : null
  const thisMonth = fund.months.find((m) => m.month === currentMonth())
  const recent = [...fund.months].reverse().slice(0, compact ? 3 : 6)
  const negative = fund.balanceCents < 0

  return (
    <Card className={cn('gap-4', className)}>
      <CardHeader>
        <CardDescription className="flex items-center gap-1.5">
          <PiggyBank className="size-4" /> {fund.name}
        </CardDescription>
        <CardTitle className={cn('text-3xl font-semibold tracking-tight', negative && 'text-destructive')}>
          {formatCents(fund.balanceCents)}
        </CardTitle>
        <CardAction>
          <Button variant="ghost" size="icon-sm" aria-label={`Edit ${fund.name}`} onClick={onEdit}>
            <Pencil />
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-3">
        {goalPast ? (
          <div className="space-y-2 rounded-lg border border-dashed p-3">
            <p className="flex items-center gap-1.5 text-sm font-medium">
              <CalendarCheck className="size-4" /> Goal date passed
            </p>
            <p className="text-xs text-muted-foreground">
              {formatCents(goal!)} by{' '}
              {formatDate(due!, {
                month: 'short',
                day: 'numeric',
                year: 'numeric',
              })}
              .{' '}
              {fund.balanceCents > 0
                ? `${formatCents(fund.balanceCents)} is left and counts toward your next goal.`
                : 'Set your next goal to keep saving.'}
            </p>
            <Button size="sm" variant="outline" onClick={onEdit}>
              Set next goal
            </Button>
          </div>
        ) : (
          goal && (
            <div className="space-y-1.5">
              <Meter value={Math.max(0, fund.balanceCents)} max={goal} />
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>
                  {fund.balanceCents >= goal
                    ? 'Fully saved'
                    : `${formatCents(Math.max(0, goal - fund.balanceCents))} to go`}{' '}
                  of {formatCents(goal)}
                </span>
                {due && (
                  <span>
                    {savingsGoal ? 'by' : 'due'}{' '}
                    {formatDate(due, {
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                    })}
                  </span>
                )}
              </div>
              {/* The Weekly Plan shows its own per-payday suggestions, so the popover leaves pace out (D80). */}
              {compact ? null : pace ? (
                <p className="text-xs text-muted-foreground">
                  {fund.projectedCents > fund.balanceCents ? 'After what’s planned, about' : 'About'}{' '}
                  {formatCents(pace.perPaydayCents)} a paycheck gets you there ({pace.paydays} paydays left).
                </p>
              ) : stillToPlan > 0 && due ? (
                <p className="text-xs text-muted-foreground">
                  {formatCents(stillToPlan)} more to plan before the date.
                </p>
              ) : null}
            </div>
          )
        )}
        {negative && (
          <p className="flex items-center gap-1.5 text-sm text-destructive">
            <CircleAlert className="size-4" /> Spent more than was set aside
          </p>
        )}
        <div className="grid grid-cols-2 gap-2 text-sm">
          <div>
            <div className="text-xs text-muted-foreground">This month in</div>
            <div className="font-medium tabular-nums">
              {thisMonth?.contributedCents ? `+${formatCents(thisMonth.contributedCents)}` : formatCents(0)}
            </div>
          </div>
          <div>
            <div className="text-xs text-muted-foreground">This month out</div>
            <div className="font-medium tabular-nums">
              {thisMonth?.spentCents ? `−${formatCents(thisMonth.spentCents)}` : formatCents(0)}
            </div>
          </div>
        </div>
        {fund.projectedCents !== fund.balanceCents && (
          <p className="text-xs text-muted-foreground">
            {formatCents(fund.projectedCents)} once this plan’s remaining paydays come in.
          </p>
        )}
        {!compact && (
          <p className="text-xs text-muted-foreground">
            Started with {formatCents(fund.openingCents)}
            {fund.openingDate
              ? ` on ${formatDate(fund.openingDate, { month: 'short', day: 'numeric', year: 'numeric' })}`
              : ''}
            .
          </p>
        )}
        {recent.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="h-8 pl-0">Month</TableHead>
                <TableHead className="h-8 text-right">In</TableHead>
                <TableHead className="h-8 text-right">Out</TableHead>
                <TableHead className="h-8 pr-0 text-right">Balance</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {recent.map((m) => (
                <TableRow key={m.month}>
                  <TableCell className="py-1.5 pl-0">{formatMonth(m.month, true)}</TableCell>
                  <TableCell className="py-1.5 text-right tabular-nums">{formatCents(m.contributedCents)}</TableCell>
                  <TableCell className="py-1.5 text-right tabular-nums">{formatCents(m.spentCents)}</TableCell>
                  <TableCell className="py-1.5 pr-0 text-right font-medium tabular-nums">
                    {formatCents(m.endBalanceCents)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  )
}
