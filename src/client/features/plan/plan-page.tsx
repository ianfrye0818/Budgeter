import { useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router'

import { PageHeader } from '@/components/page-header'
import { Skeleton } from '@/components/ui/skeleton'
import { PayeeDialog } from '@/features/payees/payee-dialog'
import { currentMonth, YEAR_MONTH_RE, type YearMonth } from '@shared/dates'
import { summarizePlan } from '@shared/planning'
import type { MonthPlan, Payee } from '@shared/types'

import { AccountsSheet } from './accounts-sheet'
import { usePlan } from './api'
import { CellDetailsDialog, type CellRef } from './cell-details-dialog'
import { MonthSwitcher } from './month-switcher'
import { PlanGrid } from './plan-grid'
import { MonthActionsMenu, PayeeRowMenu, PaydayMenu } from './plan-menus'
import { PlanSummaryTiles } from './plan-summary'
import { SplitDialog } from './split-dialog'
import { StartMonth } from './start-month'

/** /budget/:month — the weekly zero-based plan. */
export function PlanPage() {
  const params = useParams()
  const navigate = useNavigate()
  const month: YearMonth = params.month && YEAR_MONTH_RE.test(params.month) ? params.month : currentMonth()
  const { data: plan, isLoading } = usePlan(month)
  const [accountsOpen, setAccountsOpen] = useState(false)

  return (
    <div className="space-y-5">
      <PageHeader
        title="Weekly Plan"
        description="Give every dollar of every payday a job. Each payday should end at $0 left."
        actions={
          <>
            {plan && <MonthActionsMenu plan={plan} onShowAccounts={() => setAccountsOpen(true)} />}
            <MonthSwitcher month={month} onChange={(ym) => navigate(`/budget/${ym}`)} />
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
          <PlanBody plan={plan} />
          <AccountsSheet plan={plan} open={accountsOpen} onOpenChange={setAccountsOpen} />
        </>
      ) : (
        <StartMonth month={month} />
      )}
    </div>
  )
}

function PlanBody({ plan }: { plan: MonthPlan }) {
  const summary = useMemo(() => summarizePlan(plan), [plan])
  const [splitting, setSplitting] = useState<Payee>()
  const [editing, setEditing] = useState<Payee>()
  const [cell, setCell] = useState<CellRef>()

  return (
    <>
      <PlanSummaryTiles summary={summary} paydayCount={plan.paydays.length} />
      <PlanGrid
        plan={plan}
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
        Tip: type math like <kbd className="rounded border px-1">700+420</kbd>, press Enter to move down, and
        right-click a cell to pay it from a different account or add a note.
      </p>
      <SplitDialog plan={plan} payee={splitting} onOpenChange={(o) => !o && setSplitting(undefined)} />
      <CellDetailsDialog plan={plan} cell={cell} onOpenChange={(o) => !o && setCell(undefined)} />
      <PayeeDialog open={!!editing} onOpenChange={(o) => !o && setEditing(undefined)} payee={editing} />
    </>
  )
}
