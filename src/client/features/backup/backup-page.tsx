import {
  AlertTriangle,
  CircleCheck,
  Database,
  Download,
  HardDriveUpload,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react'
import { useRef, useState, type DragEvent, type FormEvent } from 'react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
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
import { Separator } from '@/components/ui/separator'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuthStatus } from '@/features/auth/api'
import { plural } from '@/lib/format'
import { cn } from '@/lib/utils'
import { formatMonth } from '@shared/dates'
import type { DatabaseRestorePreview, DatabaseSummary } from '@shared/types'

import {
  downloadDatabaseBackup,
  previewDatabaseBackup,
  useDatabaseSummary,
  useResetDatabase,
  useRestoreDatabase,
} from './api'

type ResetOptions = {
  keepAccounts: boolean
  keepPayees: boolean
  keepIncome: boolean
  keepImportRules: boolean
}

const KEEP_SETUP_OPTIONS: ResetOptions = {
  keepAccounts: true,
  keepPayees: true,
  keepIncome: true,
  keepImportRules: true,
}

const CLEAR_ALL_OPTIONS: ResetOptions = {
  keepAccounts: false,
  keepPayees: false,
  keepIncome: false,
  keepImportRules: false,
}

function summarizeParts(s: DatabaseSummary): string[] {
  const parts: string[] = []
  if (s.months > 0) parts.push(plural(s.months, 'month'))
  if (s.transactions > 0) parts.push(plural(s.transactions, 'transaction'))
  if (s.registerEntries > 0) parts.push(plural(s.registerEntries, 'register entry', 'register entries'))
  if (s.accounts > 0) parts.push(plural(s.accounts, 'account'))
  if (s.payees > 0) parts.push(plural(s.payees, 'payee'))
  if (s.incomeSources > 0) parts.push(plural(s.incomeSources, 'income source'))
  if (s.debts > 0) parts.push(plural(s.debts, 'debt'))
  return parts
}

function describeResetImpact(summary: DatabaseSummary | undefined, options: ResetOptions) {
  const cleared: string[] = []
  const kept: string[] = []

  if (summary) {
    if (summary.months > 0) cleared.push(plural(summary.months, 'month'))
    if (summary.paydays > 0) cleared.push(plural(summary.paydays, 'payday'))
    if (summary.allocations > 0) cleared.push(plural(summary.allocations, 'planned allocation'))
    if (summary.transactions > 0) cleared.push(plural(summary.transactions, 'transaction'))
    if (summary.registerEntries > 0) cleared.push(plural(summary.registerEntries, 'register entry', 'register entries'))
    if (summary.debts > 0) cleared.push(plural(summary.debts, 'debt'))
    if (summary.importFiles > 0) cleared.push(plural(summary.importFiles, 'imported Quicken file'))

    if (options.keepAccounts) {
      if (summary.accounts > 0) kept.push(plural(summary.accounts, 'account'))
    } else if (summary.accounts > 0) {
      cleared.push(plural(summary.accounts, 'account'))
    }

    if (options.keepPayees) {
      if (summary.payees > 0 || summary.categories > 0) {
        kept.push(`${plural(summary.payees, 'payee')} & ${plural(summary.categories, 'category', 'categories')}`)
      }
    } else {
      if (summary.payees > 0) cleared.push(plural(summary.payees, 'payee'))
      if (summary.categories > 0) cleared.push('custom categories')
      kept.push('starter categories')
    }

    if (options.keepIncome) {
      if (summary.incomeSources > 0) kept.push(plural(summary.incomeSources, 'income source'))
    } else if (summary.incomeSources > 0) {
      cleared.push(plural(summary.incomeSources, 'income source'))
    }

    if (options.keepImportRules) {
      if (summary.importRules > 0) {
        kept.push(
          !options.keepPayees || !options.keepIncome
            ? 'matching Quicken import rules'
            : plural(summary.importRules, 'Quicken import rule'),
        )
      }
    } else if (summary.importRules > 0) {
      cleared.push(plural(summary.importRules, 'Quicken import rule'))
    }
  } else {
    cleared.push('all months, paydays, plans, transactions, debts, and imported files')
    if (options.keepAccounts) kept.push('accounts')
    else cleared.push('accounts')
    if (options.keepPayees) kept.push('payees & categories')
    else cleared.push('payees & categories')
    if (options.keepIncome) kept.push('income sources')
    else cleared.push('income sources')
    if (options.keepImportRules) kept.push('Quicken import rules')
    else cleared.push('Quicken import rules')
  }

  return { cleared, kept }
}

