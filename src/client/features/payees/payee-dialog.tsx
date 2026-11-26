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
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { accountHooks, groupAccountsByType } from '@/features/accounts/api'
import { cn } from '@/lib/utils'
import { formatCents } from '@shared/money'
import type { Category, DefaultMode, Payee, YearlyPlan } from '@shared/types'

import { categoryHooks, payeeHooks } from './api'

const NONE = 'none'

const MONTH_NAMES = Array.from({ length: 12 }, (_, i) =>
  new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' }).format(Date.UTC(2026, i, 1)),
)

export function PayeeDialog({
  open,
  onOpenChange,
  payee,
  defaultCategoryId,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  payee?: Payee
  defaultCategoryId?: number
}) {
  const { data: categories = [] } = categoryHooks.useList()
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        {open && (
          <PayeeForm
            key={payee?.id ?? 'new'}
            payee={payee}
            categories={categories}
            defaultCategoryId={defaultCategoryId}
            onDone={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function PayeeForm({
  payee,
  categories,
  defaultCategoryId,
  onDone,
}: {
  payee?: Payee
  categories: Category[]
  defaultCategoryId?: number
  onDone: () => void
}) {
  const { data: accounts = [] } = accountHooks.useList()
  const create = payeeHooks.useCreate()
  const update = payeeHooks.useUpdate()

  const [name, setName] = useState(payee?.name ?? '')
  const [categoryId, setCategoryId] = useState(
    String(payee?.categoryId ?? defaultCategoryId ?? categories.find((c) => !c.archived)?.id ?? ''),
  )
  const [amount, setAmount] = useState<number | null>(payee?.defaultAmountCents ?? null)
  const [mode, setMode] = useState<DefaultMode>(payee?.defaultMode ?? 'monthly')
  const [dueDay, setDueDay] = useState(payee?.dueDay ? String(payee.dueDay) : '')
  const [dueMonth, setDueMonth] = useState(payee?.dueMonth ? String(payee.dueMonth) : '')
  const [yearlyPlan, setYearlyPlan] = useState<YearlyPlan>(payee?.yearlyPlan ?? 'save')
  const [accountId, setAccountId] = useState(payee?.defaultAccountId ? String(payee.defaultAccountId) : NONE)
  const [isFund, setIsFund] = useState(payee?.isFund ?? false)
  const [opening, setOpening] = useState<number | null>(payee?.fundOpeningCents ?? null)
  const [openingDate, setOpeningDate] = useState(payee?.fundOpeningDate ?? '')
  const [notes, setNotes] = useState(payee?.notes ?? '')

  const dueDayNumber = dueDay ? Number(dueDay) : null
  const dueDayInvalid = dueDayNumber !== null && !(Number.isInteger(dueDayNumber) && dueDayNumber >= 1 && dueDayNumber <= 31)

  const yearly = mode === 'yearly'

  function chooseMode(next: DefaultMode) {
    setMode(next)
    if (next === 'yearly' && yearlyPlan === 'save') setIsFund(true)
  }

  function chooseYearlyPlan(plan: YearlyPlan) {
    setYearlyPlan(plan)
    // Saving up month by month is exactly what a sinking fund tracks.
    if (plan === 'save') setIsFund(true)
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    const input = {
      name,
      categoryId: Number(categoryId),
      defaultAmountCents: amount ?? 0,
      defaultMode: mode,
      dueDay: dueDayNumber,
      dueMonth: yearly ? Number(dueMonth) : null,
      yearlyPlan,
      defaultAccountId: accountId === NONE ? null : Number(accountId),
      isFund,
      fundOpeningCents: isFund ? (opening ?? 0) : 0,
      fundOpeningDate: isFund && openingDate ? openingDate : null,
      notes,
    }
    if (payee) update.mutate({ id: payee.id, ...input }, { onSuccess: onDone })
    else create.mutate(input, { onSuccess: onDone })
  }

  const accountGroups = groupAccountsByType(accounts.filter((a) => !a.archived || String(a.id) === accountId))
  const activeCategories = categories
    .filter((c) => !c.archived || String(c.id) === categoryId)
    .sort((a, b) => a.name.localeCompare(b.name))

  return (
    <form onSubmit={submit} className="grid gap-5">
      <DialogHeader>
        <DialogTitle>{payee ? 'Edit payee' : 'New payee'}</DialogTitle>
        <DialogDescription>A bill, a spending bucket, or a sinking fund you set money aside for.</DialogDescription>
      </DialogHeader>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-2 sm:col-span-2">
          <Label htmlFor="payee-name">Name</Label>
          <Input
            id="payee-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Rent"
            autoFocus
            required
          />
        </div>

        <div className="grid gap-2">
          <Label htmlFor="payee-category">Category</Label>
          <Select value={categoryId} onValueChange={setCategoryId}>
            <SelectTrigger id="payee-category" className="w-full">
              <SelectValue placeholder="Choose…" />
            </SelectTrigger>
            <SelectContent>
              {activeCategories.map((c) => (
                <SelectItem key={c.id} value={String(c.id)}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="grid gap-2">
          <Label htmlFor="payee-account">Paid from</Label>
          <Select value={accountId} onValueChange={setAccountId}>
            <SelectTrigger id="payee-account" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>No default account</SelectItem>
              {accountGroups.map((g) => (
                <SelectGroup key={g.type}>
                  <SelectSeparator />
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
        </div>

        <div className="grid gap-2">
          <Label htmlFor="payee-amount">Typical amount</Label>
          <MoneyInput id="payee-amount" value={amount} onChange={setAmount} placeholder="0" />
        </div>

        <div className="grid gap-2">
          <Label htmlFor="payee-mode">Amount is</Label>
          <Select value={mode} onValueChange={(v) => chooseMode(v as DefaultMode)}>
            <SelectTrigger id="payee-mode" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="monthly">Per month</SelectItem>
              <SelectItem value="per_payday">Per payday</SelectItem>
              <SelectItem value="yearly">Per year</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <p className="-mt-2 text-xs text-muted-foreground sm:col-span-2">
          {mode === 'monthly'
            ? 'Split across the paydays before the due day (like rent or a car payment).'
            : mode === 'per_payday'
              ? 'The same amount comes out of every payday (like groceries or gas).'
              : 'Paid once a year (like car taxes or an annual subscription).'}
        </p>

        {yearly && (
          <div className="grid gap-2">
            <Label htmlFor="payee-due-month">Due month</Label>
            <Select value={dueMonth} onValueChange={setDueMonth}>
              <SelectTrigger id="payee-due-month" className="w-full">
                <SelectValue placeholder="Choose…" />
              </SelectTrigger>
              <SelectContent>
                {MONTH_NAMES.map((m, i) => (
                  <SelectItem key={m} value={String(i + 1)}>
                    {m}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        <div className={yearly ? 'grid gap-2' : 'grid gap-2 sm:col-span-2'}>
          <Label htmlFor="payee-due">{yearly ? 'Due day' : 'Due day of month'}</Label>
          <Input
            id="payee-due"
            inputMode="numeric"
            value={dueDay}
            onChange={(e) => setDueDay(e.target.value.replace(/\D/g, ''))}
            placeholder="Optional, 1–31"
            aria-invalid={dueDayInvalid || undefined}
          />
        </div>

        {yearly && (
          <div className="grid gap-2 sm:col-span-2" role="radiogroup" aria-label="How to budget it">
            <Label>How to budget it</Label>
            {(
              [
                {
                  value: 'save',
                  title: 'Save a bit every month',
                  description: `${amount ? formatCents(Math.round(amount / 12)) : 'A twelfth'} a month goes into a sinking fund, then the bill is paid from it.`,
                },
                {
                  value: 'lump',
                  title: 'Pay it all in the month it’s due',
                  description: 'The whole amount is planned in the due month, split over the paydays before the due day.',
                },
              ] as const
            ).map((o) => (
              <button
                key={o.value}
                type="button"
                role="radio"
                aria-checked={yearlyPlan === o.value}
                onClick={() => chooseYearlyPlan(o.value)}
                className={cn(
                  'rounded-lg border p-3 text-left transition-colors hover:bg-muted/50',
                  yearlyPlan === o.value && 'border-primary bg-muted/50 ring-1 ring-primary',
                )}
              >
                <div className="text-sm font-medium">{o.title}</div>
                <div className="text-sm text-muted-foreground">{o.description}</div>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="rounded-lg border p-4">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <Label htmlFor="payee-fund">Sinking fund</Label>
            <p className="text-sm text-muted-foreground">
              Money you set aside that builds up month to month (Christmas, vacation, car repairs).
            </p>
          </div>
          <Switch id="payee-fund" checked={isFund} onCheckedChange={setIsFund} />
        </div>
        {isFund && (
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor="fund-opening">Starting balance</Label>
              <MoneyInput id="fund-opening" value={opening} onChange={setOpening} placeholder="0" />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="fund-opening-date">As of</Label>
              <Input
                id="fund-opening-date"
                type="date"
                value={openingDate}
                onChange={(e) => setOpeningDate(e.target.value)}
              />
            </div>
          </div>
        )}
      </div>

      <div className="grid gap-2">
        <Label htmlFor="payee-notes">Notes</Label>
        <Textarea
          id="payee-notes"
          rows={2}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Optional"
        />
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button
          type="submit"
          disabled={create.isPending || update.isPending || !name.trim() || !categoryId || dueDayInvalid || (yearly && !dueMonth)}
        >
          {payee ? 'Save' : 'Add payee'}
        </Button>
      </DialogFooter>
    </form>
  )
}
