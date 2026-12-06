import { CalendarCheck, CircleAlert, Pencil, PiggyBank, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router'

import { EmptyState } from '@/components/empty-state'
import { Meter } from '@/components/meter'
import { PageHeader } from '@/components/page-header'
import { SearchInput } from '@/components/search-input'
import { StatTile } from '@/components/stat-tile'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { incomeHooks } from '@/features/income/api'
import { useMonths } from '@/features/plan/api'
import { categoryHooks, payeeHooks } from '@/features/payees/api'
import { PayeeDialog } from '@/features/payees/payee-dialog'
import { matchesSearch, parseSearch } from '@/lib/search'
import { cn } from '@/lib/utils'
import { addDays, currentMonth, formatDate, formatMonth, monthEnd, todayISO, type ISODate } from '@shared/dates'
import { formatCents, sumCents } from '@shared/money'
import { payDatesBetween } from '@shared/paydays'
import { goalPace, nextDueDate } from '@shared/planning'
import type { Fund, IncomeSource, Payee } from '@shared/types'

import { useFunds } from './api'

/** /funds — money set aside that carries from month to month. */
export function FundsPage() {
  const { data: funds = [], isLoading } = useFunds()
  const { data: payees = [] } = payeeHooks.useList()
  const { data: categories = [] } = categoryHooks.useList()
  const { data: incomeSources = [] } = incomeHooks.useList()
  const { data: months = [] } = useMonths()
  // Paydays through the end of the last started month already have a plan.
  const plannedThrough = months.length ? monthEnd(months.map((m) => m.id).sort().at(-1)!) : null
  const [editing, setEditing] = useState<Payee>()
  const [filter, setFilter] = useState('')
  const query = useMemo(() => parseSearch(filter), [filter])
  const categoryName = useMemo(() => new Map(categories.map((c) => [c.id, c.name])), [categories])
  const active = funds.filter((f) => !f.archived)
  const shown = query
    ? active.filter((f) =>
        matchesSearch(query, [f.name, categoryName.get(f.categoryId)], [f.balanceCents, f.projectedCents]),
      )
    : active

  return (
    <div className="space-y-5">
      <PageHeader
        title="Sinking Funds"
        description="What you plan for a fund each payday is set aside; what you spend from it comes out. The balance carries month to month."
      />
      {isLoading ? (
        <Skeleton className="h-64 rounded-xl" />
      ) : active.length === 0 ? (
        <EmptyState
          icon={PiggyBank}
          title="No sinking funds yet"
          description="Edit a payee like Christmas, Vacation or Car Repairs and turn on “Sinking fund” to track its balance here."
          action={
            <Button asChild>
              <Link to="/payees">Go to Payees</Link>
            </Button>
          }
        />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <StatTile label="Total in funds" value={formatCents(sumCents(active.map((f) => f.balanceCents)))} sub={`${active.length} funds`} />
            <StatTile
              label="Set aside so far"
              value={formatCents(sumCents(active.map((f) => f.contributedCents)))}
              sub="Since each fund's starting balance"
            />
            <StatTile
              label="By end of plan"
              value={formatCents(sumCents(active.map((f) => f.projectedCents)))}
              sub="Including paydays still to come"
            />
          </div>
          <SearchInput value={filter} onChange={setFilter} placeholder="Search fund or balance…" label="Search sinking funds" />
          {shown.length === 0 ? (
            <EmptyState icon={Search} title="No matches" description={`No sinking funds match “${filter.trim()}”.`} />
          ) : (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {shown.map((fund) => (
                <FundCard
                  key={fund.payeeId}
                  fund={fund}
                  payee={payees.find((p) => p.id === fund.payeeId)}
                  incomeSources={incomeSources}
                  plannedThrough={plannedThrough}
                  onEdit={() => setEditing(payees.find((p) => p.id === fund.payeeId))}
                />
              ))}
            </div>
          )}
        </>
      )}
      <PayeeDialog open={!!editing} onOpenChange={(o) => !o && setEditing(undefined)} payee={editing} />
    </div>
  )
}

/** Every date any active paycheck lands between two dates (inclusive), once each. */
function payDates(sources: IncomeSource[], from: ISODate, to: ISODate) {
  return [...new Set(sources.filter((s) => s.active).flatMap((s) => payDatesBetween(s, from, to)))]
}

function FundCard({
  fund,
  payee,
  incomeSources,
  plannedThrough,
  onEdit,
}: {
  fund: Fund
  payee?: Payee
  incomeSources: IncomeSource[]
  /** Last day of the last started month. */
  plannedThrough: ISODate | null
  onEdit: () => void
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
  const paceFrom = addDays([today, plannedThrough, fund.openingDate].filter((d): d is ISODate => !!d).sort().at(-1)!, 1)
  const pace =
    stillToPlan > 0
      ? goalPace(
          { goalCents: goal!, goalDate: due, balanceCents: fund.projectedCents },
          (a, b) => payDates(incomeSources, a, b),
          paceFrom,
        )
      : null
  const thisMonth = fund.months.find((m) => m.month === currentMonth())
  const recent = [...fund.months].reverse().slice(0, 6)
  const negative = fund.balanceCents < 0

  return (
    <Card className="gap-4">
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
              {formatCents(goal!)} by {formatDate(due!, { month: 'short', day: 'numeric', year: 'numeric' })}.{' '}
              {fund.balanceCents > 0 ? `${formatCents(fund.balanceCents)} is left and counts toward your next goal.` : 'Set your next goal to keep saving.'}
            </p>
            <Button size="sm" variant="outline" onClick={onEdit}>
              Set next goal
            </Button>
          </div>
        ) : goal && (
          <div className="space-y-1.5">
            <Meter value={Math.max(0, fund.balanceCents)} max={goal} />
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>
                {fund.balanceCents >= goal ? 'Fully saved' : `${formatCents(Math.max(0, goal - fund.balanceCents))} to go`} of{' '}
                {formatCents(goal)}
              </span>
              {due && (
                <span>
                  {savingsGoal ? 'by' : 'due'} {formatDate(due, { month: 'short', day: 'numeric', year: 'numeric' })}
                </span>
              )}
            </div>
            {pace ? (
              <p className="text-xs text-muted-foreground">
                {fund.projectedCents > fund.balanceCents ? 'After what’s planned, about' : 'About'}{' '}
                {formatCents(pace.perPaydayCents)} a paycheck gets you there ({pace.paydays} paydays left).
              </p>
            ) : stillToPlan > 0 && due ? (
              <p className="text-xs text-muted-foreground">{formatCents(stillToPlan)} more to plan before the date.</p>
            ) : null}
          </div>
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
        <p className="text-xs text-muted-foreground">
          Started with {formatCents(fund.openingCents)}
          {fund.openingDate ? ` on ${formatDate(fund.openingDate, { month: 'short', day: 'numeric', year: 'numeric' })}` : ''}.
        </p>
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
                  <TableCell className="py-1.5 pr-0 text-right font-medium tabular-nums">{formatCents(m.endBalanceCents)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  )
}
