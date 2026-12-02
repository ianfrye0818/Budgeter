import { Card, CardContent } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import { formatCents } from '@shared/money'
import type { ActualsSummary, PlanSummary } from '@shared/planning'

import { LeftBadge, VarianceBadge } from './left-badge'

/** Month totals above the grid. */
export function PlanSummaryTiles({ summary, paydayCount }: { summary: PlanSummary; paydayCount: number }) {
  const zeroed = [...summary.paydays.values()].filter((p) => p.leftCents === 0).length
  const tiles = [
    {
      label: 'Expected income',
      value: formatCents(summary.month.incomeCents),
      sub: summary.month.rolloverCents
        ? `${paydayCount} paydays · ${formatCents(summary.month.rolloverCents)} rolled over`
        : `${paydayCount} paydays`,
    },
    { label: 'Assigned', value: formatCents(summary.month.plannedCents), sub: `${zeroed} of ${paydayCount} paydays zeroed` },
  ]
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {tiles.map((t) => (
        <Card key={t.label} className="py-4">
          <CardContent className="px-4">
            <div className="text-xs text-muted-foreground">{t.label}</div>
            <div className="text-xl font-semibold tracking-tight tabular-nums">{t.value}</div>
            <div className="text-xs text-muted-foreground">{t.sub}</div>
          </CardContent>
        </Card>
      ))}
      <Card className={cn('py-4', summary.month.leftCents === 0 && 'border-success/40')}>
        <CardContent className="px-4">
          <div className="text-xs text-muted-foreground">Left to assign</div>
          <div className="text-xl font-semibold tracking-tight tabular-nums">{formatCents(summary.month.leftCents)}</div>
          <LeftBadge cents={summary.month.leftCents} className="mt-0.5 -ml-0.5" />
        </CardContent>
      </Card>
    </div>
  )
}

/** Month totals in Actual mode: what came in, what went out, and the difference. */
export function ActualSummaryTiles({ actuals }: { actuals: ActualsSummary }) {
  const m = actuals.month
  const entered = [...actuals.paydays.values()].some((d) => d.enteredCount > 0)
  const tiles = [
    { label: 'Pay received', value: formatCents(m.receivedCents), sub: `of ${formatCents(m.expectedIncomeCents)} expected` },
    { label: 'Spent', value: formatCents(m.spentCents), sub: `of ${formatCents(m.plannedCents)} planned` },
    {
      label: 'Net so far',
      value: formatCents(m.netCents),
      sub: 'Pay received minus spent',
      tone: m.netCents < 0 ? 'text-destructive' : undefined,
    },
  ]
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {tiles.map((t) => (
        <Card key={t.label} className="py-4">
          <CardContent className="px-4">
            <div className="text-xs text-muted-foreground">{t.label}</div>
            <div className={cn('text-xl font-semibold tracking-tight tabular-nums', t.tone)}>{t.value}</div>
            <div className="text-xs text-muted-foreground">{t.sub}</div>
          </CardContent>
        </Card>
      ))}
      <Card className="py-4">
        <CardContent className="px-4">
          <div className="text-xs text-muted-foreground">vs. plan</div>
          <div className="text-xl font-semibold tracking-tight tabular-nums">
            {entered ? formatCents(Math.abs(m.varianceCents)) : '—'}
          </div>
          <VarianceBadge cents={m.varianceCents} entered={entered} className="mt-0.5 -ml-0.5" />
        </CardContent>
      </Card>
    </div>
  )
}
