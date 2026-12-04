import { useQueryClient } from '@tanstack/react-query'
import { CircleAlert, CircleCheck, FileSpreadsheet, Info, Upload } from 'lucide-react'
import { useRef, useState, type DragEvent } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { incomeHooks } from '@/features/income/api'
import { ApiError, notifyUnauthorized } from '@/lib/api'
import { plural } from '@/lib/format'
import { cn } from '@/lib/utils'
import { formatMonth } from '@shared/dates'
import { formatCents } from '@shared/money'
import type { ImportPreview, ImportResult } from '@shared/types'

/** POST the raw file; the server parses it fresh each time. */
async function upload<T>(path: string, file: File): Promise<T> {
  const res = await fetch(`/api/import${path}`, { method: 'POST', body: file })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    if (res.status === 401) notifyUnauthorized()
    throw new ApiError(res.status, data.error ?? res.statusText)
  }
  return data as T
}

/** One-time import of the original Monthly Zero Budget workbook. */
export function SpreadsheetImport() {
  const qc = useQueryClient()
  const { data: sources = [] } = incomeHooks.useList()
  const inputRef = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File>()
  const [preview, setPreview] = useState<ImportPreview>()
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [replace, setReplace] = useState(false)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<ImportResult>()
  const [dragging, setDragging] = useState(false)

  async function choose(f: File | undefined) {
    if (!f) return
    setFile(f)
    setPreview(undefined)
    setResult(undefined)
    setBusy(true)
    try {
      const p = await upload<ImportPreview>('/preview', f)
      setPreview(p)
      setSelected(new Set(p.months.filter((m) => !m.exists).map((m) => m.id)))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not read that file')
      setFile(undefined)
    } finally {
      setBusy(false)
    }
  }

  async function runImport() {
    if (!file) return
    setBusy(true)
    try {
      const params = new URLSearchParams({ months: [...selected].join(','), ...(replace ? { replace: '1' } : {}) })
      const r = await upload<ImportResult>(`/apply?${params}`, file)
      setResult(r)
      await qc.invalidateQueries()
      toast.success('Import finished')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Import failed')
    } finally {
      setBusy(false)
    }
  }

  function onDrop(e: DragEvent) {
    e.preventDefault()
    setDragging(false)
    choose(e.dataTransfer.files[0])
  }

  const toggle = (id: string, on: boolean) =>
    setSelected((s) => {
      const next = new Set(s)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })
  const selectedExisting = preview?.months.filter((m) => m.exists && selected.has(m.id)) ?? []

  return (
    <div className="space-y-5">
      <p className="text-sm text-muted-foreground">
        Bring in your Monthly Zero Budget spreadsheet: payees, accounts, every month’s plan, and your debt snowball.
      </p>

      {sources.length === 0 && !result && (
        <div className="flex gap-3 rounded-lg border border-warning/40 bg-warning/10 p-4 text-sm">
          <Info className="mt-0.5 size-4 shrink-0 text-warning" />
          <p>
            Tip: <Link to="/income" className="font-medium underline underline-offset-4">add your paychecks</Link> first.
            Paydays whose income matches your pay schedules get linked to each paycheck; anything else is recorded as
            “Imported income”.
          </p>
        </div>
      )}

      <Card
        onDragOver={(e) => {
          e.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cn('border-dashed transition-colors', dragging && 'border-primary bg-muted/50')}
      >
        <CardContent className="flex flex-col items-center gap-3 py-8 text-center">
          <div className="flex size-11 items-center justify-center rounded-full bg-muted">
            <FileSpreadsheet className="size-5 text-muted-foreground" />
          </div>
          <div>
            <p className="font-medium">{file ? file.name : 'Drop your .xlsx here'}</p>
            <p className="text-sm text-muted-foreground">Nothing changes until you press Import.</p>
          </div>
          <input
            ref={inputRef}
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="hidden"
            onChange={(e) => {
              choose(e.target.files?.[0])
              e.target.value = ''
            }}
          />
          <Button variant="outline" onClick={() => inputRef.current?.click()} disabled={busy}>
            <Upload /> {file ? 'Choose a different file' : 'Choose file'}
          </Button>
        </CardContent>
      </Card>

      {preview && !result && (
        <Card className="gap-0 py-0">
          <CardHeader className="border-b py-4">
            <CardTitle className="text-base">What will be imported</CardTitle>
            <CardDescription>
              {preview.payees.new} new of {plural(preview.payees.total, 'payee')} · {preview.accounts.new} new of{' '}
              {plural(preview.accounts.total, 'account')} · {preview.categories.new} new of{' '}
              {plural(preview.categories.total, 'category', 'categories')}. Existing ones keep their settings.
            </CardDescription>
          </CardHeader>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10 pl-4" />
                <TableHead>Month</TableHead>
                <TableHead className="text-right">Paydays</TableHead>
                <TableHead className="text-right">Income</TableHead>
                <TableHead className="pr-4 text-right">Planned</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {preview.months.map((m) => (
                <TableRow key={m.id}>
                  <TableCell className="pl-4">
                    <Checkbox
                      checked={selected.has(m.id)}
                      onCheckedChange={(v) => toggle(m.id, v === true)}
                      aria-label={`Import ${formatMonth(m.id)}`}
                    />
                  </TableCell>
                  <TableCell>
                    <span className="font-medium">{formatMonth(m.id)}</span>
                    {m.exists && (
                      <Badge variant="outline" className="ml-2">
                        Already in app
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{m.paydays}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatCents(m.incomeCents)}</TableCell>
                  <TableCell className="pr-4 text-right tabular-nums">{formatCents(m.plannedCents)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <CardContent className="space-y-4 border-t py-4">
            {preview.months.some((m) => m.exists) && (
              <div className="flex items-center gap-2">
                <Switch id="replace" checked={replace} onCheckedChange={setReplace} />
                <Label htmlFor="replace">
                  Replace months that are already in the app
                  <span className="font-normal text-muted-foreground"> (their plan, actuals and transactions are overwritten)</span>
                </Label>
              </div>
            )}
            {preview.debts.length > 0 && (
              <div className="text-sm">
                <span className="font-medium">Debts:</span>{' '}
                {preview.debts.map((d) => `${d.name} ${formatCents(d.balanceCents)}${d.exists ? ' (update)' : ''}`).join(' · ')}
              </div>
            )}
            {preview.funds.length > 0 && (
              <div className="text-sm">
                <span className="font-medium">Marked as sinking funds:</span> {preview.funds.join(', ')}
                <span className="text-muted-foreground"> (you can change this on the Payees page)</span>
              </div>
            )}
            {preview.warnings.length > 0 && (
              <ul className="space-y-1 text-sm text-muted-foreground">
                {preview.warnings.map((w) => (
                  <li key={w} className="flex gap-2">
                    <CircleAlert className="mt-0.5 size-4 shrink-0 text-warning" />
                    {w}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
          <CardFooter className="justify-between gap-3 border-t py-4">
            <span className="text-sm text-muted-foreground">
              {plural(selected.size, 'month')} selected
              {selectedExisting.length > 0 && !replace && ` (${selectedExisting.length} already in the app will be skipped)`}
            </span>
            <Button onClick={runImport} disabled={busy}>
              Import
            </Button>
          </CardFooter>
        </Card>
      )}

      {result && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <CircleCheck className="size-5 text-success" /> Imported
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            <p>
              Months: {result.monthsCreated.length} added
              {result.monthsReplaced.length > 0 && `, ${result.monthsReplaced.length} replaced`}
              {result.monthsSkipped.length > 0 && `, ${result.monthsSkipped.length} skipped (already in the app)`}
            </p>
            <p>
              {plural(result.payeesCreated, 'payee')}, {plural(result.accountsCreated, 'account')},{' '}
              {plural(result.categoriesCreated, 'category', 'categories')} and {plural(result.debtsCreated, 'debt')} created ·{' '}
              {plural(result.snapshotsAdded, 'debt balance')} recorded
            </p>
          </CardContent>
          <CardFooter className="gap-2">
            <Button asChild>
              <Link to={`/budget/${result.monthsCreated.at(-1) ?? result.monthsReplaced.at(-1) ?? ''}`}>Open Weekly Plan</Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/payees">Review payees</Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/debts">Debt Snowball</Link>
            </Button>
          </CardFooter>
        </Card>
      )}
    </div>
  )
}
