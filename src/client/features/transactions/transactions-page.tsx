import { ArrowLeftRight, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { EmptyState } from '@/components/empty-state'
import { PageHeader } from '@/components/page-header'
import { SearchInput } from '@/components/search-input'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { accountHooks } from '@/features/accounts/api'
import { categoryHooks, payeeHooks } from '@/features/payees/api'
import { PayeeSelect } from '@/features/payees/payee-select'
import { usePlan } from '@/features/plan/api'
import { MonthSwitcher } from '@/features/plan/month-switcher'
import { plural } from '@/lib/format'
import { matchesSearch, parseSearch } from '@/lib/search'
import { cn } from '@/lib/utils'
import { currentMonth, formatDate, formatMonth, todayISO, YEAR_MONTH_RE, type YearMonth } from '@shared/dates'
import { formatCents, sumCents } from '@shared/money'
import type { Transaction } from '@shared/types'

import { useDeleteTransaction, useTransactions } from './api'
import { TransactionDialog } from './transaction-dialog'

const ALL = '__all'

/** /transactions/:month — every logged purchase in a month. */
export function TransactionsPage() {
  const params = useParams()
  const navigate = useNavigate()
  const month: YearMonth = params.month && YEAR_MONTH_RE.test(params.month) ? params.month : currentMonth()

  const [payeeId, setPayeeId] = useState<number>()
  const [accountId, setAccountId] = useState<number>()
  const { data: plan } = usePlan(month)
  const [filter, setFilter] = useState('')
  const query = useMemo(() => parseSearch(filter), [filter])
  const { data: monthRows = [], isLoading } = useTransactions({ month, payeeId, accountId }, plan !== null)
  const { data: accounts = [] } = accountHooks.useList()
  const { data: payees = [] } = payeeHooks.useList()
  const { data: categories = [] } = categoryHooks.useList()
  const remove = useDeleteTransaction()

  const [dialog, setDialog] = useState<{ open: boolean; transaction?: Transaction }>({ open: false })
  const [deleting, setDeleting] = useState<Transaction>()

  const payeeById = useMemo(() => new Map(payees.map((p) => [p.id, p])), [payees])
  const categoryName = useMemo(() => new Map(categories.map((c) => [c.id, c.name])), [categories])
  const accountName = useMemo(() => new Map(accounts.map((a) => [a.id, a.name])), [accounts])
  // Search: payee, category, account, memo, Quicken category, or amount (refunds match without the minus).
  const rows = query
    ? monthRows.filter((t) => {
        const payee = payeeById.get(t.payeeId)
        return matchesSearch(
          query,
          [
            payee?.name,
            payee && categoryName.get(payee.categoryId),
            t.accountId ? accountName.get(t.accountId) : null,
            t.memo,
            t.sourceCategory,
          ],
          [t.amountCents, Math.abs(t.amountCents)],
        )
      })
    : monthRows
  const filtered = !!(payeeId || accountId || query)
  const total = sumCents(rows.map((r) => r.amountCents))
  // Default new transactions to today if we're looking at this month, else the 1st payday.
  const defaultDate = month === currentMonth() ? todayISO() : (plan?.paydays[0]?.date ?? `${month}-01`)

  return (
    <div className="space-y-5">
      <PageHeader
        title="Transactions"
        description="Individual purchases. They add up into each payee’s actual for the payday they came out of."
        actions={
          <>
            <Button onClick={() => setDialog({ open: true })} disabled={!plan}>
              <Plus /> Log transaction
            </Button>
            <MonthSwitcher month={month} onChange={(ym) => navigate(`/transactions/${ym}`)} />
          </>
        }
      />

      {plan === null ? (
        <EmptyState
          icon={ArrowLeftRight}
          title={`${formatMonth(month)} hasn’t been started`}
          description="Start the month on the Weekly Plan, then log transactions against its paydays."
          action={
            <Button asChild>
              <Link to={`/budget/${month}`}>Go to Weekly Plan</Link>
            </Button>
          }
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <SearchInput value={filter} onChange={setFilter} placeholder="Search payee, memo or amount…" label="Search transactions" />
            <PayeeSelect value={payeeId} onChange={setPayeeId} allLabel="All payees" className="w-56" />
            <Select value={accountId ? String(accountId) : ALL} onValueChange={(v) => setAccountId(v === ALL ? undefined : Number(v))}>
              <SelectTrigger className="w-56" aria-label="Account">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All accounts</SelectItem>
                {accounts.map((a) => (
                  <SelectItem key={a.id} value={String(a.id)}>
                    {a.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {filtered && (
              <Button
                variant="ghost"
                onClick={() => {
                  setPayeeId(undefined)
                  setAccountId(undefined)
                  setFilter('')
                }}
              >
                Clear filters
              </Button>
            )}
          </div>

          {isLoading ? (
            <Skeleton className="h-64 rounded-xl" />
          ) : rows.length === 0 ? (
            <EmptyState
              icon={ArrowLeftRight}
              title="No transactions"
              description={
                filtered
                  ? 'Nothing matches these filters.'
                  : 'Log purchases here, or right-click a cell on the Weekly Plan. You can also just type totals in Actual view.'
              }
              action={
                <Button onClick={() => setDialog({ open: true })}>
                  <Plus /> Log transaction
                </Button>
              }
            />
          ) : (
            <Card className="py-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-4">Date</TableHead>
                    <TableHead>Payee</TableHead>
                    <TableHead>Payday</TableHead>
                    <TableHead>Account</TableHead>
                    <TableHead>Memo</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead className="w-10" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((t) => {
                    const payee = payeeById.get(t.payeeId)
                    return (
                      <TableRow key={t.id}>
                        <TableCell className="pl-4 whitespace-nowrap">{formatDate(t.date)}</TableCell>
                        <TableCell>
                          <div className="font-medium">{payee?.name}</div>
                          <div className="text-xs text-muted-foreground">{payee && categoryName.get(payee.categoryId)}</div>
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-muted-foreground">
                          {formatDate(t.paydayDate, { month: 'short', day: 'numeric' })}
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          {t.accountId ? accountName.get(t.accountId) : '—'}
                        </TableCell>
                        <TableCell className="max-w-64 text-muted-foreground">
                          <div className="truncate">{t.memo}</div>
                          {t.sourceCategory && (
                            <div className="truncate text-xs" title="Category in Quicken">
                              Quicken: {t.sourceCategory}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className={cn('text-right font-medium tabular-nums', t.amountCents < 0 && 'text-success')}>
                          {formatCents(t.amountCents)}
                        </TableCell>
                        <TableCell className="pr-2">
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="icon-sm" aria-label="Transaction actions">
                                <MoreHorizontal />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onClick={() => setDialog({ open: true, transaction: t })}>
                                <Pencil /> Edit
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem variant="destructive" onClick={() => setDeleting(t)}>
                                <Trash2 /> Delete
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
                <TableFooter>
                  <TableRow>
                    <TableCell className="pl-4" colSpan={5}>
                      {plural(rows.length, 'transaction')}
                    </TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">{formatCents(total)}</TableCell>
                    <TableCell />
                  </TableRow>
                </TableFooter>
              </Table>
            </Card>
          )}
        </>
      )}

      <TransactionDialog
        open={dialog.open}
        onOpenChange={(open) => setDialog((s) => ({ ...s, open }))}
        transaction={dialog.transaction}
        defaults={{ date: defaultDate, payeeId }}
      />
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(undefined)}
        title="Delete this transaction?"
        description={deleting && `${formatCents(deleting.amountCents)} on ${formatDate(deleting.date)}.`}
        onConfirm={() => deleting && remove.mutate(deleting.id)}
      />
    </div>
  )
}
