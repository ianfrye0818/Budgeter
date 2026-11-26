import { CalendarCheck, CircleAlert, CreditCard, MoreHorizontal, Pencil, Plus, RefreshCcw, Trash2, Undo2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Area, AreaChart, CartesianGrid, XAxis, YAxis, type TooltipContentProps } from 'recharts'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { EmptyState } from '@/components/empty-state'
import { Meter } from '@/components/meter'
import { MoneyInput } from '@/components/money-input'
import { PageHeader } from '@/components/page-header'
import { StatTile } from '@/components/stat-tile'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ChartContainer, ChartTooltip, type ChartConfig } from '@/components/ui/chart'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { payeeHooks } from '@/features/payees/api'
import { addMonths, currentMonth, formatDate, formatMonth, todayISO } from '@shared/dates'
import { projectSnowball } from '@shared/debts'
import { formatCents, sumCents } from '@shared/money'
import type { Debt } from '@shared/types'

import { debtHooks, useSetSetting, useSettings } from './api'
import { DebtDialog, SnapshotDialog } from './debt-dialogs'

const EXTRA_KEY = 'snowball.extraCents'

/** /debts — pay off debts smallest balance first. */
export function DebtsPage() {
  const { data: debts = [], isLoading } = debtHooks.useList()
  const { data: settings } = useSettings()
  const setSetting = useSetSetting()
  const [dialog, setDialog] = useState<{ open: boolean; debt?: Debt }>({ open: false })

  const extra = Number(settings?.[EXTRA_KEY] ?? 0)
  const active = debts.filter((d) => !d.paidOffDate && !d.archived)
  const paidOff = debts.filter((d) => d.paidOffDate)

  // Start the projection next month: this month's payments are already in the plan.
  const projection = useMemo(
    () =>
      projectSnowball(
        active.map((d) => ({ id: d.id, balanceCents: d.balanceCents, minPaymentCents: d.minPaymentCents, aprBps: d.aprBps })),
        extra,
        addMonths(currentMonth(), 1),
      ),
    [active, extra],
  )
  const ordered = [...active].sort((a, b) => projection.order.indexOf(a.id) - projection.order.indexOf(b.id))
  const totalDebt = sumCents(active.map((d) => d.balanceCents))
  const minimums = sumCents(active.map((d) => d.minPaymentCents))

  const addButton = (
    <Button onClick={() => setDialog({ open: true })}>
      <Plus /> Add debt
    </Button>
  )

  return (
    <div className="space-y-5">
      <PageHeader
        title="Debt Snowball"
        description="Pay the minimum on everything, put every extra dollar on the smallest balance, then roll its payment into the next."
        actions={addButton}
      />

      {isLoading ? (
        <Skeleton className="h-80 rounded-xl" />
      ) : debts.length === 0 ? (
        <EmptyState
          icon={CreditCard}
          title="No debts yet"
          description="Add each card or loan with its payoff balance and minimum payment."
          action={addButton}
        />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatTile label="Total debt" value={formatCents(totalDebt)} sub={`${active.length} debts`} />
            <StatTile label="Minimum payments" value={formatCents(minimums)} sub="per month" />
            <StatTile
              label="Debt-free"
              value={projection.debtFreeMonth ? formatMonth(projection.debtFreeMonth) : active.length ? 'Not on track' : 'Now!'}
              sub={
                projection.debtFreeMonth
                  ? `${projection.timeline.length} month${projection.timeline.length === 1 ? '' : 's'} at ${formatCents(minimums + extra)}/mo`
                  : active.length
                    ? 'Payments don’t cover interest'
                    : 'Nothing left to pay'
              }
            />
            <StatTile label="Interest along the way" value={formatCents(projection.totalInterestCents)} sub="Projected, from APRs entered" />
          </div>

          <Card>
            <CardContent className="flex flex-wrap items-end gap-4">
              <div className="grid gap-2">
                <Label htmlFor="snowball-extra">Extra toward debt each month</Label>
                <MoneyInput
                  id="snowball-extra"
                  commitOnBlur
                  className="w-40"
                  value={extra || null}
                  placeholder="0"
                  onChange={(cents) => setSetting.mutate({ key: EXTRA_KEY, value: String(cents ?? 0) })}
                />
              </div>
              <p className="max-w-xl text-sm text-muted-foreground">
                On top of the minimums. The snowball sends it to the smallest balance first. Press Enter to update the
                projection.
              </p>
            </CardContent>
          </Card>

          {ordered.length > 0 && (
            <Card className="gap-0 py-0">
              <CardHeader className="border-b py-4">
                <CardTitle className="text-base">Snowball order</CardTitle>
                <CardDescription>Smallest balance first. Balances drop as you pay the linked payee.</CardDescription>
              </CardHeader>
              <ul className="divide-y">
                {ordered.map((d, i) => (
                  <DebtRow key={d.id} debt={d} rank={i + 1} payoff={projection.payoff.get(d.id) ?? null} onEdit={() => setDialog({ open: true, debt: d })} />
                ))}
              </ul>
            </Card>
          )}

          {projection.timeline.length > 1 && <ProjectionChart timeline={projection.timeline} />}

          {paidOff.length > 0 && (
            <Card className="gap-0 py-0">
              <CardHeader className="border-b py-4">
                <CardTitle className="flex items-center gap-2 text-base">
                  <CalendarCheck className="size-4 text-success" /> Paid off
                </CardTitle>
              </CardHeader>
              <ul className="divide-y">
                {paidOff.map((d) => (
                  <DebtRow key={d.id} debt={d} payoff={null} onEdit={() => setDialog({ open: true, debt: d })} />
                ))}
              </ul>
            </Card>
          )}
        </>
      )}

      <DebtDialog open={dialog.open} onOpenChange={(open) => setDialog((s) => ({ ...s, open }))} debt={dialog.debt} />
    </div>
  )
}

