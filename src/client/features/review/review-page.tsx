import { Check, CheckCheck, Inbox, Link2, Link2Off, Pencil } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'

import { EmptyState } from '@/components/empty-state'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { accountHooks } from '@/features/accounts/api'
import { useAccept, useReview, useSaveBankRule, useUnmatch, useUpdateEntry } from '@/features/register/api'
import { CategorySelect } from '@/features/register/category-select'
import type { SplitTarget } from '@/features/register/targets'
import { EntryDialog } from '@/features/register/entry-dialog'
import { MatchDialog } from '@/features/register/match-dialog'
import { shortDate } from '@/features/register/format'
import { StatusIcon } from '@/features/register/status-icon'
import { cn } from '@/lib/utils'
import { formatPlain } from '@shared/money'
import type { BankRule } from '@shared/schemas'
import type { ReviewItem } from '@shared/types'

type Filter = 'all' | 'new' | 'matched' | 'manual'

/** The bank rule a category choice makes ("always categorize Netflix as Streaming"). */
function ruleFor(t: SplitTarget): Pick<BankRule, 'target' | 'targetId'> | null {
  if (t.kind === 'budget' && t.payeeId) return { target: 'payee', targetId: t.payeeId }
  if (t.kind === 'income' && t.incomeSourceId) return { target: 'income', targetId: t.incomeSourceId }
  if (t.kind === 'transfer' && t.transferAccountId) return { target: 'transfer', targetId: t.transferAccountId }
  return null
}

