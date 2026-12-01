import { CalendarDays, MoreHorizontal, Pencil, Plus, Power, Trash2, Wallet } from 'lucide-react'
import { useMemo, useState } from 'react'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { EmptyState } from '@/components/empty-state'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { addDays, formatDate, todayISO } from '@shared/dates'
import { formatCents } from '@shared/money'
import { nextPayDates, payDatesBetween } from '@shared/paydays'
import type { IncomeSource } from '@shared/types'

import { FREQUENCY_LABELS, incomeHooks } from './api'
import { IncomeDialog } from './income-dialog'

/** Upcoming paydays across all active sources, with combined totals. */
function useUpcoming(sources: IncomeSource[], weeks = 8) {
  return useMemo(() => {
    const from = todayISO()
    const to = addDays(from, weeks * 7)
    const byDate = new Map<string, { date: string; total: number; who: string[] }>()
    for (const s of sources.filter((x) => x.active)) {
      for (const date of payDatesBetween(s, from, to)) {
        const entry = byDate.get(date) ?? { date, total: 0, who: [] }
        entry.total += s.amountCents
        entry.who.push(s.name)
        byDate.set(date, entry)
      }
    }
    return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date))
  }, [sources, weeks])
}

export function IncomePage() {
  const { data: sources = [], isLoading } = incomeHooks.useList()
  const update = incomeHooks.useUpdate()
  const remove = incomeHooks.useRemove()
  const [dialog, setDialog] = useState<{ open: boolean; source?: IncomeSource }>({ open: false })
  const [deleting, setDeleting] = useState<IncomeSource>()
  const upcoming = useUpcoming(sources)

  const add = (
    <Button onClick={() => setDialog({ open: true })}>
      <Plus /> Add paycheck
    </Button>
  )

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title="Income"
        description="Each paycheck's schedule decides which paydays show up in a month and what income each one expects."
        actions={add}
      />

      {isLoading ? (
        <Skeleton className="h-32 w-full rounded-xl" />
      ) : sources.length === 0 ? (
        <EmptyState
          icon={Wallet}
          title="No paychecks yet"
          description="Add each person's take-home pay and how often it comes (weekly or every other week)."
          action={add}
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1fr_18rem]">
          <div className="grid content-start gap-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
            {sources.map((source) => {
              const next = source.anchorDate ? nextPayDates(source, todayISO(), 3) : []
              return (
                <Card key={source.id} className={source.active ? undefined : 'opacity-60'}>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                      {source.name}
                      {!source.active && <Badge variant="outline">Paused</Badge>}
                    </CardTitle>
                    <CardDescription>{FREQUENCY_LABELS[source.frequency]}</CardDescription>
                    <div className="col-start-2 row-span-2 row-start-1 self-start justify-self-end">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${source.name}`}>
                            <MoreHorizontal />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => setDialog({ open: true, source })}>
                            <Pencil /> Edit
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => update.mutate({ id: source.id, active: !source.active })}>
                            <Power /> {source.active ? 'Pause' : 'Resume'}
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem variant="destructive" onClick={() => setDeleting(source)}>
                            <Trash2 /> Delete
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="text-3xl font-semibold tracking-tight tabular-nums">
                      {formatCents(source.amountCents)}
                    </div>
                    {next.length > 0 && (
                      <div className="flex items-center gap-2 text-sm text-muted-foreground">
                        <CalendarDays className="size-4" />
                        Next: {next.map((d) => formatDate(d, { month: 'short', day: 'numeric' })).join(', ')}
                      </div>
                    )}
                  </CardContent>
                </Card>
              )
            })}
          </div>

          <Card className="content-start">
            <CardHeader>
              <CardTitle className="text-base">Upcoming paydays</CardTitle>
              <CardDescription>Next 8 weeks, all paychecks combined</CardDescription>
            </CardHeader>
            <CardContent>
              {upcoming.length === 0 ? (
                <p className="text-sm text-muted-foreground">No scheduled pay.</p>
              ) : (
                <ul className="space-y-2.5">
                  {upcoming.map((p) => (
                    <li key={p.date} className="flex items-baseline justify-between gap-3 text-sm">
                      <div>
                        <div className="font-medium">{formatDate(p.date)}</div>
                        <div className="text-xs text-muted-foreground">{p.who.join(' + ')}</div>
                      </div>
                      <span className="font-medium tabular-nums">{formatCents(p.total)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      <IncomeDialog
        open={dialog.open}
        onOpenChange={(open) => setDialog((s) => ({ ...s, open }))}
        source={dialog.source}
      />
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(open) => !open && setDeleting(undefined)}
        title={`Delete ${deleting?.name}'s paycheck?`}
        description="This also removes its expected and actual income from every month. To stop it going forward, pause it instead."
        onConfirm={() => deleting && remove.mutate(deleting.id)}
      />
    </div>
  )
}
