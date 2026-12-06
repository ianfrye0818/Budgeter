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
import { dueMonthsOf } from '@shared/planning'
import type { BillPlan, Category, DefaultMode, Payee } from '@shared/types'

import { categoryHooks, payeeHooks } from './api'

const NONE = 'none'

/**
 * The "Amount is" dropdown. Periodic bills share one mode and differ by
 * interval, so each choice maps to a mode + interval.
 */
const FREQUENCY_CHOICES = [
  { value: 'monthly', label: 'Per month', mode: 'monthly', interval: 12 },
  { value: 'per_payday', label: 'Per payday', mode: 'per_payday', interval: 12 },
  { value: 'every-3', label: 'Every 3 months (quarterly)', mode: 'periodic', interval: 3 },
  { value: 'every-4', label: 'Every 4 months', mode: 'periodic', interval: 4 },
  { value: 'every-6', label: 'Every 6 months (semi-annual)', mode: 'periodic', interval: 6 },
  { value: 'every-12', label: 'Per year', mode: 'periodic', interval: 12 },
  { value: 'goal', label: 'Savings goal', mode: 'goal', interval: 12 },
] as const satisfies readonly { value: string; label: string; mode: DefaultMode; interval: number }[]

const MONTH_NAMES = Array.from({ length: 12 }, (_, i) =>
  new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' }).format(Date.UTC(2026, i, 1)),
)

