import { useQuery } from '@tanstack/react-query'
import { ArrowRight, CalendarPlus, CircleCheck, Circle } from 'lucide-react'
import { useMemo } from 'react'
import { Link } from 'react-router'

import { Meter } from '@/components/meter'
import { PageHeader } from '@/components/page-header'
import { StatTile } from '@/components/stat-tile'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { accountHooks } from '@/features/accounts/api'
import { incomeHooks } from '@/features/income/api'
import { payeeHooks } from '@/features/payees/api'
import { usePlan } from '@/features/plan/api'
import { LeftBadge } from '@/features/plan/left-badge'
import { StartMonth } from '@/features/plan/start-month'
import { useTransactions } from '@/features/transactions/api'
import { api } from '@/lib/api'
import { qk } from '@/lib/query-keys'
import { cn } from '@/lib/utils'
import { currentMonth, formatDate, formatMonth, todayISO } from '@shared/dates'
import { formatCents } from '@shared/money'
import { allocationActual, summarizeActuals, summarizePlan } from '@shared/planning'
import { overBudget } from '@shared/results'
import type { MonthPlan, MonthTrend } from '@shared/types'

import { TrendCharts } from './trend-charts'

export function DashboardPage() {
  const month = currentMonth()
  const { data: plan, isLoading } = usePlan(month)
  const { data: trends = [] } = useQuery({ queryKey: qk.trends, queryFn: () => api.get<MonthTrend[]>('/trends') })

  return (
    <div className="space-y-5">
      <PageHeader title="Dashboard" description={formatMonth(month)} />
      <SetupChecklist />
      {isLoading ? (
        <Skeleton className="h-80 rounded-xl" />
      ) : plan ? (
        <MonthAtAGlance plan={plan} />
      ) : (
        <StartMonth month={month} />
      )}
      {trends.length > 1 && <TrendCharts trends={trends} />}
    </div>
  )
}