function DebtRow({ debt, rank, payoff, onEdit }: { debt: Debt; rank?: number; payoff: string | null; onEdit: () => void }) {
  const update = debtHooks.useUpdate()
  const remove = debtHooks.useRemove()
  const { data: payees = [] } = payeeHooks.useList()
  const [snapshotOpen, setSnapshotOpen] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const paidDown = Math.max(0, debt.startingBalanceCents - debt.balanceCents)
  const payee = payees.find((p) => p.id === debt.payeeId)

  return (
    <li className="grid gap-3 px-6 py-4 sm:grid-cols-[2rem_1fr_10rem_12rem_auto] sm:items-center">
      <span className="hidden text-sm font-semibold text-muted-foreground sm:block">{rank ? `#${rank}` : ''}</span>
      <div className="min-w-0">
        <div className="flex items-center gap-2 font-medium">
          {debt.name}
          {debt.paidOffDate && (
            <Badge variant="secondary">Paid off {formatDate(debt.paidOffDate, { month: 'short', year: 'numeric' })}</Badge>
          )}
        </div>
        <div className="text-xs text-muted-foreground">
          {[
            `${formatCents(debt.minPaymentCents)}/mo min`,
            debt.aprBps != null && `${(debt.aprBps / 100).toFixed(2)}% APR`,
            payee ? `paid via ${payee.name}` : 'not linked to a payee',
          ]
            .filter(Boolean)
            .join(' · ')}
        </div>
      </div>
      <div className="sm:text-right">
        <div className="text-lg font-semibold">{formatCents(debt.balanceCents)}</div>
        <div className="text-xs text-muted-foreground">
          {debt.balanceAsOf
            ? `${formatDate(debt.balanceAsOf, { month: 'short', day: 'numeric' })} balance${debt.paidSinceCents ? ` − ${formatCents(debt.paidSinceCents)} paid` : ''}`
            : 'No balance yet'}
        </div>
      </div>
      <div className="space-y-1.5">
        <Meter value={paidDown} max={debt.startingBalanceCents || 1} />
        <div className="flex justify-between text-xs text-muted-foreground">
          <span>{formatCents(paidDown, { whole: true })} paid down</span>
          {!debt.paidOffDate && (
            <span className="flex items-center gap-1">
              {payoff ? (
                `Gone ${formatMonth(payoff, true)}`
              ) : (
                <>
                  <CircleAlert className="size-3 text-destructive" /> Never at this rate
                </>
              )}
            </span>
          )}
        </div>
      </div>
      <div className="flex justify-end gap-1">
        {!debt.paidOffDate && (
          <Button variant="outline" size="sm" onClick={() => setSnapshotOpen(true)}>
            <RefreshCcw /> Update balance
          </Button>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${debt.name}`}>
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={onEdit}>
              <Pencil /> Edit
            </DropdownMenuItem>
            {debt.paidOffDate ? (
              <DropdownMenuItem onClick={() => update.mutate({ id: debt.id, paidOffDate: null })}>
                <Undo2 /> Not paid off yet
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem onClick={() => update.mutate({ id: debt.id, paidOffDate: todayISO() })}>
                <CalendarCheck /> Mark paid off
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onClick={() => setConfirmDelete(true)}>
              <Trash2 /> Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <SnapshotDialog debt={snapshotOpen ? debt : undefined} onOpenChange={setSnapshotOpen} />
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`Delete ${debt.name}?`}
        description="Its balance history is removed. Payments in your budget are not affected."
        onConfirm={() => remove.mutate(debt.id)}
      />
    </li>
  )
}

const chartConfig = { balance: { label: 'Total debt', color: 'var(--chart-1)' } } satisfies ChartConfig

function ProjectionTooltip({ active, payload }: Partial<TooltipContentProps<number, string>>) {
  if (!active || !payload?.length) return null
  const row = payload[0].payload as { month: string; balance: number }
  return (
    <div className="rounded-lg border bg-popover px-3 py-2 text-xs shadow-md">
      <div className="font-medium">{formatMonth(row.month)}</div>
      <div className="text-muted-foreground">
        Total debt <span className="ml-2 font-medium text-foreground tabular-nums">{formatCents(Math.round(row.balance * 100))}</span>
      </div>
    </div>
  )
}

/** Total debt over time under the snowball. Single series: the title names it, no legend. */
function ProjectionChart({ timeline }: { timeline: { month: string; balanceCents: number }[] }) {
  const [view, setView] = useState<'chart' | 'table'>('chart')
  const data = timeline.map((t) => ({ month: t.month, label: formatMonth(t.month, true), balance: t.balanceCents / 100 }))
  const axis = { tickLine: false, axisLine: false, tick: { fill: 'var(--chart-axis)', fontSize: 12 } } as const

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Total debt, month by month</CardTitle>
        <CardDescription>If you stick with the minimums plus your extra amount.</CardDescription>
        <CardAction>
          <ToggleGroup type="single" size="sm" variant="outline" value={view} onValueChange={(v) => v && setView(v as 'chart' | 'table')}>
            <ToggleGroupItem value="chart" className="px-3">
              Chart
            </ToggleGroupItem>
            <ToggleGroupItem value="table" className="px-3">
              Table
            </ToggleGroupItem>
          </ToggleGroup>
        </CardAction>
      </CardHeader>
      <CardContent>
        {view === 'chart' ? (
          <ChartContainer config={chartConfig} className="aspect-auto h-56 w-full">
            <AreaChart data={data} margin={{ left: 4, right: 32, top: 8 }}>
              <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
              <XAxis dataKey="label" {...axis} axisLine={{ stroke: 'var(--chart-grid)' }} minTickGap={24} />
              <YAxis width={56} {...axis} tickFormatter={(v: number) => (v >= 1000 ? `$${Math.round(v / 1000)}K` : `$${v}`)} />
              <ChartTooltip cursor={{ stroke: 'var(--chart-axis)' }} content={<ProjectionTooltip />} />
              <Area
                dataKey="balance"
                type="monotone"
                stroke="var(--color-balance)"
                strokeWidth={2}
                fill="var(--color-balance)"
                fillOpacity={0.1}
                activeDot={{ r: 4, strokeWidth: 2, stroke: 'var(--card)' }}
              />
            </AreaChart>
          </ChartContainer>
        ) : (
          <div className="max-h-72 overflow-y-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Month</TableHead>
                  <TableHead className="text-right">Total debt after payments</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {timeline.map((t) => (
                  <TableRow key={t.month}>
                    <TableCell>{formatMonth(t.month)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatCents(t.balanceCents)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
