import {
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowUp,
  FolderPlus,
  MoreHorizontal,
  Pencil,
  PiggyBank,
  Plus,
  Trash2,
  Users,
} from 'lucide-react'
import { useMemo, useState } from 'react'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { EmptyState } from '@/components/empty-state'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardHeader, CardTitle } from '@/components/ui/card'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { accountHooks } from '@/features/accounts/api'
import { moveId } from '@/lib/crud'
import { dueLabel } from '@/lib/format'
import { formatCents, sumCents } from '@shared/money'
import { typicalMonthlyCents } from '@shared/planning'
import type { Category, Payee } from '@shared/types'

import { categoryHooks, payeeHooks } from './api'
import { CategoryDialog } from './category-dialog'
import { PayeeDialog } from './payee-dialog'

type Deleting = { kind: 'payee'; item: Payee } | { kind: 'category'; item: Category }

export function PayeesPage() {
  const categoriesQuery = categoryHooks.useList()
  const payeesQuery = payeeHooks.useList()
  const { data: accounts = [] } = accountHooks.useList()
  const updatePayee = payeeHooks.useUpdate()
  const updateCategory = categoryHooks.useUpdate()
  const removePayee = payeeHooks.useRemove()
  const removeCategory = categoryHooks.useRemove()
  const reorderPayees = payeeHooks.useReorder()
  const reorderCategories = categoryHooks.useReorder()

  const [showArchived, setShowArchived] = useState(false)
  const [payeeDialog, setPayeeDialog] = useState<{ open: boolean; payee?: Payee; categoryId?: number }>({
    open: false,
  })
  const [categoryDialog, setCategoryDialog] = useState<{ open: boolean; category?: Category }>({ open: false })
  const [deleting, setDeleting] = useState<Deleting>()

  const accountName = useMemo(() => new Map(accounts.map((a) => [a.id, a.name])), [accounts])
  const categories = (categoriesQuery.data ?? []).filter((c) => showArchived || !c.archived)
  const allPayees = payeesQuery.data ?? []
  const archivedCount =
    allPayees.filter((p) => p.archived).length + (categoriesQuery.data ?? []).filter((c) => c.archived).length

  const payeesIn = (categoryId: number) =>
    allPayees.filter((p) => p.categoryId === categoryId && (showArchived || !p.archived))

  const monthlyTotal = sumCents(allPayees.filter((p) => !p.archived).map(typicalMonthlyCents))
  const isLoading = categoriesQuery.isLoading || payeesQuery.isLoading

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title="Payees"
        description="Everything you budget for, grouped by category. Typical amounts and due days help fill each month's plan."
        actions={
          <>
            <Button variant="outline" onClick={() => setCategoryDialog({ open: true })}>
              <FolderPlus /> Add category
            </Button>
            <Button onClick={() => setPayeeDialog({ open: true })} disabled={!categories.length}>
              <Plus /> Add payee
            </Button>
          </>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm text-muted-foreground">
          Typical month: <span title="Per-payday amounts are counted about 4.33 times a month" className="font-medium text-foreground tabular-nums">{formatCents(monthlyTotal)}</span>
        </div>
        {archivedCount > 0 && (
          <div className="flex items-center gap-2">
            <Switch id="show-archived" checked={showArchived} onCheckedChange={setShowArchived} />
            <Label htmlFor="show-archived" className="text-muted-foreground">
              Show archived ({archivedCount})
            </Label>
          </div>
        )}
      </div>

      {isLoading ? (
        <div className="space-y-4">
          {[0, 1].map((i) => (
            <Skeleton key={i} className="h-40 w-full rounded-xl" />
          ))}
        </div>
      ) : categories.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No categories yet"
          description="Create a category like Housing or Utilities, then add payees to it."
          action={
            <Button onClick={() => setCategoryDialog({ open: true })}>
              <FolderPlus /> Add category
            </Button>
          }
        />
      ) : (
        <div className="space-y-4">
          {categories.map((category, catIndex) => {
            const payees = payeesIn(category.id)
            const subtotal = sumCents(payees.filter((p) => !p.archived).map(typicalMonthlyCents))
            return (
              <Card key={category.id} className="gap-0 py-0">
                <CardHeader className="border-b py-3!">
                  <CardTitle className="flex items-center gap-2 text-base">
                    {category.name}
                    {category.archived && <Badge variant="outline">Archived</Badge>}
                    <span className="text-sm font-normal text-muted-foreground tabular-nums">
                      {formatCents(subtotal)}/mo
                    </span>
                  </CardTitle>
                  <CardAction className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setPayeeDialog({ open: true, categoryId: category.id })}
                    >
                      <Plus /> Payee
                    </Button>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${category.name}`}>
                          <MoreHorizontal />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => setCategoryDialog({ open: true, category })}>
                          <Pencil /> Rename
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          disabled={catIndex === 0}
                          onClick={() => {
                            const ids = moveId(categories, catIndex, -1)
                            if (ids) reorderCategories.mutate(ids)
                          }}
                        >
                          <ArrowUp /> Move up
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          disabled={catIndex === categories.length - 1}
                          onClick={() => {
                            const ids = moveId(categories, catIndex, 1)
                            if (ids) reorderCategories.mutate(ids)
                          }}
                        >
                          <ArrowDown /> Move down
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() => updateCategory.mutate({ id: category.id, archived: !category.archived })}
                        >
                          {category.archived ? <ArchiveRestore /> : <Archive />}
                          {category.archived ? 'Unarchive' : 'Archive'}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          variant="destructive"
                          onClick={() => setDeleting({ kind: 'category', item: category })}
                        >
                          <Trash2 /> Delete
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </CardAction>
                </CardHeader>

                {payees.length === 0 ? (
                  <p className="px-6 py-4 text-sm text-muted-foreground">No payees in this category yet.</p>
                ) : (
                  <ul className="divide-y">
                    {payees.map((payee, index) => (
                      <li key={payee.id} className="group flex items-center gap-3 px-6 py-2.5">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              className="truncate text-left font-medium hover:underline"
                              onClick={() => setPayeeDialog({ open: true, payee })}
                            >
                              {payee.name}
                            </button>
                            {payee.isFund && (
                              <Badge variant="secondary" className="gap-1">
                                <PiggyBank className="size-3" /> Fund
                              </Badge>
                            )}
                            {payee.archived && <Badge variant="outline">Archived</Badge>}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {[
                              payee.defaultAccountId && accountName.get(payee.defaultAccountId),
                              dueLabel(payee),
                              payee.defaultMode === 'yearly' &&
                                (payee.yearlyPlan === 'save' ? 'saving monthly' : 'paid in full when due'),
                            ]
                              .filter(Boolean)
                              .join(' · ') || ' '}
                          </div>
                        </div>
                        <div className="text-right text-sm tabular-nums">
                          {payee.defaultAmountCents ? (
                            <>
                              {formatCents(payee.defaultAmountCents)}
                              <span className="text-xs text-muted-foreground">
                                {{ per_payday: '/payday', monthly: '/mo', yearly: '/yr' }[payee.defaultMode]}
                              </span>
                            </>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </div>
                        <div className="flex items-center gap-0.5 opacity-60 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            aria-label="Move up"
                            disabled={index === 0}
                            onClick={() => {
                              const ids = moveId(payees, index, -1)
                              if (ids) reorderPayees.mutate(ids)
                            }}
                          >
                            <ArrowUp />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            aria-label="Move down"
                            disabled={index === payees.length - 1}
                            onClick={() => {
                              const ids = moveId(payees, index, 1)
                              if (ids) reorderPayees.mutate(ids)
                            }}
                          >
                            <ArrowDown />
                          </Button>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="icon-xs" aria-label={`Actions for ${payee.name}`}>
                                <MoreHorizontal />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onClick={() => setPayeeDialog({ open: true, payee })}>
                                <Pencil /> Edit
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onClick={() => updatePayee.mutate({ id: payee.id, archived: !payee.archived })}
                              >
                                {payee.archived ? <ArchiveRestore /> : <Archive />}
                                {payee.archived ? 'Unarchive' : 'Archive'}
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                variant="destructive"
                                onClick={() => setDeleting({ kind: 'payee', item: payee })}
                              >
                                <Trash2 /> Delete
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            )
          })}
        </div>
      )}

      <PayeeDialog
        open={payeeDialog.open}
        onOpenChange={(open) => setPayeeDialog((s) => ({ ...s, open }))}
        payee={payeeDialog.payee}
        defaultCategoryId={payeeDialog.categoryId}
      />
      <CategoryDialog
        open={categoryDialog.open}
        onOpenChange={(open) => setCategoryDialog((s) => ({ ...s, open }))}
        category={categoryDialog.category}
      />
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(open) => !open && setDeleting(undefined)}
        title={`Delete ${deleting?.item.name}?`}
        description={
          deleting?.kind === 'category'
            ? 'Only empty categories can be deleted.'
            : 'Payees with budget history can only be archived, so past months stay intact.'
        }
        onConfirm={() => {
          if (!deleting) return
          if (deleting.kind === 'payee') removePayee.mutate(deleting.item.id)
          else removeCategory.mutate(deleting.item.id)
        }}
      />
    </div>
  )
}
