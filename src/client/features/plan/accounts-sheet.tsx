import { Landmark } from 'lucide-react'
import { useMemo } from 'react'

import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { accountHooks } from '@/features/accounts/api'
import { formatDate } from '@shared/dates'
import { formatCents } from '@shared/money'
import { plannedByAccount } from '@shared/planning'
import type { MonthPlan } from '@shared/types'

/** Where this month's money goes out from, account by account. */
export function AccountsSheet({
  plan,
  open,
  onOpenChange,
}: {
  plan: MonthPlan
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { data: accounts = [] } = accountHooks.useList()
  const groups = useMemo(() => plannedByAccount(plan), [plan])
  const accountName = new Map(accounts.map((a) => [a.id, a.name]))
  const payeeName = new Map(plan.payees.map((p) => [p.id, p.name]))

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle>Bills by account</SheetTitle>
          <SheetDescription>Planned money this month, grouped by where it gets paid from.</SheetDescription>
        </SheetHeader>
        <div className="space-y-4 px-4 pb-6">
          {groups.length === 0 && <p className="text-sm text-muted-foreground">Nothing planned yet.</p>}
          {groups.map((g) => (
            <section key={g.accountId ?? 'none'} className="rounded-lg border">
              <header className="flex items-center gap-2 border-b px-3 py-2.5">
                <Landmark className="size-4 text-muted-foreground" />
                <span className="font-medium">
                  {g.accountId === null ? 'No account set' : (accountName.get(g.accountId) ?? 'Unknown account')}
                </span>
                <span className="ml-auto font-semibold tabular-nums">{formatCents(g.totalCents)}</span>
              </header>
              <div className="flex flex-wrap gap-x-4 gap-y-1 border-b px-3 py-2 text-xs text-muted-foreground">
                {plan.paydays.map((p) => (
                  <span key={p.id} className="tabular-nums">
                    {formatDate(p.date, { month: 'short', day: 'numeric' })}: {formatCents(g.byPayday.get(p.id) ?? 0)}
                  </span>
                ))}
              </div>
              <ul className="divide-y text-sm">
                {g.payees.map((p) => (
                  <li key={p.payeeId} className="flex justify-between px-3 py-1.5">
                    <span>{payeeName.get(p.payeeId)}</span>
                    <span className="tabular-nums">{formatCents(p.totalCents)}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </SheetContent>
    </Sheet>
  )
}