/** /backup — Export/restore the SQLite database and reset budget data. */
export function BackupPage() {
  const { data: summary, isLoading } = useDatabaseSummary()
  const { data: auth } = useAuthStatus()
  const restore = useRestoreDatabase()
  const reset = useResetDatabase()

  // Export state
  const [exporting, setExporting] = useState(false)

  // Restore state
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [restoreFile, setRestoreFile] = useState<File>()
  const [restorePreview, setRestorePreview] = useState<DatabaseRestorePreview>()
  const [previewing, setPreviewing] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [restoreConfirmOpen, setRestoreConfirmOpen] = useState(false)

  // Reset state (default: keep setup for a fresh year)
  const [options, setOptions] = useState<ResetOptions>(KEEP_SETUP_OPTIONS)
  const [resetDialogOpen, setResetDialogOpen] = useState(false)

  const isKeepAllSetup =
    options.keepAccounts && options.keepPayees && options.keepIncome && options.keepImportRules
  const isClearEverything =
    !options.keepAccounts && !options.keepPayees && !options.keepIncome && !options.keepImportRules

  const summaryParts = summary ? summarizeParts(summary) : []
  const impact = describeResetImpact(summary, options)

  async function handleExport() {
    setExporting(true)
    try {
      const filename = await downloadDatabaseBackup()
      toast.success(`Saved ${filename}`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Export failed')
    } finally {
      setExporting(false)
    }
  }

  async function handleChooseBackup(file: File | undefined) {
    if (!file) return
    setRestoreFile(file)
    setRestorePreview(undefined)
    setPreviewing(true)
    try {
      const preview = await previewDatabaseBackup(file)
      setRestorePreview(preview)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not read that backup file')
      setRestoreFile(undefined)
    } finally {
      setPreviewing(false)
    }
  }

  function handleDrop(e: DragEvent) {
    e.preventDefault()
    setDragging(false)
    handleChooseBackup(e.dataTransfer.files[0])
  }

  function handleConfirmRestore() {
    if (!restoreFile) return
    restore.mutate(restoreFile, {
      onSuccess: () => {
        toast.success('Database restored from backup')
        setRestoreFile(undefined)
        setRestorePreview(undefined)
        setRestoreConfirmOpen(false)
      },
      onError: (e) => {
        toast.error(e instanceof Error ? e.message : 'Restore failed')
      },
    })
  }

  function handleConfirmReset(onDone: () => void) {
    reset.mutate(options, {
      onSuccess: () => {
        if (isClearEverything) {
          toast.success('All budget data cleared')
        } else {
          const keptLabels = [
            options.keepAccounts && 'accounts',
            options.keepPayees && 'payees',
            options.keepIncome && 'income',
          ].filter(Boolean)
          toast.success(
            keptLabels.length > 0
              ? `Budget reset — kept ${keptLabels.join(', ')}`
              : 'Budget data reset',
          )
        }
        onDone()
      },
      onError: (e) => {
        toast.error(e instanceof Error ? e.message : 'Reset failed')
      },
    })
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title="Backup & Reset"
        description="Export your database to move between devices, restore from a backup, or reset your budget for a fresh start."
      />

      {/* Database Export & Restore */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Database className="size-4 text-muted-foreground" />
            Database backup &amp; restore
          </CardTitle>
          <CardDescription>
            Save a copy of your entire SQLite database as a single file, or restore one from another device.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-5">
          <div className="rounded-lg border bg-muted/40 px-4 py-3 text-sm">
            {isLoading ? (
              <Skeleton className="h-4 w-72" />
            ) : summaryParts.length > 0 ? (
              <p className="text-muted-foreground">
                <span className="font-medium text-foreground">In your database:</span> {summaryParts.join(' · ')}
              </p>
            ) : (
              <p className="text-muted-foreground">Your database has no budget data yet.</p>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <p className="text-sm font-medium">Export database</p>
              <p className="text-sm text-muted-foreground">
                Downloads a standalone <code className="rounded bg-muted px-1 py-0.5 text-xs">.db</code> file safe to
                store or import on another device.
              </p>
            </div>
            <Button onClick={handleExport} disabled={exporting}>
              <Download />
              {exporting ? 'Exporting…' : 'Export database'}
            </Button>
          </div>

          <Separator />

          <div className="space-y-3">
            <div className="space-y-0.5">
              <p className="text-sm font-medium">Restore from a backup</p>
              <p className="text-sm text-muted-foreground">
                Load an exported <code className="rounded bg-muted px-1 py-0.5 text-xs">.db</code> file to replace your
                current budget data. Nothing changes until you confirm.
              </p>
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault()
                setDragging(true)
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={handleDrop}
              className={cn(
                'flex flex-col items-center gap-3 rounded-lg border border-dashed px-4 py-6 text-center transition-colors',
                dragging && 'border-primary bg-muted/50',
              )}
            >
              <div className="flex size-10 items-center justify-center rounded-full bg-muted">
                <HardDriveUpload className="size-5 text-muted-foreground" />
              </div>
              <div className="space-y-0.5">
                <p className="text-sm font-medium">
                  {restoreFile ? restoreFile.name : 'Drop a Budgeter .db backup file here'}
                </p>
                <p className="text-xs text-muted-foreground">
                  {previewing ? 'Inspecting backup…' : 'Older backups are upgraded automatically.'}
                </p>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".db,.sqlite,.sqlite3"
                className="hidden"
                onChange={(e) => {
                  handleChooseBackup(e.target.files?.[0])
                  e.target.value = ''
                }}
              />
              <Button
                variant="outline"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
                disabled={previewing || restore.isPending}
              >
                <Upload />
                {restoreFile ? 'Choose a different file' : 'Choose backup file'}
              </Button>
            </div>

            {restorePreview && restoreFile && (
              <div className="space-y-3 rounded-lg border bg-muted/30 p-4 text-sm">
                <div className="flex items-start gap-2.5">
                  <CircleCheck className="mt-0.5 size-4 shrink-0 text-success" />
                  <div className="space-y-1">
                    <p className="font-medium">Valid Budgeter backup ready to restore</p>
                    {restorePreview.firstMonth && restorePreview.lastMonth && (
                      <p className="text-muted-foreground">
                        Months:{' '}
                        {restorePreview.firstMonth === restorePreview.lastMonth
                          ? formatMonth(restorePreview.firstMonth)
                          : `${formatMonth(restorePreview.firstMonth)} – ${formatMonth(restorePreview.lastMonth)}`}
                      </p>
                    )}
                    <p className="text-muted-foreground">
                      {summarizeParts(restorePreview.summary).join(' · ') || 'Empty budget database'}
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-foreground">
                  <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" />
                  <span>
                    Restoring replaces all current budget data with this backup.
                    {auth?.authEnabled ? ' Your sign-in account stays unchanged.' : ''}
                  </span>
                </div>

                <div className="flex flex-wrap justify-end gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setRestoreFile(undefined)
                      setRestorePreview(undefined)
                    }}
                    disabled={restore.isPending}
                  >
                    Cancel
                  </Button>
                  <Button size="sm" onClick={() => setRestoreConfirmOpen(true)} disabled={restore.isPending}>
                    <Upload />
                    {restore.isPending ? 'Restoring…' : 'Restore backup…'}
                  </Button>
                </div>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Reset Budget Data */}
      <Card className="border-destructive/30">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <RotateCcw className="size-4 text-destructive" />
            Reset budget data
          </CardTitle>
          <CardDescription>
            Clear testing data or start fresh for a new year. Choose to keep your accounts, payees, and income — or
            clear everything.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-5">
          {/* Quick Presets */}
          <div className="grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setOptions(KEEP_SETUP_OPTIONS)}
              className={cn(
                'flex flex-col items-start gap-1 rounded-lg border p-3.5 text-left transition-colors hover:bg-muted/50',
                isKeepAllSetup && 'border-primary bg-primary/5 ring-1 ring-primary/30',
              )}
            >
              <span className="text-sm font-medium">Start fresh (keep setup)</span>
              <span className="text-xs text-muted-foreground">
                Clears months, plans, transactions, and debts. Keeps your accounts, payees, and income.
              </span>
            </button>

            <button
              type="button"
              onClick={() => setOptions(CLEAR_ALL_OPTIONS)}
              className={cn(
                'flex flex-col items-start gap-1 rounded-lg border p-3.5 text-left transition-colors hover:bg-muted/50',
                isClearEverything && 'border-destructive bg-destructive/5 ring-1 ring-destructive/30',
              )}
            >
              <span className="text-sm font-medium">Clear everything</span>
              <span className="text-xs text-muted-foreground">
                Wipes all budget history, accounts, payees, income sources, and import rules back to a blank slate.
              </span>
            </button>
          </div>

          {/* Individual Keep Options */}
          <div className="space-y-3 rounded-lg border p-4">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">What to keep</p>

            <div className="space-y-3">
              <div className="flex items-start gap-3">
                <Checkbox
                  id="keep-accounts"
                  checked={options.keepAccounts}
                  onCheckedChange={(v) => setOptions((o) => ({ ...o, keepAccounts: v === true }))}
                  className="mt-0.5"
                />
                <div className="grid gap-0.5">
                  <Label htmlFor="keep-accounts" className="cursor-pointer font-medium">
                    Keep accounts
                    {summary && (
                      <span className="font-normal text-muted-foreground"> ({plural(summary.accounts, 'account')})</span>
                    )}
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Bank accounts and credit cards used to pay bills.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <Checkbox
                  id="keep-payees"
                  checked={options.keepPayees}
                  onCheckedChange={(v) => setOptions((o) => ({ ...o, keepPayees: v === true }))}
                  className="mt-0.5"
                />
                <div className="grid gap-0.5">
                  <Label htmlFor="keep-payees" className="cursor-pointer font-medium">
                    Keep payees &amp; categories
                    {summary && (
                      <span className="font-normal text-muted-foreground">
                        {' '}
                        ({plural(summary.payees, 'payee')} in {plural(summary.categories, 'category', 'categories')})
                      </span>
                    )}
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Budget lines, typical amounts, due dates, and sinking fund settings.
                    {!options.keepPayees && ' Starter categories will be restored.'}
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <Checkbox
                  id="keep-income"
                  checked={options.keepIncome}
                  onCheckedChange={(v) => setOptions((o) => ({ ...o, keepIncome: v === true }))}
                  className="mt-0.5"
                />
                <div className="grid gap-0.5">
                  <Label htmlFor="keep-income" className="cursor-pointer font-medium">
                    Keep income sources
                    {summary && (
                      <span className="font-normal text-muted-foreground">
                        {' '}
                        ({plural(summary.incomeSources, 'income source')})
                      </span>
                    )}
                  </Label>
                  <p className="text-xs text-muted-foreground">Paychecks, typical amounts, and pay schedules.</p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <Checkbox
                  id="keep-import-rules"
                  checked={options.keepImportRules}
                  onCheckedChange={(v) => setOptions((o) => ({ ...o, keepImportRules: v === true }))}
                  className="mt-0.5"
                />
                <div className="grid gap-0.5">
                  <Label htmlFor="keep-import-rules" className="cursor-pointer font-medium">
                    Keep Quicken import rules
                    {summary && (
                      <span className="font-normal text-muted-foreground">
                        {' '}
                        ({plural(summary.importRules, 'rule')})
                      </span>
                    )}
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Remembered Quicken category and payee mappings.
                    {options.keepImportRules && (!options.keepPayees || !options.keepIncome)
                      ? ' Rules pointing to cleared items will be removed automatically.'
                      : ''}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Live Impact Summary */}
          <div className="space-y-1.5 rounded-lg border bg-muted/40 px-4 py-3 text-sm">
            <p className="text-muted-foreground">
              <span className="font-medium text-destructive">Will be deleted:</span>{' '}
              {impact.cleared.length > 0 ? impact.cleared.join(', ') : 'Nothing to delete'}
            </p>
            <p className="text-muted-foreground">
              <span className="font-medium text-foreground">Will be kept:</span>{' '}
              {impact.kept.length > 0 ? impact.kept.join(', ') : 'Nothing'}
              {auth?.authEnabled ? ' (plus your sign-in account)' : ''}
            </p>
          </div>
        </CardContent>

        <CardFooter className="flex-wrap justify-between gap-3 border-t pt-4">
          <p className="text-xs text-muted-foreground">
            Tip: Export a database backup above before resetting if you want to keep an archive.
          </p>
          <Button variant="destructive" onClick={() => setResetDialogOpen(true)} disabled={reset.isPending}>
            <Trash2 />
            {isClearEverything ? 'Clear everything…' : 'Reset budget…'}
          </Button>
        </CardFooter>
      </Card>

      {/* Restore confirmation dialog */}
      <ConfirmDialog
        open={restoreConfirmOpen}
        onOpenChange={setRestoreConfirmOpen}
        title="Restore database from backup?"
        description={
          <>
            This will replace all current budget data with <strong>{restoreFile?.name}</strong>.
            {auth?.authEnabled ? ' Your sign-in account will not be changed.' : ''}
          </>
        }
        confirmLabel={restore.isPending ? 'Restoring…' : 'Restore backup'}
        onConfirm={handleConfirmRestore}
      />

      {/* Reset confirmation dialog (requires typing RESET) */}
      <ResetConfirmDialog
        open={resetDialogOpen}
        onOpenChange={setResetDialogOpen}
        isClearEverything={isClearEverything}
        cleared={impact.cleared}
        kept={impact.kept}
        authEnabled={Boolean(auth?.authEnabled)}
        pending={reset.isPending}
        onConfirm={handleConfirmReset}
      />
    </div>
  )
}

function ResetConfirmDialog({
  open,
  onOpenChange,
  isClearEverything,
  cleared,
  kept,
  authEnabled,
  pending,
  onConfirm,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  isClearEverything: boolean
  cleared: string[]
  kept: string[]
  authEnabled: boolean
  pending: boolean
  onConfirm: (onDone: () => void) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {open && (
          <ResetConfirmForm
            isClearEverything={isClearEverything}
            cleared={cleared}
            kept={kept}
            authEnabled={authEnabled}
            pending={pending}
            onCancel={() => onOpenChange(false)}
            onConfirm={() => onConfirm(() => onOpenChange(false))}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function ResetConfirmForm({
  isClearEverything,
  cleared,
  kept,
  authEnabled,
  pending,
  onCancel,
  onConfirm,
}: {
  isClearEverything: boolean
  cleared: string[]
  kept: string[]
  authEnabled: boolean
  pending: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  const [confirmText, setConfirmText] = useState('')
  const ready = confirmText.trim().toUpperCase() === 'RESET'

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (!ready || pending) return
    onConfirm()
  }

  return (
    <form onSubmit={handleSubmit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{isClearEverything ? 'Clear everything?' : 'Reset budget data?'}</DialogTitle>
        <DialogDescription>
          This permanently deletes the selected data and cannot be undone unless you have a backup.
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-1.5 rounded-md border bg-muted/40 p-3 text-sm">
        <p className="text-muted-foreground">
          <span className="font-medium text-destructive">Deleted:</span>{' '}
          {cleared.length > 0 ? cleared.join(', ') : 'All budget history'}
        </p>
        <p className="text-muted-foreground">
          <span className="font-medium text-foreground">Kept:</span>{' '}
          {kept.length > 0 ? kept.join(', ') : 'Nothing'}
          {authEnabled ? ' (plus your sign-in account)' : ''}
        </p>
      </div>

      <div className="grid gap-2">
        <Label htmlFor="confirm-reset-input">
          Type <span className="font-mono font-semibold">RESET</span> to confirm
        </Label>
        <Input
          id="confirm-reset-input"
          value={confirmText}
          onChange={(e) => setConfirmText(e.target.value)}
          placeholder="RESET"
          autoComplete="off"
          autoFocus
          disabled={pending}
        />
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel} disabled={pending}>
          Cancel
        </Button>
        <Button type="submit" variant="destructive" disabled={!ready || pending}>
          {pending ? 'Resetting…' : isClearEverything ? 'Clear everything' : 'Reset budget'}
        </Button>
      </DialogFooter>
    </form>
  )
}
