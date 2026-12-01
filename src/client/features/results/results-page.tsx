import { BarChart3, ChevronRight, CircleAlert } from 'lucide-react'
import { Fragment, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'

import { EmptyState } from '@/components/empty-state'
import { Meter } from '@/components/meter'
import { PageHeader } from '@/components/page-header'
import { StatTile } from '@/components/stat-tile'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { accountHooks } from '@/features/accounts/api'
import { usePlan } from '@/features/plan/api'
import { MonthSwitcher } from '@/features/plan/month-switcher'
import { useTransactions } from '@/features/transactions/api'
import { cn } from '@/lib/utils'
import { currentMonth, formatDate, formatMonth, YEAR_MONTH_RE, type YearMonth } from '@shared/dates'
import { formatCents } from '@shared/money'
import { summarizeActuals, summarizePlan } from '@shared/planning'
import { accountResults, categoryResults, overBudget, type PayeeResult } from '@shared/results'
import type { MonthPlan } from '@shared/types'

import { UnplannedCard } from './unplanned-card'

/** /results/:month — how the month came out, plan vs actual. */
export function ResultsPage() {
  const params = useParams()
  const navigate = useNavigate()
  const month: YearMonth = params.month && YEAR_MONTH_RE.test(params.month) ? params.month : currentMonth()
  const { data: plan, isLoading } = usePlan(month)

  return (
    <div className="space-y-5">
      <PageHeader
        title="Results"
        description="How the month came out. Differences only count what you’ve entered actuals for."
        actions={<MonthSwitcher month={month} onChange={(ym) => navigate(`/results/${ym}`)} />}
      />
      {isLoading ? (
        <Skeleton className="h-96 rounded-xl" />
      ) : plan ? (
        <Results plan={plan} />
      ) : (
        <EmptyState
          icon={BarChart3}
          title={`${formatMonth(month)} hasn’t been started`}
          description="Results show up once a month has a plan and some actuals."
          action={
            <Button asChild>
              <Link to={`/budget/${month}`}>Go to Weekly Plan</Link>
            </Button>
          }
        />
      )}
    </div>
  )
}

function Diff({ cents, entered }: { cents: number; entered: boolean }) {
  if (!entered) return <span className="text-muted-foreground">—</span>
  if (cents === 0) return <span className="text-muted-foreground">on plan</span>
  return (
    <span className={cn('font-medium', cents < 0 ? 'text-destructive' : 'text-success')}>
      {cents < 0 ? `${formatCents(-cents)} over` : `${formatCents(cents)} under`}
    </span>
  )
}

function Results({ plan }: { plan: MonthPlan }) {
  const { data: transactions = [] } = useTransactions({ month: plan.month.id })
  const { data: accounts = [] } = accountHooks.useList()
  const summary = useMemo(() => summarizePlan(plan), [plan])
  const actuals = useMemo(() => summarizeActuals(plan), [plan])
  const categories = useMemo(() => categoryResults(plan), [plan])
  const over = useMemo(() => overBudget(plan), [plan])
  const byAccount = useMemo(() => accountResults(plan, transactions), [plan, transactions])
  const [open, setOpen] = useState<Set<number>>(new Set())

  const payeeName = new Map(plan.payees.map((p) => [p.id, p.name]))
  const categoryName = new Map(plan.categories.map((c) => [c.id, c.name]))
  const accountName = new Map(accounts.map((a) => [a.id, a.name]))
  const m = actuals.month
  const anyActuals = actuals.payeeActual.size > 0

  const toggle = (id: number) =>
    setOpen((s) => {
      const next = new Set(s)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const payeeRow = (p: PayeeResult, nested = false) => (
    <TableRow key={p.payeeId} className={nested ? 'bg-muted/30' : undefined}>
      <TableCell className={cn(nested ? 'pl-11' : 'pl-4')}>{payeeName.get(p.payeeId)}</TableCell>
      <TableCell className="text-right tabular-nums">{formatCents(p.plannedCents)}</TableCell>
      <TableCell className="text-right tabular-nums">{p.actualCents === null ? '—' : formatCents(p.actualCents)}</TableCell>
      <TableCell className="text-right tabular-nums">
        <Diff cents={p.differenceCents} entered={p.actualCents !== null} />
      </TableCell>
      <TableCell className="w-40 pr-4">
        {p.actualCents !== null && <Meter value={p.actualCents} max={p.plannedCents} over={p.differenceCents < 0} />}
      </TableCell>
    </TableRow>
  )

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label="Pay received" value={formatCents(m.receivedCents)} sub={`of ${formatCents(m.expectedIncomeCents)} expected`} />
        <StatTile label="Spent" value={formatCents(m.spentCents)} sub={`of ${formatCents(summary.month.plannedCents)} planned`} />
        <StatTile
          label="Net"
          value={formatCents(m.netCents)}
          sub="Pay received minus spent"
          valueClassName={m.netCents < 0 ? 'text-destructive' : undefined}
        />
        <StatTile
          label="vs. plan"
          value={anyActuals ? <Diff cents={m.varianceCents} entered /> : '—'}
          sub={over.length ? `${over.length} payee${over.length === 1 ? '' : 's'} over plan` : 'Nothing over plan'}
        />
      </div>

      <Card className="gap-0 py-0">
        <CardHeader className="border-b py-4">
          <CardTitle className="text-base">By category</CardTitle>
          <CardDescription>Click a category to see its payees.</CardDescription>
        </CardHeader>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">Category</TableHead>
              <TableHead className="text-right">Planned</TableHead>
              <TableHead className="text-right">Actual</TableHead>
              <TableHead className="text-right">Difference</TableHead>
              <TableHead className="w-40 pr-4">
                <span className="sr-only">Progress</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {categories.map((c) => {
              const isOpen = open.has(c.categoryId)
              return (
                <Fragment key={c.categoryId}>
                  <TableRow className="cursor-pointer" onClick={() => toggle(c.categoryId)}>
                    <TableCell className="pl-4 font-medium">
                      <button
                        type="button"
                        className="flex items-center gap-1.5"
                        aria-expanded={isOpen}
                        onClick={(e) => {
                          e.stopPropagation()
                          toggle(c.categoryId)
                        }}
                      >
                        <ChevronRight className={cn('size-4 text-muted-foreground transition-transform', isOpen && 'rotate-90')} />
                        {categoryName.get(c.categoryId)}
                      </button>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatCents(c.plannedCents)}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {c.actualCents === null ? '—' : formatCents(c.actualCents)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      <Diff cents={c.differenceCents} entered={c.actualCents !== null} />
                    </TableCell>
                    <TableCell className="w-40 pr-4">
                      {c.actualCents !== null && <Meter value={c.actualCents} max={c.plannedCents} over={c.differenceCents < 0} />}
                    </TableCell>
                  </TableRow>
                  {isOpen && c.payees.map((p) => payeeRow(p, true))}
                </Fragment>
              )
            })}
          </TableBody>
        </Table>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="gap-0 py-0">
          <CardHeader className="border-b py-4">
            <CardTitle className="text-base">By payday</CardTitle>
          </CardHeader>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Payday</TableHead>
                <TableHead className="text-right">Income</TableHead>
                <TableHead className="text-right">Spent</TableHead>
                <TableHead className="pr-4 text-right">vs. plan</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {plan.paydays.map((p) => {
                const a = actuals.paydays.get(p.id)
                const s = summary.paydays.get(p.id)
                return (
                  <TableRow key={p.id}>
                    <TableCell className="pl-4">{formatDate(p.date)}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {a?.receivedCents !== null && a?.receivedCents !== undefined ? (
                        formatCents(a.receivedCents)
                      ) : (
                        <span className="text-muted-foreground">{formatCents(s?.incomeCents ?? 0)} exp.</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{a?.enteredCount ? formatCents(a.spentCents) : '—'}</TableCell>
                    <TableCell className="pr-4 text-right tabular-nums">
                      <Diff cents={a?.varianceCents ?? 0} entered={!!a?.enteredCount} />
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </Card>

        <Card className="gap-0 py-0">
          <CardHeader className="border-b py-4">
            <CardTitle className="text-base">By account</CardTitle>
            <CardDescription>Transactions count toward the account they were paid from.</CardDescription>
          </CardHeader>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Account</TableHead>
                <TableHead className="text-right">Planned</TableHead>
                <TableHead className="pr-4 text-right">Actual</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {byAccount.map((r) => (
                <TableRow key={r.accountId ?? 'none'}>
                  <TableCell className="pl-4">
                    {r.accountId === null ? (
                      <span className="text-muted-foreground">No account</span>
                    ) : (
                      accountName.get(r.accountId)
                    )}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{formatCents(r.plannedCents)}</TableCell>
                  <TableCell className="pr-4 text-right tabular-nums">{formatCents(r.actualCents)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      </div>

      <UnplannedCard plan={plan} transactions={transactions} />

      {over.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <CircleAlert className="size-4 text-destructive" /> Over plan
            </CardTitle>
            <CardDescription>Worth a look when you plan next month.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="divide-y text-sm">
              {over.map((p) => (
                <li key={p.payeeId} className="flex items-center justify-between py-2">
                  <span>{payeeName.get(p.payeeId)}</span>
                  <span className="tabular-nums">
                    {formatCents(p.actualCents ?? 0)} <span className="text-muted-foreground">vs {formatCents(p.plannedCents)} ·</span>{' '}
                    <Diff cents={p.differenceCents} entered />
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