export function PayeeDialog({
  open,
  onOpenChange,
  payee,
  defaultCategoryId,
  defaultName,
  onCreated,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  payee?: Payee
  defaultCategoryId?: number
  /** Pre-fill the name of a new payee (e.g. what was typed into a search). */
  defaultName?: string
  /** Called with the new payee after it's created. */
  onCreated?: (payee: Payee) => void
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
            defaultName={defaultName}
            onCreated={onCreated}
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
  defaultName,
  onCreated,
  onDone,
}: {
  payee?: Payee
  categories: Category[]
  defaultCategoryId?: number
  defaultName?: string
  onCreated?: (payee: Payee) => void
  onDone: () => void
}) {
  const { data: accounts = [] } = accountHooks.useList()
  const create = payeeHooks.useCreate()
  const update = payeeHooks.useUpdate()

  const [name, setName] = useState(payee?.name ?? defaultName ?? '')
  const [categoryId, setCategoryId] = useState(
    String(payee?.categoryId ?? defaultCategoryId ?? categories.find((c) => !c.archived)?.id ?? ''),
  )
  const [amount, setAmount] = useState<number | null>(payee?.defaultAmountCents ?? null)
  const [mode, setMode] = useState<DefaultMode>(payee?.defaultMode ?? 'monthly')
  const [intervalMonths, setIntervalMonths] = useState(payee?.intervalMonths ?? 12)
  const [dueDay, setDueDay] = useState(payee?.dueDay ? String(payee.dueDay) : '')
  const [dueMonth, setDueMonth] = useState(payee?.dueMonth ? String(payee.dueMonth) : '')
  const [billPlan, setBillPlan] = useState<BillPlan>(payee?.billPlan ?? 'save')
  const [goalDate, setGoalDate] = useState(payee?.goalDate ?? '')
  const [accountId, setAccountId] = useState(payee?.defaultAccountId ? String(payee.defaultAccountId) : NONE)
  const [isFund, setIsFund] = useState(payee?.isFund ?? false)
  const [opening, setOpening] = useState<number | null>(payee?.fundOpeningCents ?? null)
  const [openingDate, setOpeningDate] = useState(payee?.fundOpeningDate ?? '')
  const [notes, setNotes] = useState(payee?.notes ?? '')

  const dueDayNumber = dueDay ? Number(dueDay) : null
  const dueDayInvalid = dueDayNumber !== null && !(Number.isInteger(dueDayNumber) && dueDayNumber >= 1 && dueDayNumber <= 31)

  const periodic = mode === 'periodic'
  const goal = mode === 'goal'
  const frequency = periodic ? `every-${intervalMonths}` : mode
  const dueMonths = periodic && dueMonth ? dueMonthsOf({ dueMonth: Number(dueMonth), intervalMonths }) : []
  const otherDueMonths = dueMonths.filter((m) => m !== Number(dueMonth))

  function chooseFrequency(value: string) {
    const choice = FREQUENCY_CHOICES.find((c) => c.value === value)
    if (!choice) return
    setMode(choice.mode)
    setIntervalMonths(choice.interval)
    // Saving up (month by month or toward a goal) is what a sinking fund tracks.
    if (choice.mode === 'goal' || (choice.mode === 'periodic' && billPlan === 'save')) setIsFund(true)
    else if (mode === 'goal') setIsFund(payee?.isFund ?? false)
  }

  function chooseBillPlan(plan: BillPlan) {
    setBillPlan(plan)
    // Saving up month by month is exactly what a sinking fund tracks; paying in
    // full undoes that automatic switch (back to however the payee was set).
    setIsFund(plan === 'save' ? true : (payee?.isFund ?? false))
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    const input = {
      name,
      categoryId: Number(categoryId),
      defaultAmountCents: amount ?? 0,
      defaultMode: mode,
      dueDay: goal ? null : dueDayNumber,
      intervalMonths,
      dueMonth: periodic ? Number(dueMonth) : null,
      billPlan,
      goalDate: goal && goalDate ? goalDate : null,
      defaultAccountId: accountId === NONE ? null : Number(accountId),
      isFund,
      fundOpeningCents: isFund ? (opening ?? 0) : 0,
      fundOpeningDate: isFund && openingDate ? openingDate : null,
      notes,
    }
    if (payee) update.mutate({ id: payee.id, ...input }, { onSuccess: onDone })
    else
      create.mutate(input, {
        onSuccess: (created) => {
          onCreated?.(created)
          onDone()
        },
      })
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
          <Label htmlFor="payee-amount">{goal ? 'Goal amount' : 'Typical amount'}</Label>
          <MoneyInput id="payee-amount" value={amount} onChange={setAmount} placeholder="0" />
        </div>

        <div className="grid gap-2">
          <Label htmlFor="payee-mode">Amount is</Label>
          <Select value={frequency} onValueChange={chooseFrequency}>
            <SelectTrigger id="payee-mode" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {FREQUENCY_CHOICES.map((c) => (
                <SelectItem key={c.value} value={c.value}>
                  {c.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <p className="-mt-2 text-xs text-muted-foreground sm:col-span-2">
          {mode === 'monthly'
            ? 'Split across the paydays before the due day (like rent or a car payment).'
            : mode === 'per_payday'
              ? 'The same amount comes out of every payday (like groceries or gas).'
              : goal
                ? 'Save toward it when you can (like a vacation). Nothing is planned for you, and it turns blue on the Weekly Plan once it’s fully funded.'
                : intervalMonths === 12
                ? 'Paid once a year (like car taxes or an annual subscription).'
                : `Paid every ${intervalMonths} months (like auto insurance).`}
        </p>

        {periodic && (
          <div className="grid gap-2">
            <Label htmlFor="payee-due-month">{intervalMonths === 12 ? 'Due month' : 'Next due month'}</Label>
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
            {otherDueMonths.length > 0 && (
              <p className="text-xs text-muted-foreground">
                Also due in {otherDueMonths.map((m) => MONTH_NAMES[m - 1]).join(', ')}.
              </p>
            )}
          </div>
        )}

        {goal ? (
          <div className="grid gap-2 sm:col-span-2">
            <Label htmlFor="payee-goal-date">Have it by</Label>
            <Input
              id="payee-goal-date"
              type="date"
              value={goalDate}
              onChange={(e) => setGoalDate(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              Optional. With a date, Sinking Funds shows about how much per paycheck gets you there. After the date,
              set the next goal here and any leftover counts toward it.
            </p>
          </div>
        ) : (
          <div className={periodic ? 'grid content-start gap-2' : 'grid gap-2 sm:col-span-2'}>
            <Label htmlFor="payee-due">{periodic ? 'Due day' : 'Due day of month'}</Label>
            <Input
              id="payee-due"
              inputMode="numeric"
              value={dueDay}
              onChange={(e) => setDueDay(e.target.value.replace(/\D/g, ''))}
              placeholder="Optional, 1–31"
              aria-invalid={dueDayInvalid || undefined}
            />
          </div>
        )}

        {periodic && (
          <div className="grid gap-2 sm:col-span-2" role="radiogroup" aria-label="How to budget it">
            <Label>How to budget it</Label>
            {(
              [
                {
                  value: 'save',
                  title: 'Save a bit every month',
                  description: `${amount ? formatCents(Math.round(amount / intervalMonths)) : `1/${intervalMonths} of it`} a month goes into a sinking fund, then the bill is paid from it.`,
                },
                {
                  value: 'lump',
                  title: intervalMonths === 12 ? 'Pay it all in the month it’s due' : 'Pay it all in the months it’s due',
                  description: 'The whole amount is planned in each due month, split over the paydays before the due day.',
                },
              ] as const
            ).map((o) => (
              <button
                key={o.value}
                type="button"
                role="radio"
                aria-checked={billPlan === o.value}
                onClick={() => chooseBillPlan(o.value)}
                className={cn(
                  'rounded-lg border p-3 text-left transition-colors hover:bg-muted/50',
                  billPlan === o.value && 'border-primary bg-muted/50 ring-1 ring-primary',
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
              {goal
                ? 'A savings goal is always a sinking fund.'
                : 'Money you set aside that builds up month to month (Christmas, vacation, car repairs).'}
            </p>
          </div>
          <Switch id="payee-fund" checked={isFund} onCheckedChange={setIsFund} disabled={goal} />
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
          disabled={create.isPending || update.isPending || !name.trim() || !categoryId || (!goal && dueDayInvalid) || (periodic && !dueMonth) || (goal && !amount)}
        >
          {payee ? 'Save' : 'Add payee'}
        </Button>
      </DialogFooter>
    </form>
  )
}
