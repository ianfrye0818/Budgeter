import { useState, type FormEvent } from 'react'

import { MoneyInput } from '@/components/money-input'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { accountHooks } from '@/features/accounts/api'
import { payeeHooks } from '@/features/payees/api'
import { PayeeSelect } from '@/features/payees/payee-select'
import { usePlan } from '@/features/plan/api'
import { formatDate, isValidISODate, monthOf, todayISO } from '@shared/dates'
import type { Transaction } from '@shared/types'

import { useCreateTransaction, useUpdateTransaction } from './api'

const AUTO = 'auto'
const DEFAULT = 'default'
const NONE = 'none'

export type TransactionDefaults = { date?: string; payeeId?: number; paydayId?: number }

/** Add or edit one transaction. */
export function TransactionDialog({
  open,
  onOpenChange,
  transaction,
  defaults,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  transaction?: Transaction
  defaults?: TransactionDefaults
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {open && (
          <TransactionForm
            key={transaction?.id ?? 'new'}
            transaction={transaction}
            defaults={defaults}
            onDone={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function TransactionForm({
  transaction,
  defaults,
  onDone,
}: {
  transaction?: Transaction
  defaults?: TransactionDefaults
  onDone: () => void
}) {
  const { data: accounts = [] } = accountHooks.useList()
  const { data: payees = [] } = payeeHooks.useList()
  const create = useCreateTransaction()
  const update = useUpdateTransaction()

  const [date, setDate] = useState(transaction?.date ?? defaults?.date ?? todayISO())
  const [payeeId, setPayeeId] = useState<number | undefined>(transaction?.payeeId ?? defaults?.payeeId)
  const [amount, setAmount] = useState<number | null>(transaction?.amountCents ?? null)
  const [accountId, setAccountId] = useState(
    transaction ? (transaction.accountId ? String(transaction.accountId) : NONE) : DEFAULT,
  )
  const [paydayId, setPaydayId] = useState(
    transaction ? String(transaction.paydayId) : defaults?.paydayId ? String(defaults.paydayId) : AUTO,
  )
  const [memo, setMemo] = useState(transaction?.memo ?? '')

  const month = isValidISODate(date) ? monthOf(date) : ''
  const { data: plan } = usePlan(month)
  const monthPaydays = plan?.paydays ?? []
  // Keep an explicit payday only if it's in the chosen date's month.
  const paydayValue = paydayId !== AUTO && monthPaydays.some((p) => String(p.id) === paydayId) ? paydayId : AUTO
  const payee = payees.find((p) => p.id === payeeId)
  const payeeAccount = accounts.find((a) => a.id === payee?.defaultAccountId)

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!payeeId || !amount) return
    const input = {
      date,
      payeeId,
      amountCents: amount,
      memo,
      paydayId: paydayValue === AUTO ? undefined : Number(paydayValue),
      ...(accountId === DEFAULT ? {} : { accountId: accountId === NONE ? null : Number(accountId) }),
    }
    if (transaction) update.mutate({ id: transaction.id, ...input }, { onSuccess: onDone })
    else create.mutate(input, { onSuccess: onDone })
  }

  return (
    <form onSubmit={submit} className="grid gap-5">
      <DialogHeader>
        <DialogTitle>{transaction ? 'Edit transaction' : 'Log a transaction'}</DialogTitle>
        <DialogDescription>Counts toward the payee’s actual for its payday. Use a negative amount for a refund.</DialogDescription>
      </DialogHeader>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-2">
          <Label htmlFor="txn-date">Date</Label>
          <Input id="txn-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="txn-amount">Amount</Label>
          <MoneyInput id="txn-amount" value={amount} onChange={setAmount} autoFocus={!!defaults?.payeeId} />
        </div>
        <div className="grid gap-2 sm:col-span-2">
          <Label htmlFor="txn-payee">Payee</Label>
          <PayeeSelect id="txn-payee" value={payeeId} onChange={setPayeeId} />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="txn-account">Paid from</Label>
          <Select value={accountId} onValueChange={setAccountId}>
            <SelectTrigger id="txn-account" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {!transaction && (
                <SelectItem value={DEFAULT}>{payeeAccount ? `Usual (${payeeAccount.name})` : 'Usual account'}</SelectItem>
              )}
              <SelectItem value={NONE}>No account</SelectItem>
              {accounts
                .filter((a) => !a.archived || String(a.id) === accountId)
                .map((a) => (
                  <SelectItem key={a.id} value={String(a.id)}>
                    {a.name}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-2">
          <Label htmlFor="txn-payday">From payday</Label>
          <Select value={paydayValue} onValueChange={setPaydayId} disabled={!monthPaydays.length}>
            <SelectTrigger id="txn-payday" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={AUTO}>Automatic</SelectItem>
              {monthPaydays.map((p) => (
                <SelectItem key={p.id} value={String(p.id)}>
                  {formatDate(p.date)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-2 sm:col-span-2">
          <Label htmlFor="txn-memo">Memo</Label>
          <Input id="txn-memo" value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="Optional" />
        </div>
      </div>
      {month && plan === null && (
        <p className="text-sm text-warning">That month hasn’t been started yet. Start it on the Weekly Plan first.</p>
      )}

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={!payeeId || !amount || create.isPending || update.isPending || plan === null}>
          {transaction ? 'Save' : 'Add'}
        </Button>
      </DialogFooter>
    </form>
  )
}