/** Everything downloaded or typed in that you haven't accepted yet, across all accounts. */
export function ReviewPage() {
  const { data, isLoading } = useReview()
  const { data: accounts = [] } = accountHooks.useList()
  const accept = useAccept()
  const unmatch = useUnmatch()
  const update = useUpdateEntry()
  const saveRule = useSaveBankRule()
  const [filter, setFilter] = useState<Filter>('all')
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [editing, setEditing] = useState<ReviewItem | undefined>()
  const [matching, setMatching] = useState<ReviewItem | undefined>()

  const entries = useMemo(
    () => (data?.entries ?? []).filter((e) => filter === 'all' || e.reviewStatus === filter),
    [data, filter],
  )
  const picked = entries.filter((e) => selected.has(e.id))

  function setCategory(e: ReviewItem, t: SplitTarget) {
    update.mutate(
      { id: e.id, splits: [{ amountCents: e.amountCents, kind: t.kind, payeeId: t.payeeId, incomeSourceId: t.incomeSourceId, transferAccountId: t.transferAccountId }] },
      {
        onSuccess: () => {
          const rule = ruleFor(t)
          // Downloaded payees can be remembered for next time, like Quicken's memorized payees.
          if (!rule || !e.download || !e.payeeName) return
          toast(`Always categorize “${e.payeeName}” this way?`, {
            action: {
              label: 'Always',
              onClick: () =>
                saveRule.mutate(
                  { label: e.payeeName, ...rule, apply: true },
                  { onSuccess: (r) => toast.success(r.applied ? `Remembered, and applied to ${r.applied} more` : 'Remembered') },
                ),
            },
          })
        },
      },
    )
  }

  function toggle(id: number) {
    setSelected((s) => {
      const next = new Set(s)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const counts = data?.counts
  const editingAccount = editing && accounts.find((a) => a.id === editing.accountId)

  return (
    <div className="space-y-6">
      <PageHeader
        title="Review"
        description="New downloads and entries you typed in, waiting to be accepted. Categorize, match or accept them here or in each register."
        actions={
          <>
            {picked.length > 0 && (
              <Button variant="outline" onClick={() => accept.mutate(picked.map((e) => e.id), { onSuccess: () => setSelected(new Set()) })}>
                <Check /> Accept {picked.length}
              </Button>
            )}
            <Button disabled={!entries.length || accept.isPending} onClick={() => accept.mutate(entries.map((e) => e.id))}>
              <CheckCheck /> Accept all{filter !== 'all' && ' shown'}
            </Button>
          </>
        }
      />

      <ToggleGroup type="single" variant="outline" value={filter} onValueChange={(v) => v && setFilter(v as Filter)}>
        <ToggleGroupItem value="all">All ({data?.entries.length ?? 0})</ToggleGroupItem>
        <ToggleGroupItem value="new">New ({counts?.new ?? 0})</ToggleGroupItem>
        <ToggleGroupItem value="matched">Matched ({counts?.matched ?? 0})</ToggleGroupItem>
        <ToggleGroupItem value="manual">Typed in ({counts?.manual ?? 0})</ToggleGroupItem>
      </ToggleGroup>

      {isLoading ? (
        <Skeleton className="h-64" />
      ) : !entries.length ? (
        <EmptyState icon={Inbox} title="All caught up" description="Nothing is waiting for review." />
      ) : (
        <Card className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-8">
                  <Checkbox
                    aria-label="Select all"
                    checked={picked.length === entries.length ? true : picked.length ? 'indeterminate' : false}
                    onCheckedChange={(v) => setSelected(v ? new Set(entries.map((e) => e.id)) : new Set())}
                  />
                </TableHead>
                <TableHead className="w-8" />
                <TableHead className="w-20">Date</TableHead>
                <TableHead>Account</TableHead>
                <TableHead>Payee</TableHead>
                <TableHead className="w-64">Category</TableHead>
                <TableHead className="w-28 text-right">Amount</TableHead>
                <TableHead className="w-44" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {entries.map((e) => (
                <TableRow key={e.id} data-state={selected.has(e.id) ? 'selected' : undefined}>
                  <TableCell>
                    <Checkbox aria-label="Select" checked={selected.has(e.id)} onCheckedChange={() => toggle(e.id)} />
                  </TableCell>
                  <TableCell>
                    <StatusIcon entry={e} />
                  </TableCell>
                  <TableCell className="tabular-nums">{shortDate(e.date)}</TableCell>
                  <TableCell>
                    <Link to={`/register/${e.accountId}`} className="text-muted-foreground hover:underline">
                      {e.accountName}
                    </Link>
                  </TableCell>
                  <TableCell className="max-w-56">
                    <div className="truncate font-medium">{e.payeeName || 'No payee'}</div>
                    {e.download && e.download.name !== e.payeeName && <div className="truncate text-xs text-muted-foreground">{e.download.name}</div>}
                  </TableCell>
                  <TableCell>
                    {e.splits.length === 1 && e.transferEntryId === null ? (
                      <CategorySelect value={e.splits[0]} onChange={(t) => setCategory(e, t)} accountId={e.accountId} ariaLabel={`Category for ${e.payeeName}`} className="w-full" />
                    ) : (
                      <button type="button" className="text-sm text-muted-foreground hover:underline" onClick={() => setEditing(e)}>
                        {e.splits.length > 1 ? '— Split —' : 'Transfer'}
                      </button>
                    )}
                  </TableCell>
                  <TableCell className={cn('text-right tabular-nums', e.amountCents > 0 && 'text-success')}>{formatPlain(e.amountCents)}</TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      {e.reviewStatus === 'new' && e.download && (
                        <Button variant="ghost" size="icon-sm" aria-label="Match to an entry" title="Match to an entry" onClick={() => setMatching(e)}>
                          <Link2 />
                        </Button>
                      )}
                      {e.reviewStatus === 'matched' && (
                        <Button variant="ghost" size="icon-sm" aria-label="Unmatch" title="Unmatch" onClick={() => unmatch.mutate(e.id)}>
                          <Link2Off />
                        </Button>
                      )}
                      <Button variant="ghost" size="icon-sm" aria-label="Edit" title="Edit" onClick={() => setEditing(e)}>
                        <Pencil />
                      </Button>
                      <Button variant="outline" size="sm" onClick={() => accept.mutate([e.id])}>
                        {e.bankRemoved ? 'Keep' : 'Accept'}
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}

      {editingAccount && (
        <EntryDialog open={!!editing} onOpenChange={(o) => !o && setEditing(undefined)} accountId={editingAccount.id} accountType={editingAccount.type} entry={editing} />
      )}
      <MatchDialog entry={matching} onOpenChange={(o) => !o && setMatching(undefined)} />
    </div>
  )
}
