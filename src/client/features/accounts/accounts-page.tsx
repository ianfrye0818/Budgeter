import {
  ArrowDown,
  ArrowUp,
  Archive,
  ArchiveRestore,
  Banknote,
  CreditCard,
  Landmark,
  MoreHorizontal,
  Pencil,
  PiggyBank,
  Plus,
  Receipt,
  Search,
  Trash2,
  type LucideIcon,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { EmptyState } from '@/components/empty-state'
import { PageHeader } from '@/components/page-header'
import { SearchInput } from '@/components/search-input'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
import { moveId } from '@/lib/crud'
import { matchesSearch, parseSearch } from '@/lib/search'
import type { Account, AccountType } from '@shared/types'

import { AccountDialog } from './account-dialog'
import { ACCOUNT_TYPE_LABELS, accountHooks } from './api'

const TYPE_ICONS: Record<AccountType, LucideIcon> = {
  checking: Landmark,
  savings: PiggyBank,
  credit: CreditCard,
  loan: Receipt,
  cash: Banknote,
}

export function AccountsPage() {
  const { data: accounts, isLoading } = accountHooks.useList()
  const update = accountHooks.useUpdate()
  const remove = accountHooks.useRemove()
  const reorder = accountHooks.useReorder()
  const [showArchived, setShowArchived] = useState(false)
  const [editing, setEditing] = useState<Account | undefined>()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [deleting, setDeleting] = useState<Account | undefined>()
  const [filter, setFilter] = useState('')
  const query = useMemo(() => parseSearch(filter), [filter])

  const unfiltered = (accounts ?? []).filter((a) => showArchived || !a.archived)
  // Reordering is only offered on the full list, so a filtered list never reorders a subset.
  const visible = query
    ? unfiltered.filter((a) => matchesSearch(query, [a.name, ACCOUNT_TYPE_LABELS[a.type]]))
    : unfiltered
  const archivedCount = (accounts ?? []).filter((a) => a.archived).length

  function openNew() {
    setEditing(undefined)
    setDialogOpen(true)
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title="Accounts"
        description="Bank accounts and cards. Each has a register; payees can have a default account."
        actions={
          <Button onClick={openNew}>
            <Plus /> Add account
          </Button>
        }
      />

      {!!accounts?.length && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SearchInput value={filter} onChange={setFilter} placeholder="Search accounts…" label="Search accounts" />
          {archivedCount > 0 && (
            <div className="flex items-center gap-2">
              <Switch id="show-archived" checked={showArchived} onCheckedChange={setShowArchived} />
              <Label htmlFor="show-archived" className="text-muted-foreground">
                Show archived ({archivedCount})
              </Label>
            </div>
          )}
        </div>
      )}

      {isLoading ? (
        <Card className="gap-0 divide-y p-0">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center gap-3 p-4">
              <Skeleton className="size-9 rounded-lg" />
              <Skeleton className="h-4 w-40" />
            </div>
          ))}
        </Card>
      ) : query && visible.length === 0 ? (
        <EmptyState icon={Search} title="No matches" description={`No accounts match “${filter.trim()}”.`} />
      ) : visible.length === 0 ? (
        <EmptyState
          icon={Landmark}
          title="No accounts yet"
          description="Add the checking accounts and credit cards you pay bills from."
          action={
            <Button onClick={openNew}>
              <Plus /> Add account
            </Button>
          }
        />
      ) : (
        <Card className="gap-0 divide-y p-0">
          {visible.map((account, index) => {
            const Icon = TYPE_ICONS[account.type]
            return (
              <div key={account.id} className="flex items-center gap-3 px-4 py-3">
                <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted">
                  <Icon className="size-4 text-muted-foreground" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate font-medium">{account.name}</span>
                    {account.archived && <Badge variant="outline">Archived</Badge>}
                  </div>
                  <div className="text-sm text-muted-foreground">
                    {ACCOUNT_TYPE_LABELS[account.type]}
                    {account.mask && ` ··${account.mask}`}
                    {account.plaidItemId && ' · downloads from bank'}
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <Button variant="outline" size="sm" asChild>
                    <Link to={`/register/${account.id}`}>Register</Link>
                  </Button>
                  {!query && (
                    <>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Move up"
                        disabled={index === 0}
                        onClick={() => {
                          const ids = moveId(visible, index, -1)
                          if (ids) reorder.mutate(ids)
                        }}
                      >
                        <ArrowUp />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Move down"
                        disabled={index === visible.length - 1}
                        onClick={() => {
                          const ids = moveId(visible, index, 1)
                          if (ids) reorder.mutate(ids)
                        }}
                      >
                        <ArrowDown />
                      </Button>
                    </>
                  )}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${account.name}`}>
                        <MoreHorizontal />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem
                        onClick={() => {
                          setEditing(account)
                          setDialogOpen(true)
                        }}
                      >
                        <Pencil /> Edit
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={() => update.mutate({ id: account.id, archived: !account.archived })}
                      >
                        {account.archived ? <ArchiveRestore /> : <Archive />}
                        {account.archived ? 'Unarchive' : 'Archive'}
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem variant="destructive" onClick={() => setDeleting(account)}>
                        <Trash2 /> Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>
            )
          })}
        </Card>
      )}

      <AccountDialog open={dialogOpen} onOpenChange={setDialogOpen} account={editing} />
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(open) => !open && setDeleting(undefined)}
        title={`Delete ${deleting?.name}?`}
        description="Its register entries and downloads are deleted too, and payees and budget lines using it will show no account. To keep history, archive it instead."
        onConfirm={() => deleting && remove.mutate(deleting.id)}
      />
    </div>
  )
}
