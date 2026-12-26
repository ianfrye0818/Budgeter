import { PiggyBank, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router'

import { EmptyState } from '@/components/empty-state'
import { PageHeader } from '@/components/page-header'
import { SearchInput } from '@/components/search-input'
import { StatTile } from '@/components/stat-tile'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { incomeHooks } from '@/features/income/api'
import { useMonths } from '@/features/plan/api'
import { categoryHooks, payeeHooks } from '@/features/payees/api'
import { PayeeDialog } from '@/features/payees/payee-dialog'
import { matchesSearch, parseSearch } from '@/lib/search'
import { monthEnd } from '@shared/dates'
import { formatCents, sumCents } from '@shared/money'
import type { Payee } from '@shared/types'

import { useFunds } from './api'
import { FundCard } from './fund-card'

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
