import {
  CalendarClock,
  CalendarPlus,
  Copy,
  Eraser,
  Landmark,
  MoreHorizontal,
  NotebookPen,
  Pencil,
  RefreshCw,
  Sparkles,
  Split,
  Trash2,
  Undo2,
} from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { plural } from '@/lib/format'
import { addDays, daysBetween, formatDate, formatMonth, monthEnd, monthStart } from '@shared/dates'
import { MAX_PAYDAY_MOVE_DAYS } from '@shared/schemas'
import type { MonthPlan, Payee, PlanPayday } from '@shared/types'

import {
  useAddPayday,
  useBatchAllocations,
  useDeleteMonth,
  useDeletePayday,
  useMonthAction,
  useMonths,
  useUpdatePayday,
} from './api'

/** "…" menu in the page header for whole-month actions. */
export function MonthActionsMenu({ plan, onShowAccounts }: { plan: MonthPlan; onShowAccounts: () => void }) {
  const ym = plan.month.id
  const navigate = useNavigate()
  const action = useMonthAction(ym)
  const del = useDeleteMonth(ym)
  const { data: months = [] } = useMonths()
  const previous = months.find((m) => m.id < ym)
  const [confirm, setConfirm] = useState<'copy' | 'delete' | null>(null)
  const [addOpen, setAddOpen] = useState(false)

  function run(kind: 'fill-defaults' | 'copy-previous' | 'sync-income') {
    action.mutate(kind, {
      onSuccess: ({ changed }) => {
        if (kind === 'fill-defaults') toast.success(changed ? `Filled ${plural(changed, 'amount')} from defaults` : 'Every payee with a default already has a plan')
        if (kind === 'copy-previous') toast.success(`Copied ${previous ? formatMonth(previous.id) : 'last month'}`)
        if (kind === 'sync-income') toast.success(changed ? 'Paydays updated from your pay schedules' : 'Paydays already match your pay schedules')
      },
    })
  }

  return (
    <>
      <Button variant="outline" onClick={onShowAccounts}>
        <Landmark /> By account
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="icon" aria-label="Month actions">
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          <DropdownMenuItem disabled={!previous} onClick={() => setConfirm('copy')}>
            <Copy /> Copy {previous ? formatMonth(previous.id, true) : 'last month'}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => run('fill-defaults')}>
            <Sparkles /> Fill empty payees from defaults
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => setAddOpen(true)}>
            <CalendarPlus /> Add a payday
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => run('sync-income')}>
            <RefreshCw /> Sync paydays with pay schedules
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onClick={() => setConfirm('delete')}>
            <Trash2 /> Delete {formatMonth(ym, true)}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <AddPaydayDialog plan={plan} open={addOpen} onOpenChange={setAddOpen} />
      <ConfirmDialog
        open={confirm === 'copy'}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={`Copy ${previous ? formatMonth(previous.id) : 'last month'}?`}
        description="This replaces every planned amount in this month. Actual amounts and transactions are kept."
        confirmLabel="Replace plan"
        onConfirm={() => run('copy-previous')}
      />
      <ConfirmDialog
        open={confirm === 'delete'}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={`Delete ${formatMonth(ym)}?`}
        description="This removes the month's paydays, plan, actuals and transactions. It can't be undone."
        onConfirm={() => del.mutate(undefined, { onSuccess: () => navigate(`/budget/${ym}`) })}
      />
    </>
  )
}

