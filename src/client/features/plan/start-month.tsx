import { CalendarPlus, Copy, Sparkles, Square } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { incomeHooks } from '@/features/income/api'
import { cn } from '@/lib/utils'
import { formatDate, formatMonth, type YearMonth } from '@shared/dates'
import { formatCents, sumCents } from '@shared/money'
import { generatePaydays } from '@shared/paydays'

import { useCreateMonth, useMonths } from './api'

type Fill = 'copy' | 'defaults' | 'empty'

/** Shown for a month that hasn't been budgeted yet. */
export function StartMonth({ month }: { month: YearMonth }) {
  const { data: sources = [] } = incomeHooks.useList()
  const { data: months = [] } = useMonths()
  const create = useCreateMonth(month)
  const previous = months.find((m) => m.id < month)
  const [fill, setFill] = useState<Fill>(previous ? 'copy' : 'defaults')

  const paydays = generatePaydays(sources.filter((s) => s.active), month)
  const income = sumCents(paydays.flatMap((p) => p.income.map((i) => i.expectedCents)))

  const options: { value: Fill; icon: typeof Copy; title: string; description: string; disabled?: boolean }[] = [
    {
      value: 'copy',
      icon: Copy,
      title: previous ? `Copy ${formatMonth(previous.id)}` : 'Copy last month',
      description: previous ? 'Same amounts on the same paydays (1st → 1st, 2nd → 2nd…).' : 'No earlier month yet.',
      disabled: !previous,
    },
    {
      value: 'defaults',
      icon: Sparkles,
      title: 'Fill from payee defaults',
      description: 'Use each payee’s typical amount, split before its due day.',
    },
    { value: 'empty', icon: Square, title: 'Start empty', description: 'Fill in every amount yourself.' },
  ]

  return (
    <Card className="mx-auto max-w-2xl">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <CalendarPlus className="size-5" /> Start {formatMonth(month)}
        </CardTitle>
        <CardDescription>
          {paydays.length ? (
            <>
              {paydays.length} paydays from your pay schedules, {formatCents(income)} expected in total.
            </>
          ) : (
            <>
              No paydays fall in this month yet.{' '}
              <Link to="/income" className="underline underline-offset-4">
                Set up your paychecks
              </Link>{' '}
              first, or start the month and add paydays by hand.
            </>
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {paydays.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {paydays.map((p) => (
              <div key={p.date} className="rounded-lg border px-3 py-2 text-sm">
                <div className="font-medium">{formatDate(p.date)}</div>
                <div className="text-muted-foreground tabular-nums">
                  {formatCents(sumCents(p.income.map((i) => i.expectedCents)))}
                </div>
              </div>
            ))}
          </div>
        )}
        <div className="grid gap-2" role="radiogroup" aria-label="How to fill the plan">
          {options.map((o) => (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={fill === o.value}
              disabled={o.disabled}
              onClick={() => setFill(o.value)}
              className={cn(
                'flex items-start gap-3 rounded-lg border p-3 text-left transition-colors',
                'hover:bg-muted/50 disabled:pointer-events-none disabled:opacity-50',
                fill === o.value && 'border-primary bg-muted/50 ring-1 ring-primary',
              )}
            >
              <o.icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <div>
                <div className="text-sm font-medium">{o.title}</div>
                <div className="text-sm text-muted-foreground">{o.description}</div>
              </div>
            </button>
          ))}
        </div>
      </CardContent>
      <CardFooter className="justify-end">
        <Button onClick={() => create.mutate({ fill })} disabled={create.isPending}>
          Start {formatMonth(month, true)}
        </Button>
      </CardFooter>
    </Card>
  )
}
