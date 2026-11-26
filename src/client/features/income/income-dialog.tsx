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
import { formatDate } from '@shared/dates'
import { nextPayDates } from '@shared/paydays'
import { FREQUENCIES, type Frequency, type IncomeSource } from '@shared/types'

import { FREQUENCY_LABELS, incomeHooks } from './api'

export function IncomeDialog({
  open,
  onOpenChange,
  source,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  source?: IncomeSource
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {open && <IncomeForm key={source?.id ?? 'new'} source={source} onDone={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function IncomeForm({ source, onDone }: { source?: IncomeSource; onDone: () => void }) {
  const create = incomeHooks.useCreate()
  const update = incomeHooks.useUpdate()
  const [name, setName] = useState(source?.name ?? '')
  const [amount, setAmount] = useState<number | null>(source?.amountCents ?? null)
  const [frequency, setFrequency] = useState<Frequency>(source?.frequency ?? 'weekly')
  const [anchorDate, setAnchorDate] = useState(source?.anchorDate ?? '')

  const recurring = frequency !== 'none'
  const preview = recurring && anchorDate ? nextPayDates({ frequency, anchorDate }, anchorDate, 4) : []

  function submit(e: FormEvent) {
    e.preventDefault()
    const input = { name, amountCents: amount ?? 0, frequency, anchorDate: anchorDate || null }
    if (source) update.mutate({ id: source.id, ...input }, { onSuccess: onDone })
    else create.mutate(input, { onSuccess: onDone })
  }

  return (
    <form onSubmit={submit} className="grid gap-5">
      <DialogHeader>
        <DialogTitle>{source ? 'Edit paycheck' : 'New paycheck'}</DialogTitle>
        <DialogDescription>
          Expected pay fills in automatically on every payday. You can still adjust any single week.
        </DialogDescription>
      </DialogHeader>

      <div className="grid gap-2">
        <Label htmlFor="income-name">Whose paycheck</Label>
        <Input
          id="income-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Jamie"
          autoFocus
          required
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-2">
          <Label htmlFor="income-amount">Take-home pay</Label>
          <MoneyInput id="income-amount" value={amount} onChange={setAmount} placeholder="0" />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="income-frequency">How often</Label>
          <Select value={frequency} onValueChange={(v) => setFrequency(v as Frequency)}>
            <SelectTrigger id="income-frequency" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {FREQUENCIES.map((f) => (
                <SelectItem key={f} value={f}>
                  {FREQUENCY_LABELS[f]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {recurring && (
        <div className="grid gap-2">
          <Label htmlFor="income-anchor">A recent payday</Label>
          <Input
            id="income-anchor"
            type="date"
            value={anchorDate}
            onChange={(e) => setAnchorDate(e.target.value)}
            required
          />
          <p className="text-xs text-muted-foreground">
            {preview.length
              ? `Pays ${preview.map((d) => formatDate(d, { month: 'short', day: 'numeric' })).join(', ')}, …`
              : 'Pick any real payday. The schedule repeats from it.'}
          </p>
        </div>
      )}

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button
          type="submit"
          disabled={create.isPending || update.isPending || !name.trim() || (recurring && !anchorDate)}
        >
          {source ? 'Save' : 'Add paycheck'}
        </Button>
      </DialogFooter>
    </form>
  )
}
