import { Search, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'

import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useFunds } from '@/features/funds/api'
import { PayeeDialog } from '@/features/payees/payee-dialog'
import { currentMonth, YEAR_MONTH_RE, type YearMonth } from '@shared/dates'
import { summarizeActuals, summarizePlan } from '@shared/planning'
import type { MonthPlan, Payee } from '@shared/types'

import { AccountsSheet } from './accounts-sheet'
import { usePlan } from './api'
import { CellDetailsDialog, type CellRef } from './cell-details-dialog'
import { MonthSwitcher } from './month-switcher'
import { PlanGrid, type GridMode } from './plan-grid'
import { MonthActionsMenu, PayeeRowMenu, PaydayMenu } from './plan-menus'
import { ActualSummaryTiles, PlanSummaryTiles } from './plan-summary'
import { SplitDialog } from './split-dialog'
import { StartMonth } from './start-month'

/** /budget/:month — the weekly zero-based plan. */
export function PlanPage() {
  const params = useParams()
  const navigate = useNavigate()
  const month: YearMonth = params.month && YEAR_MONTH_RE.test(params.month) ? params.month : currentMonth()
  const { data: plan, isLoading } = usePlan(month)
  const [accountsOpen, setAccountsOpen] = useState(false)
  const [search, setSearch] = useSearchParams()
  const mode: GridMode = search.get('view') === 'actual' ? 'actual' : 'plan'
  // Weekly Plan search box (payee or amount)
  const [filter, setFilter] = useState('')
  const searchRef = useRef<HTMLInputElement>(null)

  // "/" or Cmd/Ctrl+F jumps to the search box (the Mac app has no browser find bar).
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const typing = (e.target as HTMLElement).closest('input, textarea, select, [contenteditable="true"], [role="dialog"]')
      const find = (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f'
      if (find || (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey)) {
        e.preventDefault()
        searchRef.current?.focus()
        searchRef.current?.select()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const setMode = (next: GridMode) =>
    setSearch(next === 'actual' ? { view: 'actual' } : {}, { replace: true })

  return (
    <div className="space-y-5">
      <PageHeader
        title="Weekly Plan"
        description="Give every dollar of every payday a job. Each payday should end at $0 left."
        actions={
          <>
            {plan && <MonthActionsMenu plan={plan} onShowAccounts={() => setAccountsOpen(true)} />}
            <MonthSwitcher month={month} onChange={(ym) => navigate({ pathname: `/budget/${ym}`, search: search.toString() })} />
          </>
        }
      />
      {isLoading ? (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-24 rounded-xl" />
            ))}
          </div>
          <Skeleton className="h-96 rounded-xl" />
        </div>
      ) : plan ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <ToggleGroup
              type="single"
              variant="outline"
              value={mode}
              onValueChange={(v) => v && setMode(v as GridMode)}
              aria-label="View"
            >
              <ToggleGroupItem value="plan" className="px-4">
                Plan
              </ToggleGroupItem>
              <ToggleGroupItem value="actual" className="px-4">
                Actual
              </ToggleGroupItem>
            </ToggleGroup>
            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                ref={searchRef}
                type="search"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setFilter('')
                    e.currentTarget.blur()
                  }
                }}
                placeholder="Search payee or amount…  ( / )"
                aria-label="Search payees or amounts"
                className="pr-8 pl-8 [&::-webkit-search-cancel-button]:hidden"
              />
              {filter && (
                <Button
                  variant="ghost"
                  size="icon-xs"
                  className="absolute top-1/2 right-1.5 -translate-y-1/2"
                  aria-label="Clear search"
                  onClick={() => {
                    setFilter('')
                    searchRef.current?.focus()
                  }}
                >
                  <X />
                </Button>
              )}
            </div>
          </div>
          <PlanBody plan={plan} mode={mode} search={filter} />
          <AccountsSheet plan={plan} open={accountsOpen} onOpenChange={setAccountsOpen} />
        </>
      ) : (
        <StartMonth month={month} />
      )}
    </div>
  )
}

function PlanBody({ plan, mode, search }: { plan: MonthPlan; mode: GridMode; search: string }) {
  const summary = useMemo(() => summarizePlan(plan), [plan])
  const actuals = useMemo(() => summarizeActuals(plan), [plan])
  const [splitting, setSplitting] = useState<Payee>()
  const [editing, setEditing] = useState<Payee>()
  const [cell, setCell] = useState<CellRef>()
  const { data: funds } = useFunds()
  const fundBalances = useMemo(() => new Map(funds?.map((f) => [f.payeeId, f.balanceCents])), [funds])

  return (
    <>
      {mode === 'actual' ? (
        <ActualSummaryTiles actuals={actuals} />
      ) : (
        <PlanSummaryTiles summary={summary} paydayCount={plan.paydays.length} />
      )}
      <PlanGrid
        plan={plan}
        mode={mode}
        search={search}
        fundBalances={fundBalances}
        onCellDetails={setCell}
        renderPaydayActions={(id) => {
          const payday = plan.paydays.find((p) => p.id === id)
          return payday && <PaydayMenu plan={plan} payday={payday} />
        }}
        renderPayeeActions={(payee) => (
          <PayeeRowMenu
            plan={plan}
            payee={payee}
            onSplit={() => setSplitting(payee)}
            onEdit={() => setEditing(payee)}
          />
        )}
      />
      <p className="text-xs text-muted-foreground">
        {mode === 'actual' ? (
          <>
            Type what you actually spent. The faded number is the plan. Right-click a cell to log individual
            transactions; cells with transactions show their total.
          </>
        ) : (
          <>
            Tip: type math like <kbd className="rounded border px-1">700+420</kbd>, press Enter to move down, and
            right-click a cell to pay it from a different account or add a note.
          </>
        )}
      </p>
      <SplitDialog plan={plan} payee={splitting} onOpenChange={(o) => !o && setSplitting(undefined)} />
      <CellDetailsDialog plan={plan} cell={cell} onOpenChange={(o) => !o && setCell(undefined)} />
      <PayeeDialog open={!!editing} onOpenChange={(o) => !o && setEditing(undefined)} payee={editing} />
    </>
  )
}