function AddPaydayDialog({
  plan,
  open,
  onOpenChange,
}: {
  plan: MonthPlan
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const add = useAddPayday(plan.month.id)
  const [date, setDate] = useState('')

  function submit(e: FormEvent) {
    e.preventDefault()
    add.mutate(date, {
      onSuccess: () => {
        setDate('')
        onOpenChange(false)
      },
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <form onSubmit={submit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>Add a payday</DialogTitle>
            <DialogDescription>For a bonus or a check that’s off its usual schedule. Set its income afterwards.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="payday-date">Date</Label>
            <Input
              id="payday-date"
              type="date"
              min={monthStart(plan.month.id)}
              max={monthEnd(plan.month.id)}
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!date || add.isPending}>
              Add payday
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Small menu in a payday's column header. */
export function PaydayMenu({ plan, payday }: { plan: MonthPlan; payday: PlanPayday }) {
  const del = useDeletePayday(plan.month.id)
  const [notesOpen, setNotesOpen] = useState(false)
  const [dateOpen, setDateOpen] = useState(false)
  const [confirm, setConfirm] = useState(false)

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-xs" aria-label={`Actions for ${formatDate(payday.date)}`} className="relative">
            <MoreHorizontal />
            {payday.notes && <span className="absolute top-0.5 right-0.5 size-1.5 rounded-full bg-primary" />}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={() => setNotesOpen(true)}>
            <NotebookPen /> {payday.notes ? 'Edit notes' : 'Add notes'}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setDateOpen(true)}>
            <CalendarClock /> Change date…
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onClick={() => setConfirm(true)}>
            <Trash2 /> Remove payday
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <PaydayNotesDialog plan={plan} payday={payday} open={notesOpen} onOpenChange={setNotesOpen} />
      <PaydayDateDialog plan={plan} payday={payday} open={dateOpen} onOpenChange={setDateOpen} />
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={`Remove ${formatDate(payday.date)}?`}
        description="Its income and planned amounts are removed. Paydays with transactions can't be removed."
        confirmLabel="Remove"
        onConfirm={() => del.mutate(payday.id)}
      />
    </>
  )
}

/** Move a payday that came early or late (holidays). It stays in this month's budget. */
function PaydayDateDialog({
  plan,
  payday,
  open,
  onOpenChange,
}: {
  plan: MonthPlan
  payday: PlanPayday
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const update = useUpdatePayday(plan.month.id)
  const scheduled = payday.scheduledDate ?? payday.date
  const [date, setDate] = useState(payday.date)
  const tooFar = !!date && Math.abs(daysBetween(scheduled, date)) > MAX_PAYDAY_MOVE_DAYS
  const save = (next: string) => update.mutate({ id: payday.id, date: next }, { onSuccess: () => onOpenChange(false) })

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) setDate(payday.date)
        onOpenChange(o)
      }}
    >
      <DialogContent className="sm:max-w-sm">
        <form
          className="grid gap-5"
          onSubmit={(e) => {
            e.preventDefault()
            save(date)
          }}
        >
          <DialogHeader>
            <DialogTitle>Change payday date</DialogTitle>
            <DialogDescription>
              Paid early or late (a holiday, say)? Move it here. It still counts toward {formatMonth(plan.month.id)}.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="payday-new-date">Paid on</Label>
            <Input
              id="payday-new-date"
              type="date"
              min={addDays(scheduled, -MAX_PAYDAY_MOVE_DAYS)}
              max={addDays(scheduled, MAX_PAYDAY_MOVE_DAYS)}
              value={date}
              onChange={(e) => setDate(e.target.value)}
              aria-invalid={tooFar || undefined}
              autoFocus
              required
            />
            <p className="text-xs text-muted-foreground">
              Scheduled for {formatDate(scheduled, { weekday: 'long', month: 'short', day: 'numeric' })}. Up to{' '}
              {MAX_PAYDAY_MOVE_DAYS} days either way.
            </p>
          </div>
          <DialogFooter className="sm:justify-between">
            {payday.scheduledDate ? (
              <Button type="button" variant="ghost" onClick={() => save(scheduled)} disabled={update.isPending}>
                <Undo2 /> Back to {formatDate(scheduled)}
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={!date || tooFar || date === payday.date || update.isPending}>
                Move payday
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function PaydayNotesDialog({
  plan,
  payday,
  open,
  onOpenChange,
}: {
  plan: MonthPlan
  payday: PlanPayday
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const update = useUpdatePayday(plan.month.id)
  const [notes, setNotes] = useState(payday.notes ?? '')
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) setNotes(payday.notes ?? '')
        onOpenChange(o)
      }}
    >
      <DialogContent className="sm:max-w-md">
        <form
          className="grid gap-5"
          onSubmit={(e) => {
            e.preventDefault()
            update.mutate({ id: payday.id, notes }, { onSuccess: () => onOpenChange(false) })
          }}
        >
          <DialogHeader>
            <DialogTitle>Notes for {formatDate(payday.date)}</DialogTitle>
          </DialogHeader>
          <Textarea rows={5} value={notes} onChange={(e) => setNotes(e.target.value)} autoFocus />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={update.isPending}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Menu at the end of a payee's name cell. */
export function PayeeRowMenu({
  plan,
  payee,
  onSplit,
  onEdit,
}: {
  plan: MonthPlan
  payee: Payee
  onSplit: () => void
  onEdit: () => void
}) {
  const batch = useBatchAllocations(plan.month.id)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={`Actions for ${payee.name}`}
          className="opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100"
        >
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuItem onClick={onSplit}>
          <Split /> Split across paydays…
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() =>
            batch.mutate(plan.paydays.map((p) => ({ paydayId: p.id, payeeId: payee.id, plannedCents: 0 })))
          }
        >
          <Eraser /> Clear this month
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={onEdit}>
          <Pencil /> Edit payee
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
