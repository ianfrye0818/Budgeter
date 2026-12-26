import { PiggyBank } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { incomeHooks } from '@/features/income/api'
import { useMonths } from '@/features/plan/api'
import { formatCents } from '@shared/money'
import { monthEnd } from '@shared/dates'
import type { Payee } from '@shared/types'

import { useFunds } from './api'
import { FundCard } from './fund-card'

/**
 * The piggy bank next to a fund's name on the Weekly Plan: today's balance,
 * and on click the same card as the Sinking Funds page (D80).
 */
export function FundPopover({ payee, onEdit }: { payee: Payee; onEdit?: (payee: Payee) => void }) {
  const [open, setOpen] = useState(false)
  const { data: funds } = useFunds()
  const { data: months = [] } = useMonths()
  const { data: incomeSources = [] } = incomeHooks.useList()
  const fund = funds?.find((f) => f.payeeId === payee.id)
  const plannedThrough = months.length ? monthEnd(months.map((m) => m.id).sort().at(-1)!) : null

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="flex shrink-0 items-center gap-1 rounded px-0.5 text-xs text-muted-foreground tabular-nums outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60"
          title="Sinking fund balance today. Click for details."
          aria-label={`${payee.name} sinking fund${fund ? `: ${formatCents(fund.balanceCents)} today` : ''}`}
        >
          <PiggyBank className="size-3.5" aria-hidden />
          {fund && formatCents(fund.balanceCents, { whole: true })}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 p-0">
        {fund ? (
          <FundCard
            fund={fund}
            payee={payee}
            incomeSources={incomeSources}
            plannedThrough={plannedThrough}
            compact
            className="bg-transparent ring-0"
            onEdit={() => {
              setOpen(false)
              onEdit?.(payee)
            }}
          />
        ) : (
          <p className="p-4 text-sm text-muted-foreground">Loading…</p>
        )}
        <Link
          to="/funds"
          className="border-t px-4 py-2 text-xs text-muted-foreground hover:bg-muted/60 hover:text-foreground"
        >
          Open Sinking Funds →
        </Link>
      </PopoverContent>
    </Popover>
  )
}
