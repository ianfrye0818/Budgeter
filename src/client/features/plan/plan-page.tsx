import { useMemo } from 'react'
import { useNavigate, useParams } from 'react-router'

import { PageHeader } from '@/components/page-header'
import { Skeleton } from '@/components/ui/skeleton'
import { currentMonth, YEAR_MONTH_RE, type YearMonth } from '@shared/dates'
import { summarizePlan } from '@shared/planning'
import type { MonthPlan } from '@shared/types'

import { usePlan } from './api'
import { MonthSwitcher } from './month-switcher'
import { PlanGrid } from './plan-grid'
import { PlanSummaryTiles } from './plan-summary'
import { StartMonth } from './start-month'

/** /budget/:month — the weekly zero-based plan. */
export function PlanPage() {
  const params = useParams()
  const navigate = useNavigate()
  const month: YearMonth = params.month && YEAR_MONTH_RE.test(params.month) ? params.month : currentMonth()
  const { data: plan, isLoading } = usePlan(month)

  return (
    <div className="space-y-5">
      <PageHeader
        title="Weekly Plan"
        description="Give every dollar of every payday a job. Each payday should end at $0 left."
        actions={<MonthSwitcher month={month} onChange={(ym) => navigate(`/budget/${ym}`)} />}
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
        <PlanBody plan={plan} />
      ) : (
        <StartMonth month={month} />
      )}
    </div>
  )
}

function PlanBody({ plan }: { plan: MonthPlan }) {
  const summary = useMemo(() => summarizePlan(plan), [plan])
  return (
    <>
      <PlanSummaryTiles summary={summary} paydayCount={plan.paydays.length} />
      <PlanGrid plan={plan} />
    </>
  )
}
