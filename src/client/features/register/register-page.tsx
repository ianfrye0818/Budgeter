import { Check, CheckCheck, FileUp, Link2, Link2Off, MoreHorizontal, Pencil, Plus, Scale, Search, Split, Trash2, Wallet } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'

import { EmptyState } from '@/components/empty-state'
import { PageHeader } from '@/components/page-header'
import { SearchInput } from '@/components/search-input'
import { StatTile } from '@/components/stat-tile'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { accountHooks, groupAccountsByType } from '@/features/accounts/api'
import { matchesSearch, parseSearch } from '@/lib/search'
import { cn } from '@/lib/utils'
import { formatDate } from '@shared/dates'
import { formatCents, formatPlain } from '@shared/money'
import type { Account, RegisterRow } from '@shared/types'

import { useAccept, useDeleteEntry, useRegister, useUnmatch, useUpdateEntry } from './api'
import { useTargetLabel } from './targets'
import { EntryDialog } from './entry-dialog'
import { EntryRow } from './entry-row'
import { directionLabels, shortDate } from './format'
import { MatchDialog } from './match-dialog'
import { ReconcileDialog } from './reconcile-dialog'
import { StatusIcon } from './status-icon'

const owes = (a: Pick<Account, 'type'>) => a.type === 'credit' || a.type === 'loan'

export function RegisterPage() {
  const { accountId: param } = useParams()
  const navigate = useNavigate()
  const { data: accounts, isLoading: loadingAccounts } = accountHooks.useList()
  const active = (accounts ?? []).filter((a) => !a.archived)
  const accountId = param ? Number(param) : active[0]?.id

  if (loadingAccounts) return <Skeleton className="h-96" />
  if (!active.length) {
    return (
      <EmptyState
        icon={Wallet}
        title="No accounts yet"
        description="Add your checking accounts and cards first, then each gets a register."
        action={
          <Button asChild>
            <Link to="/accounts">Go to Accounts</Link>
          </Button>
        }
      />
    )
  }
  return <Register key={accountId} accountId={accountId!} accounts={accounts ?? []} onAccount={(id) => navigate(`/register/${id}`)} />
}

