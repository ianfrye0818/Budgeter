import { useState } from 'react'
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, XAxis, YAxis, type TooltipContentProps } from 'recharts'

import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, type ChartConfig } from '@/components/ui/chart'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { cn } from '@/lib/utils'
import { formatMonth } from '@shared/dates'
import { formatCents } from '@shared/money'
import type { MonthTrend } from '@shared/types'

const spendConfig = {
  planned: { label: 'Planned', color: 'var(--chart-1)' },
  spent: { label: 'Spent', color: 'var(--chart-2)' },
} satisfies ChartConfig

const netConfig = { net: { label: 'Net', color: 'var(--chart-1)' } } satisfies ChartConfig

/** "$2.5K" style axis ticks; full dollars under 1,000. */
function compactDollars(dollars: number) {
  const abs = Math.abs(dollars)
  const sign = dollars < 0 ? '-' : ''
  if (abs >= 1000) return `${sign}$${(abs / 1000).toFixed(abs % 1000 === 0 ? 0 : 1)}K`
  return `${sign}$${abs}`
}

type Row = { label: string; month: string; planned: number; spent: number | null; net: number | null }

function toRows(trends: MonthTrend[]): Row[] {
  return trends.map((t) => ({
    label: formatMonth(t.month, true).replace(/ \d{4}$/, ''),
    month: t.month,
    planned: t.plannedCents / 100,
    // No actuals yet means "unknown", not $0 spent.
    spent: t.hasActuals ? t.spentCents / 100 : null,
    net: t.hasActuals ? t.netCents / 100 : null,
  }))
}

function MoneyTooltip({ active, payload }: Partial<TooltipContentProps<number, string>>) {
  if (!active || !payload?.length) return null
  const row = payload[0].payload as Row
  return (
    <div className="grid min-w-36 gap-1.5 rounded-lg border bg-popover px-3 py-2 text-xs shadow-md">
      <div className="font-medium">{formatMonth(row.month)}</div>
      {payload.map((p) => (
        <div key={String(p.dataKey)} className="flex items-center gap-2">
          <span className="size-2.5 rounded-[3px]" style={{ background: p.color ?? (p.payload as { fill?: string }).fill }} />
          <span className="text-muted-foreground">{p.name}</span>
          <span className="ml-auto font-medium tabular-nums">
            {p.value === null || p.value === undefined ? '—' : formatCents(Math.round(Number(p.value) * 100))}
          </span>
        </div>
      ))}
    </div>
  )
}

const axisProps = {
  tickLine: false,
  axisLine: { stroke: 'var(--chart-grid)' },
  tick: { fill: 'var(--chart-axis)', fontSize: 12 },
} as const

/** Planned vs spent per month, and net per month — two charts, never a dual axis. */
export function TrendCharts({ trends }: { trends: MonthTrend[] }) {
  const [view, setView] = useState<'chart' | 'table'>('chart')
  const rows = toRows(trends)

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Month over month</CardTitle>
        <CardDescription>Planned vs spent, and what was left after spending.</CardDescription>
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
        {view === 'table' ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Month</TableHead>
                <TableHead className="text-right">Planned</TableHead>
                <TableHead className="text-right">Spent</TableHead>
                <TableHead className="text-right">Net</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {trends.map((t) => (
                <TableRow key={t.month}>
                  <TableCell>{formatMonth(t.month)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatCents(t.plannedCents)}</TableCell>
                  <TableCell className="text-right tabular-nums">{t.hasActuals ? formatCents(t.spentCents) : '—'}</TableCell>
                  <TableCell className={cn('text-right tabular-nums', t.hasActuals && t.netCents < 0 && 'text-destructive')}>
                    {t.hasActuals ? formatCents(t.netCents) : '—'}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <div className="grid gap-6 lg:grid-cols-[3fr_2fr]">
            <div>
              <div className="mb-2 text-sm font-medium">Planned vs spent</div>
              <ChartContainer config={spendConfig} className="aspect-auto h-60 w-full">
                <BarChart data={rows} barGap={2} barCategoryGap="28%" margin={{ left: 4, right: 4, top: 8 }}>
                  <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
                  <XAxis dataKey="label" {...axisProps} />
                  <YAxis width={48} tickFormatter={compactDollars} {...axisProps} axisLine={false} />
                  <ChartTooltip cursor={{ fill: 'var(--muted)', opacity: 0.5 }} content={<MoneyTooltip />} />
                  <ChartLegend content={<ChartLegendContent />} />
                  <Bar dataKey="planned" name="Planned" fill="var(--color-planned)" radius={[4, 4, 0, 0]} maxBarSize={24} />
                  <Bar dataKey="spent" name="Spent" fill="var(--color-spent)" radius={[4, 4, 0, 0]} maxBarSize={24} />
                </BarChart>
              </ChartContainer>
            </div>
            <div>
              <div className="mb-2 text-sm font-medium">Net (pay received − spent)</div>
              <ChartContainer config={netConfig} className="aspect-auto h-60 w-full">
                <BarChart data={rows} barCategoryGap="28%" margin={{ left: 4, right: 4, top: 8 }}>
                  <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
                  <XAxis dataKey="label" {...axisProps} />
                  <YAxis width={48} tickFormatter={compactDollars} {...axisProps} axisLine={false} />
                  <ReferenceLine y={0} stroke="var(--chart-axis)" />
                  <ChartTooltip cursor={{ fill: 'var(--muted)', opacity: 0.5 }} content={<MoneyTooltip />} />
                  <Bar dataKey="net" name="Net" radius={[4, 4, 0, 0]} maxBarSize={24}>
                    {rows.map((r) => (
                      <Cell key={r.month} fill={(r.net ?? 0) < 0 ? 'var(--chart-negative)' : 'var(--chart-1)'} />
                    ))}
                  </Bar>
                </BarChart>
              </ChartContainer>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