/** Shown until the basics exist, so a fresh install has an obvious path. */
function SetupChecklist() {
  const { data: accounts } = accountHooks.useList()
  const { data: payees } = payeeHooks.useList()
  const { data: income } = incomeHooks.useList()
  if (!accounts || !payees || !income) return null
  const steps = [
    { done: income.length > 0, label: 'Add your paychecks and how often they come', to: '/income' },
    { done: accounts.length > 0, label: 'Add the accounts and cards you pay bills from', to: '/accounts' },
    { done: payees.length > 0, label: 'Add payees (bills and spending categories)', to: '/payees' },
  ]
  if (steps.every((s) => s.done)) return null
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Get set up</CardTitle>
        <CardDescription>
          Or bring everything in from your spreadsheet on the{' '}
          <Link to="/import?tab=spreadsheet" className="underline underline-offset-4">
            Import
          </Link>{' '}
          page.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="space-y-2">
          {steps.map((s) => (
            <li key={s.to}>
              <Link to={s.to} className="group flex items-center gap-3 text-sm">
                {s.done ? <CircleCheck className="size-4 text-success" /> : <Circle className="size-4 text-muted-foreground" />}
                <span className={cn(s.done && 'text-muted-foreground line-through')}>{s.label}</span>
                {!s.done && <ArrowRight className="size-4 opacity-0 transition-opacity group-hover:opacity-100" />}
              </Link>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  )
}

function MonthAtAGlance({ plan }: { plan: MonthPlan }) {
  const summary = useMemo(() => summarizePlan(plan), [plan])
  const actuals = useMemo(() => summarizeActuals(plan), [plan])
  const over = useMemo(() => overBudget(plan), [plan])
  const { data: recent = [] } = useTransactions({ month: plan.month.id })
  const payeeName = new Map(plan.payees.map((p) => [p.id, p.name]))

  // The payday we're living on: latest on/before today, else the first one.
  const today = todayISO()
  const current = [...plan.paydays].reverse().find((p) => p.date <= today) ?? plan.paydays[0]
  const next = plan.paydays.find((p) => p.date > (current?.date ?? today))
  const upcoming = plan.paydays.filter((p) => p.date > today)

  if (!current) {
    return (
      <Card>
        <CardContent className="flex items-center justify-between gap-4 py-6">
          <span className="text-sm text-muted-foreground">This month has no paydays yet.</span>
          <Button asChild variant="outline">
            <Link to={`/budget/${plan.month.id}`}>
              <CalendarPlus /> Add one on the Weekly Plan
            </Link>
          </Button>
        </CardContent>
      </Card>
    )
  }

  const lines = plan.allocations
    .filter((a) => a.paydayId === current.id && (a.plannedCents || allocationActual(a) !== null))
    .map((a) => ({ ...a, actual: allocationActual(a) }))
    .sort((a, b) => b.plannedCents - a.plannedCents)
  const plannedHere = lines.reduce((s, l) => s + l.plannedCents, 0)
  const spentHere = lines.reduce((s, l) => s + (l.actual ?? 0), 0)
  const leftToSpend = plannedHere - spentHere
  const zeroed = [...summary.paydays.values()].filter((p) => p.leftCents === 0).length

  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-[2fr_3fr]">
        <Card>
          <CardHeader>
            <CardDescription>Left to spend this payday</CardDescription>
            <CardTitle className={cn('text-5xl font-semibold tracking-tight', leftToSpend < 0 && 'text-destructive')}>
              {formatCents(leftToSpend)}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <Meter value={spentHere} max={plannedHere} />
            <p className="text-sm text-muted-foreground">
              {formatCents(spentHere)} spent of {formatCents(plannedHere)} planned from{' '}
              <span className="font-medium text-foreground">{formatDate(current.date)}</span>
              {next && <> · next payday {formatDate(next.date)}</>}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <LeftBadge cents={summary.paydays.get(current.id)?.leftCents ?? 0} />
              <span className="text-xs text-muted-foreground">to assign on this payday</span>
            </div>
            <Button asChild size="sm" variant="outline">
              <Link to={`/budget/${plan.month.id}?view=actual`}>
                Enter actuals <ArrowRight />
              </Link>
            </Button>
          </CardContent>
        </Card>

        <Card className="gap-0 py-0">
          <CardHeader className="border-b py-4">
            <CardTitle className="text-base">This payday’s plan</CardTitle>
            <CardAction>
              <Button asChild variant="ghost" size="sm">
                <Link to={`/budget/${plan.month.id}`}>Open plan</Link>
              </Button>
            </CardAction>
          </CardHeader>
          <ul className="max-h-72 divide-y overflow-y-auto">
            {lines.length === 0 && <li className="px-6 py-4 text-sm text-muted-foreground">Nothing planned on this payday.</li>}
            {lines.map((l) => (
              <li key={l.payeeId} className="grid grid-cols-[1fr_auto_6rem] items-center gap-4 px-6 py-2 text-sm">
                <span className="truncate">{payeeName.get(l.payeeId)}</span>
                <span className="text-right text-muted-foreground tabular-nums">
                  {l.actual === null ? '—' : formatCents(l.actual)} / {formatCents(l.plannedCents)}
                </span>
                {l.actual === null ? <span /> : <Meter value={l.actual} max={l.plannedCents} />}
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile
          label="Left to assign this month"
          value={formatCents(summary.month.leftCents)}
          sub={`${zeroed} of ${plan.paydays.length} paydays zeroed`}
        />
        <StatTile
          label="Spent this month"
          value={formatCents(actuals.month.spentCents)}
          sub={`of ${formatCents(summary.month.plannedCents)} planned`}
        />
        <StatTile
          label="Net so far"
          value={formatCents(actuals.month.netCents)}
          sub="Pay received minus spent"
          valueClassName={actuals.month.netCents < 0 ? 'text-destructive' : undefined}
        />
        <StatTile
          label="Over plan"
          value={over.length ? `${over.length} payee${over.length === 1 ? '' : 's'}` : 'None'}
          sub={over[0] ? `Most: ${payeeName.get(over[0].payeeId)} (${formatCents(-over[0].differenceCents)})` : 'Nice work'}
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Coming up</CardTitle>
            <CardDescription>The rest of {formatMonth(plan.month.id)}</CardDescription>
          </CardHeader>
          <CardContent>
            {upcoming.length === 0 ? (
              <p className="text-sm text-muted-foreground">No more paydays this month.</p>
            ) : (
              <ul className="space-y-3">
                {upcoming.map((p) => {
                  const s = summary.paydays.get(p.id)
                  const biggest = plan.allocations
                    .filter((a) => a.paydayId === p.id && a.plannedCents > 0)
                    .sort((a, b) => b.plannedCents - a.plannedCents)
                    .slice(0, 3)
                  return (
                    <li key={p.id} className="flex items-start justify-between gap-3 text-sm">
                      <div>
                        <div className="font-medium">
                          {formatDate(p.date)} · {formatCents(s?.incomeCents ?? 0)}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {biggest.map((a) => `${payeeName.get(a.payeeId)} ${formatCents(a.plannedCents)}`).join(' · ') ||
                            'Nothing planned yet'}
                        </div>
                      </div>
                      <LeftBadge cents={s?.leftCents ?? 0} />
                    </li>
                  )
                })}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Recent transactions</CardTitle>
            <CardAction>
              <Button asChild variant="ghost" size="sm">
                <Link to={`/transactions/${plan.month.id}`}>See all</Link>
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent>
            {recent.length === 0 ? (
              <p className="text-sm text-muted-foreground">None this month yet.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {recent.slice(0, 6).map((t) => (
                  <li key={t.id} className="flex items-center justify-between gap-3">
                    <span className="truncate">
                      {payeeName.get(t.payeeId)}
                      {t.memo && <span className="text-muted-foreground"> · {t.memo}</span>}
                    </span>
                    <span className="shrink-0 tabular-nums">
                      <span className="mr-3 text-xs text-muted-foreground">{formatDate(t.date, { month: 'short', day: 'numeric' })}</span>
                      {formatCents(t.amountCents)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