function Register({ accountId, accounts, onAccount }: { accountId: number; accounts: Account[]; onAccount: (id: number) => void }) {
  const { data: view, isLoading } = useRegister(accountId)
  const label = useTargetLabel()
  const accept = useAccept()
  const unmatch = useUnmatch()
  const update = useUpdateEntry()
  const remove = useDeleteEntry()
  const [filter, setFilter] = useState('')
  const [unreviewedOnly, setUnreviewedOnly] = useState(false)
  // The split/details window, and the row being edited in place.
  const [editing, setEditing] = useState<RegisterRow | undefined>()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [inlineId, setInlineId] = useState<number | null>(null)
  const [lastDate, setLastDate] = useState<string>()
  const [matching, setMatching] = useState<RegisterRow | undefined>()
  const [reconciling, setReconciling] = useState(false)
  const query = useMemo(() => parseSearch(filter), [filter])

  const account = view?.account ?? accounts.find((a) => a.id === accountId)
  const labels = directionLabels(account?.type ?? 'checking')
  const unreviewed = (view?.entries ?? []).filter((e) => e.reviewStatus !== 'reviewed' || e.bankRemoved)
  const categoryText = (e: RegisterRow) => (e.splits.length > 1 ? '— Split —' : e.splits[0] ? label(e.splits[0]) : 'Uncategorized')
  const rows = (view?.entries ?? [])
    .filter((e) => !unreviewedOnly || e.reviewStatus !== 'reviewed' || e.bankRemoved)
    .filter((e) => !query || matchesSearch(query, [e.payeeName, e.memo, categoryText(e), e.checkNumber], [Math.abs(e.amountCents)]))
    .slice()
    .reverse()

  function openEntry(e?: RegisterRow) {
    setEditing(e)
    setDialogOpen(true)
  }

  // Balances shown as the bank does: cards show what you owe as a positive amount.
  const show = (cents: number | null | undefined) => (cents === null || cents === undefined ? '—' : formatCents(account && owes(account) ? -cents : cents))

  return (
    <div className="space-y-6">
      <PageHeader
        title={
          <Select value={String(accountId)} onValueChange={(v) => onAccount(Number(v))}>
            <SelectTrigger className="h-auto border-none p-0 text-2xl font-semibold shadow-none" aria-label="Account">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {groupAccountsByType(accounts.filter((a) => !a.archived || a.id === accountId)).map((g) => (
                <SelectGroup key={g.type}>
                  <SelectLabel>{g.label}</SelectLabel>
                  {g.accounts.map((a) => (
                    <SelectItem key={a.id} value={String(a.id)}>
                      {a.name}
                    </SelectItem>
                  ))}
                </SelectGroup>
              ))}
            </SelectContent>
          </Select>
        }
        description={
          account?.registerStartDate
            ? `Register starts ${formatDate(account.registerStartDate, { month: 'short', day: 'numeric', year: 'numeric' })} at ${show(account.openingBalanceCents)}${account.plaidItemId ? ' · downloads from your bank' : ''}`
            : 'Set a start date and opening balance on the Accounts page so the balance matches your bank.'
        }
        actions={
          <>
            <Button variant="outline" asChild>
              <Link to="/import?tab=qfx">
                <FileUp /> Import QFX
              </Link>
            </Button>
            {view && (
              <Button variant="outline" onClick={() => setReconciling(true)}>
                <Scale /> Reconcile
              </Button>
            )}
            <Button onClick={() => document.querySelector<HTMLInputElement>('tr[data-new-entry] input[name="payee"]')?.focus()}>
              <Plus /> Add entry
            </Button>
          </>
        }
      />

      <div className="grid gap-3 sm:grid-cols-4">
        <StatTile label={account && owes(account) ? 'Balance owed' : 'Balance'} value={show(view?.balances.registerCents)} />
        <StatTile label="Cleared" value={show(view?.balances.clearedCents)} />
        <StatTile
          label="Bank says"
          value={show(view?.balances.bankCents)}
          sub={view?.balances.bankAt ? `as of ${formatDate(view.balances.bankAt.slice(0, 10))}` : 'No download yet'}
          valueClassName={cn(
            view?.balances.bankCents != null && view.balances.bankCents !== view.balances.clearedCents && view.balances.bankCents !== view.balances.registerCents && 'text-warning',
          )}
        />
        <StatTile
          label="To review"
          value={unreviewed.length}
          sub={
            unreviewed.length ? (
              <button type="button" className="underline-offset-2 hover:underline" onClick={() => accept.mutate(unreviewed.map((e) => e.id))}>
                Accept all
              </button>
            ) : (
              'All reviewed'
            )
          }
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <SearchInput value={filter} onChange={setFilter} placeholder="Search payee, category, amount…" label="Search register" />
        <div className="flex items-center gap-2">
          <Switch id="unreviewed-only" checked={unreviewedOnly} onCheckedChange={setUnreviewedOnly} />
          <Label htmlFor="unreviewed-only" className="text-muted-foreground">
            Unreviewed only
          </Label>
        </div>
      </div>

      {isLoading ? (
        <Skeleton className="h-64" />
      ) : (query || unreviewedOnly) && !rows.length ? (
        <EmptyState
          icon={query ? Search : Wallet}
          title={query ? 'No matches' : 'Nothing to review'}
          description={query ? `Nothing matches “${filter.trim()}”.` : 'Every entry in this account has been reviewed.'}
        />
      ) : (
        <Card className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-8" />
                <TableHead className="w-20">Date</TableHead>
                <TableHead className="w-14">Num</TableHead>
                <TableHead>Payee</TableHead>
                <TableHead>Category</TableHead>
                <TableHead className="w-8 text-center" title="Cleared">
                  C
                </TableHead>
                <TableHead className="w-28 text-right">{labels.out}</TableHead>
                <TableHead className="w-28 text-right">{labels.in}</TableHead>
                <TableHead className="w-28 text-right">Balance</TableHead>
                <TableHead className="w-10" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {/* The blank row at the top for typing a new entry, like Quicken's. */}
              {account && !query && !unreviewedOnly && <EntryRow accountId={account.id} defaultDate={lastDate} onSaved={setLastDate} />}
              {rows.map((e) =>
                inlineId === e.id ? (
                  <EntryRow
                    key={e.id}
                    accountId={e.accountId}
                    entry={e}
                    onSaved={() => setInlineId(null)}
                    onCancel={() => setInlineId(null)}
                    onOpenSplit={() => {
                      setInlineId(null)
                      openEntry(e)
                    }}
                  />
                ) : (
                <TableRow key={e.id} className="cursor-pointer" onClick={() => setInlineId(e.id)}>
                  <TableCell>
                    <StatusIcon entry={e} />
                  </TableCell>
                  <TableCell className="tabular-nums">{shortDate(e.date)}</TableCell>
                  <TableCell className="text-muted-foreground">{e.checkNumber}</TableCell>
                  <TableCell className="max-w-56">
                    <div className="truncate font-medium">{e.payeeName || <span className="text-muted-foreground">No payee</span>}</div>
                    {e.memo && <div className="truncate text-xs text-muted-foreground">{e.memo}</div>}
                  </TableCell>
                  <TableCell className={cn('max-w-48 truncate', e.splits.every((s) => s.kind === 'uncategorized') && 'text-muted-foreground')}>
                    {categoryText(e)}
                  </TableCell>
                  <TableCell className="text-center">
                    <button
                      type="button"
                      className={cn('w-5 rounded font-medium', e.cleared === 'reconciled' ? 'text-success' : 'text-muted-foreground hover:bg-muted')}
                      aria-label={e.cleared}
                      title={e.cleared === 'reconciled' ? 'Reconciled' : e.cleared === 'cleared' ? 'Cleared (click to unclear)' : 'Not cleared (click to clear)'}
                      onClick={(ev) => {
                        ev.stopPropagation()
                        if (e.cleared !== 'reconciled') update.mutate({ id: e.id, cleared: e.cleared === 'cleared' ? 'uncleared' : 'cleared' })
                      }}
                    >
                      {e.cleared === 'reconciled' ? 'R' : e.cleared === 'cleared' ? 'c' : ''}
                    </button>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{e.amountCents < 0 ? formatPlain(-e.amountCents) : ''}</TableCell>
                  <TableCell className="text-right text-success tabular-nums">{e.amountCents > 0 ? formatPlain(e.amountCents) : ''}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatPlain(e.runningBalanceCents)}</TableCell>
                  <TableCell onClick={(ev) => ev.stopPropagation()}>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${e.payeeName || 'entry'}`}>
                          <MoreHorizontal />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => setInlineId(e.id)}>
                          <Pencil /> Edit
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => openEntry(e)}>
                          <Split /> Split &amp; details…
                        </DropdownMenuItem>
                        {(e.reviewStatus !== 'reviewed' || e.bankRemoved) && (
                          <DropdownMenuItem onClick={() => accept.mutate([e.id])}>
                            {e.bankRemoved ? <CheckCheck /> : <Check />} {e.bankRemoved ? 'Keep it' : 'Accept'}
                          </DropdownMenuItem>
                        )}
                        {e.reviewStatus === 'matched' && (
                          <DropdownMenuItem onClick={() => unmatch.mutate(e.id)}>
                            <Link2Off /> Unmatch
                          </DropdownMenuItem>
                        )}
                        {e.reviewStatus === 'new' && e.download && (
                          <DropdownMenuItem onClick={() => setMatching(e)}>
                            <Link2 /> Match to…
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuSeparator />
                        <DropdownMenuItem variant="destructive" onClick={() => remove.mutate(e.id)}>
                          <Trash2 /> Delete
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
                ),
              )}
            </TableBody>
          </Table>
        </Card>
      )}

      {account && <EntryDialog open={dialogOpen} onOpenChange={setDialogOpen} accountId={account.id} accountType={account.type} entry={editing} />}
      <MatchDialog entry={matching} onOpenChange={(o) => !o && setMatching(undefined)} />
      {view && <ReconcileDialog view={view} open={reconciling} onOpenChange={setReconciling} />}
    </div>
  )
}
