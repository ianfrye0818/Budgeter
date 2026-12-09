import { useState, type FormEvent } from 'react'

import { MoneyInput } from '@/components/money-input'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { accountHooks } from '@/features/accounts/api'
import { formatCents } from '@shared/money'
import { todayISO } from '@shared/dates'
import type { PlaidItem, PlaidLinkedAccount } from '@shared/types'

import { useMapAccount } from './api'

const owed = (type: string) => type === 'credit' || type === 'loan'

/**
 * Choose which register a bank account feeds and where that register starts.
 * The default (today, at the bank's balance) needs nothing typed in.
 */
export function MapAccountDialog({
  item,
  account,
  onOpenChange,
}: {
  item: PlaidItem | undefined
  account: PlaidLinkedAccount | undefined
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Dialog open={!!account} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {item && account && <MapForm key={account.plaidAccountId} item={item} account={account} onDone={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function MapForm({ item, account, onDone }: { item: PlaidItem; account: PlaidLinkedAccount; onDone: () => void }) {
  const { data: accounts = [] } = accountHooks.useList()
  const map = useMapAccount()
  const [target, setTarget] = useState(account.accountId ? String(account.accountId) : 'new')
  const [name, setName] = useState(`${item.institutionName ?? 'Bank'} ${account.name}${account.mask ? ` ${account.mask}` : ''}`.slice(0, 80))
  const existing = accounts.find((a) => String(a.id) === target)
  const [start, setStart] = useState<'today' | 'date'>(existing?.registerStartDate ? 'date' : 'today')
  const [date, setDate] = useState(existing?.registerStartDate ?? todayISO())
  // Entered the way the bank shows it (cards: amount owed, positive).
  const [opening, setOpening] = useState<number | null>(existing?.registerStartDate ? Math.abs(existing.openingBalanceCents) : null)
  const sign = owed(account.type) ? -1 : 1

  function submit(e: FormEvent) {
    e.preventDefault()
    map.mutate(
      {
        itemId: item.id,
        plaidAccountId: account.plaidAccountId,
        accountId: target === 'none' ? null : target === 'new' ? 'new' : Number(target),
        name: target === 'new' ? name : undefined,
        ...(start === 'date' ? { registerStartDate: date, openingBalanceCents: sign * (opening ?? 0) } : { registerStartDate: todayISO() }),
      },
      { onSuccess: onDone },
    )
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>
          {account.name}
          {account.mask && ` ··${account.mask}`}
        </DialogTitle>
        <DialogDescription>
          {account.balanceCents !== null && `The bank shows ${formatCents(sign * account.balanceCents)}${owed(account.type) ? ' owed' : ''}. `}
          Downloads from this account go into the register you choose.
        </DialogDescription>
      </DialogHeader>
      <div className="grid gap-2">
        <Label htmlFor="map-target">Register</Label>
        <Select value={target} onValueChange={setTarget}>
          <SelectTrigger id="map-target" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="new">New account</SelectItem>
            {accounts
              .filter((a) => !a.archived)
              .map((a) => (
                <SelectItem key={a.id} value={String(a.id)}>
                  {a.name}
                </SelectItem>
              ))}
            {account.accountId && <SelectItem value="none">Don’t download this account</SelectItem>}
          </SelectContent>
        </Select>
      </div>
      {target === 'new' && (
        <div className="grid gap-2">
          <Label htmlFor="map-name">Account name</Label>
          <Input id="map-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} />
        </div>
      )}
      {target !== 'none' && (
        <div className="grid gap-2">
          <Label>Start the register</Label>
          <ToggleGroup type="single" variant="outline" value={start} onValueChange={(v) => v && setStart(v as 'today' | 'date')}>
            <ToggleGroupItem value="today">Today, at the bank’s balance</ToggleGroupItem>
            <ToggleGroupItem value="date">On a date I choose</ToggleGroupItem>
          </ToggleGroup>
          {start === 'date' && (
            <div className="grid grid-cols-2 gap-2">
              <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Start date" required />
              <MoneyInput value={opening} onChange={setOpening} aria-label={owed(account.type) ? 'Balance owed that day' : 'Balance that day'} placeholder="Balance that day" />
            </div>
          )}
          <p className="text-xs text-muted-foreground">Bank transactions dated before the start are ignored, so they don’t duplicate what you already have.</p>
        </div>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={map.isPending}>
          Save
        </Button>
      </DialogFooter>
    </form>
  )
}
