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
import { PayeeSelect } from '@/features/payees/payee-select'
import { formatDate, todayISO } from '@shared/dates'
import { formatCents } from '@shared/money'
import type { Debt } from '@shared/types'

import { debtHooks, useAddSnapshot } from './api'

/** Add or edit a debt. New debts record their current balance as the first snapshot. */
export function DebtDialog({
  open,
  onOpenChange,
  debt,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  debt?: Debt
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {open && <DebtForm key={debt?.id ?? 'new'} debt={debt} onDone={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function DebtForm({ debt, onDone }: { debt?: Debt; onDone: () => void }) {
  const create = debtHooks.useCreate()
  const update = debtHooks.useUpdate()
  const [name, setName] = useState(debt?.name ?? '')
  const [balance, setBalance] = useState<number | null>(null)
  const [balanceDate, setBalanceDate] = useState(todayISO())
  const [minPayment, setMinPayment] = useState<number | null>(debt?.minPaymentCents ?? null)
  const [apr, setApr] = useState(debt?.aprBps != null ? String(debt.aprBps / 100) : '')
  const [payeeId, setPayeeId] = useState<number | undefined>(debt?.payeeId ?? undefined)

  const aprNumber = apr.trim() === '' ? null : Number(apr)
  const aprInvalid = aprNumber !== null && (!Number.isFinite(aprNumber) || aprNumber < 0 || aprNumber > 100)

  function submit(e: FormEvent) {
    e.preventDefault()
    const input = {
      name,
      minPaymentCents: minPayment ?? 0,
      aprBps: aprNumber === null ? null : Math.round(aprNumber * 100),
      payeeId: payeeId ?? null,
    }
    if (debt) update.mutate({ id: debt.id, ...input }, { onSuccess: onDone })
    else create.mutate({ ...input, balanceCents: balance ?? 0, balanceDate }, { onSuccess: onDone })
  }

  return (
    <form onSubmit={submit} className="grid gap-5">
      <DialogHeader>
        <DialogTitle>{debt ? 'Edit debt' : 'New debt'}</DialogTitle>
        <DialogDescription>Link it to a payee and payments you budget for it lower the balance automatically.</DialogDescription>
      </DialogHeader>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-2 sm:col-span-2">
          <Label htmlFor="debt-name">Name</Label>
          <Input id="debt-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Minivan" autoFocus required />
        </div>
        {!debt && (
          <>
            <div className="grid gap-2">
              <Label htmlFor="debt-balance">Payoff balance</Label>
              <MoneyInput id="debt-balance" value={balance} onChange={setBalance} placeholder="0" />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="debt-balance-date">As of</Label>
              <Input id="debt-balance-date" type="date" value={balanceDate} onChange={(e) => setBalanceDate(e.target.value)} required />
            </div>
          </>
        )}
        <div className="grid gap-2">
          <Label htmlFor="debt-min">Minimum payment / month</Label>
          <MoneyInput id="debt-min" value={minPayment} onChange={setMinPayment} placeholder="0" />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="debt-apr">Interest rate (APR %)</Label>
          <Input
            id="debt-apr"
            inputMode="decimal"
            value={apr}
            onChange={(e) => setApr(e.target.value)}
            placeholder="Optional, e.g. 24.99"
            aria-invalid={aprInvalid || undefined}
          />
        </div>
        <div className="grid gap-2 sm:col-span-2">
          <Label htmlFor="debt-payee">Paid through payee</Label>
          <PayeeSelect id="debt-payee" value={payeeId} onChange={setPayeeId} allLabel="Not linked" />
        </div>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={!name.trim() || aprInvalid || create.isPending || update.isPending}>
          {debt ? 'Save' : 'Add debt'}
        </Button>
      </DialogFooter>
    </form>
  )
}

/** Record the payoff balance from a statement. */
export function SnapshotDialog({ debt, onOpenChange }: { debt?: Debt; onOpenChange: (open: boolean) => void }) {
  const add = useAddSnapshot()
  const [date, setDate] = useState(todayISO())
  const [balance, setBalance] = useState<number | null>(null)

  return (
    <Dialog
      open={!!debt}
      onOpenChange={(o) => {
        if (o) {
          setDate(todayISO())
          setBalance(null)
        }
        onOpenChange(o)
      }}
    >
      <DialogContent className="sm:max-w-sm">
        {debt && (
          <form
            className="grid gap-5"
            onSubmit={(e) => {
              e.preventDefault()
              add.mutate({ debtId: debt.id, date, balanceCents: balance ?? 0 }, { onSuccess: () => onOpenChange(false) })
            }}
          >
            <DialogHeader>
              <DialogTitle>Update {debt.name}</DialogTitle>
              <DialogDescription>
                Enter the payoff balance from a statement. Currently {formatCents(debt.balanceCents)}
                {debt.balanceAsOf && ` (from ${formatDate(debt.balanceAsOf, { month: 'short', day: 'numeric', year: 'numeric' })} minus payments since)`}.
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label htmlFor="snap-balance">Balance</Label>
                <MoneyInput id="snap-balance" value={balance} onChange={setBalance} autoFocus />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="snap-date">As of</Label>
                <Input id="snap-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={balance === null || add.isPending}>
                Save balance
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
