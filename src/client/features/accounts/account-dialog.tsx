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
import { ACCOUNT_TYPES, type Account, type AccountType } from '@shared/types'

import { ACCOUNT_TYPE_LABELS, accountHooks } from './api'

/** Create (account = undefined) or edit an account. */
export function AccountDialog({
  open,
  onOpenChange,
  account,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  account?: Account
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {/* Keyed so the form resets each time it opens */}
        {open && <AccountForm key={account?.id ?? 'new'} account={account} onDone={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function AccountForm({ account, onDone }: { account?: Account; onDone: () => void }) {
  const [name, setName] = useState(account?.name ?? '')
  const [type, setType] = useState<AccountType>(account?.type ?? 'checking')
  const [startDate, setStartDate] = useState(account?.registerStartDate ?? '')
  const owed = type === 'credit' || type === 'loan'
  // Typed the way the bank shows it: cards and loans as the amount owed (stored negative).
  const [opening, setOpening] = useState<number | null>(() => {
    if (!account?.openingBalanceCents) return null
    return account.type === 'credit' || account.type === 'loan' ? -account.openingBalanceCents : account.openingBalanceCents
  })
  const openingCents = owed ? -(opening ?? 0) : (opening ?? 0)
  const create = accountHooks.useCreate()
  const update = accountHooks.useUpdate()
  const saving = create.isPending || update.isPending

  function submit(e: FormEvent) {
    e.preventDefault()
    const input = { name, type, registerStartDate: startDate || null, openingBalanceCents: openingCents }
    if (account) update.mutate({ id: account.id, ...input }, { onSuccess: onDone })
    else create.mutate(input, { onSuccess: onDone })
  }

  return (
    <form onSubmit={submit} className="grid gap-5">
      <DialogHeader>
        <DialogTitle>{account ? 'Edit account' : 'New account'}</DialogTitle>
        <DialogDescription>A bank account or card that bills get paid from.</DialogDescription>
      </DialogHeader>
      <div className="grid gap-2">
        <Label htmlFor="account-name">Name</Label>
        <Input
          id="account-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Acme Bank Checking"
          autoFocus
          required
        />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="account-type">Type</Label>
        <Select value={type} onValueChange={(v) => setType(v as AccountType)}>
          <SelectTrigger id="account-type" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ACCOUNT_TYPES.map((t) => (
              <SelectItem key={t} value={t}>
                {ACCOUNT_TYPE_LABELS[t]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-2">
          <Label htmlFor="account-start">Register starts</Label>
          <Input id="account-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="account-opening">{owed ? 'Owed that day' : 'Balance that day'}</Label>
          <MoneyInput id="account-opening" value={opening} onChange={setOpening} />
        </div>
      </div>
      <p className="-mt-2 text-xs text-muted-foreground">
        The register’s balance builds from here. Downloaded transactions before this date are ignored.
      </p>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={saving || !name.trim()}>
          {account ? 'Save' : 'Add account'}
        </Button>
      </DialogFooter>
    </form>
  )
}
