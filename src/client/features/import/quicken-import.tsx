import { useQueryClient } from '@tanstack/react-query'
import { ChevronDown, CircleAlert, CircleCheck, Download, FileText, Plus, Upload } from 'lucide-react'
import { useMemo, useRef, useState, type DragEvent } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { categoryHooks, payeeHooks } from '@/features/payees/api'
import { PayeeSelect } from '@/features/payees/payee-select'
import { api } from '@/lib/api'
import { plural } from '@/lib/format'
import { cn } from '@/lib/utils'
import { formatDate, formatMonth } from '@shared/dates'
import { formatCents } from '@shared/money'
import { STANDARD_COLUMNS, STANDARD_EXAMPLE } from '@shared/quicken'
import type { ActualsPreview, ActualsResult, ImportRule, ImportTarget } from '@shared/types'

import { PreviousImports } from './previous-imports'
import { TargetSelect } from './target-select'

const same = (a: ImportTarget | null, b: ImportTarget | null) =>
  (a?.target ?? null) === (b?.target ?? null) && (a?.targetId ?? null) === (b?.targetId ?? null)

function downloadSample() {
  const url = URL.createObjectURL(new Blob([STANDARD_EXAMPLE + '\n'], { type: 'text/csv' }))
  const a = Object.assign(document.createElement('a'), { href: url, download: 'budgeter-actuals-sample.csv' })
  a.click()
  URL.revokeObjectURL(url)
}

/** Monthly: bring actuals in from a Quicken CSV, mapping its categories to budget lines. */
export function QuickenImport() {
  const qc = useQueryClient()
  const inputRef = useRef<HTMLInputElement>(null)
  const [fileName, setFileName] = useState<string>()
  const [csv, setCsv] = useState<string>()
  const [preview, setPreview] = useState<ActualsPreview>()
  const [categoryMap, setCategoryMap] = useState<Record<string, ImportTarget | null>>({})
  const [payeeMap, setPayeeMap] = useState<Record<string, ImportTarget | null>>({})
  const [showPayees, setShowPayees] = useState(false)
  const [payeeFilter, setPayeeFilter] = useState('')
  const [result, setResult] = useState<ActualsResult>()
  const [busy, setBusy] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [showFormat, setShowFormat] = useState(false)
  // Catch-all payee for spending in unmapped categories (remembered on the server).
  const [fallback, setFallback] = useState<number | null>(null)
  const { data: allPayees = [] } = payeeHooks.useList()
  const { data: allCategories = [] } = categoryHooks.useList()
  const createCategory = categoryHooks.useCreate()
  const createPayee = payeeHooks.useCreate()
  const fallbackName = allPayees.find((p) => p.id === fallback)?.name

  async function choose(file: File | undefined) {
    if (file) await load(await file.text(), file.name)
  }

  /** Read a file's mappings (also used to go back and adjust after importing). */
  async function load(text: string, name: string) {
    setBusy(true)
    setResult(undefined)
    try {
      const p = await api.post<ActualsPreview>('/actuals-import/preview', { csv: text })
      setFileName(name)
      setCsv(text)
      setPreview(p)
      setCategoryMap(Object.fromEntries(p.categories.map((c) => [c.key, c.rule ?? c.suggestion])))
      setPayeeMap(Object.fromEntries(p.payees.map((x) => [x.key, x.rule ?? x.suggestion])))
      setFallback(p.fallbackPayeeId)
      // Open the exceptions list if there's anything already in it.
      setShowPayees(p.payees.some((x) => x.rule || x.suggestion))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not read that file')
    } finally {
      setBusy(false)
    }
  }

  // Rows in a category already handled by payee mappings (payees seen only in that category).
  const coveredRows = (c: ActualsPreview['categories'][number]) =>
    (preview?.payees ?? [])
      .filter((p) => payeeMap[p.key] && p.categories.length === 1 && p.categories[0] === c.label)
      .reduce((n, p) => n + p.count, 0)
  const isCovered = (c: ActualsPreview['categories'][number]) => !categoryMap[c.key] && coveredRows(c) >= c.count
  const unmapped = preview?.categories.filter((c) => !categoryMap[c.key] && !isCovered(c)) ?? []
  const unmappedRows = unmapped.reduce((n, c) => n + c.count - coveredRows(c), 0)
  const notStarted = preview?.months.filter((m) => !m.started) ?? []
  const visiblePayees = useMemo(() => {
    const q = payeeFilter.trim().toLowerCase()
    return (preview?.payees ?? []).filter(
      (p) => !q || p.label.toLowerCase().includes(q) || p.categories.some((c) => c.toLowerCase().includes(q)),
    )
  }, [preview, payeeFilter])

  /** One click: an "Unplanned" category with an "Unbudgeted spending" payee, set as the catch-all. */
  async function createCatchAll() {
    try {
      const category =
        allCategories.find((c) => /unplanned/i.test(c.name)) ?? (await createCategory.mutateAsync({ name: 'Unplanned' }))
      const payee = await createPayee.mutateAsync({ categoryId: category.id, name: 'Unbudgeted spending' })
      setFallback(payee.id)
      toast.success('Created “Unbudgeted spending” in the Unplanned category')
    } catch {
      // the mutation cache already showed the error
    }
  }

  async function runImport() {
    if (!preview || !csv) return
    // Send every category mapping, and payee exceptions that changed (or are new).
    const rules: ImportRule[] = []
    for (const c of preview.categories) {
      const t = categoryMap[c.key]
      if (t) rules.push({ kind: 'category', key: c.key, label: c.label, ...t })
    }
    for (const p of preview.payees) {
      const t = payeeMap[p.key] ?? null
      if (t) rules.push({ kind: 'payee', key: p.key, label: p.label, ...t })
      else if (p.rule) rules.push({ kind: 'payee', key: p.key, label: p.label, target: 'clear', targetId: null })
    }
    setBusy(true)
    try {
      const r = await api.post<ActualsResult>('/actuals-import/apply', { csv, rules, fallbackPayeeId: fallback, fileName })
      setResult(r)
      await qc.invalidateQueries()
      toast.success('Actuals imported')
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

  const lastMonth = preview?.months.filter((m) => m.started).at(-1)?.id

  return (
    <div className="space-y-5">
      <p className="text-sm text-muted-foreground">
        Export your transactions from Quicken as a CSV each month. Map each Quicken category to a budget line once,
        and it’s remembered next time.
      </p>

      <Card className="gap-0 py-0">
        <button
          type="button"
          className="flex w-full items-center gap-2 px-6 py-4 text-left text-sm font-medium"
          onClick={() => setShowFormat((v) => !v)}
          aria-expanded={showFormat}
        >
          <FileText className="size-4 text-muted-foreground" />
          What should the export look like?
          <ChevronDown className={cn('ml-auto size-4 transition-transform', showFormat && 'rotate-180')} />
        </button>
        {showFormat && (
          <CardContent className="space-y-3 border-t py-4 text-sm">
            <p>
              Build a Quicken transaction report with these columns, in any order, and export it as CSV:{' '}
              <span className="font-medium">{STANDARD_COLUMNS.join(', ')}</span>.
            </p>
            <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
              <li>
                <span className="text-foreground">Date, Category and Amount</span> are required. Spending is negative,
                money in is positive (Quicken’s default).
              </li>
              <li>Payee lets you map individual payees; Account is matched to your accounts by name.</li>
              <li>Report titles, subtotals and totals are fine. Rows without a date are skipped.</li>
              <li>Transfers (categories like [Savings]) can be ignored.</li>
              <li>Exporting the same dates again replaces what was imported before, so re-exports never double up.</li>
            </ul>
            <pre className="overflow-x-auto rounded-md bg-muted p-3 font-mono text-xs">{STANDARD_EXAMPLE}</pre>
            <Button variant="outline" size="sm" onClick={downloadSample}>
              <Download /> Download sample CSV
            </Button>
          </CardContent>
        )}
      </Card>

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
            <FileText className="size-5 text-muted-foreground" />
          </div>
          <div>
            <p className="font-medium">{fileName ?? 'Drop your Quicken CSV here'}</p>
            <p className="text-sm text-muted-foreground">Nothing changes until you press Import.</p>
          </div>
          <input
            ref={inputRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => {
              choose(e.target.files?.[0])
              e.target.value = ''
            }}
          />
          <Button variant="outline" onClick={() => inputRef.current?.click()} disabled={busy}>
            <Upload /> {fileName ? 'Choose a different file' : 'Choose file'}
          </Button>
        </CardContent>
      </Card>

      {(!preview || result) && <PreviousImports onOpen={load} disabled={busy} />}

      {preview && !result && (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                {plural(preview.rowCount, 'transaction')}
                {preview.range && (
                  <span className="font-normal text-muted-foreground">
                    {' '}
                    · {formatDate(preview.range.from, { month: 'short', day: 'numeric' })} –{' '}
                    {formatDate(preview.range.to, { month: 'short', day: 'numeric', year: 'numeric' })}
                  </span>
                )}
              </CardTitle>
              <CardDescription className="flex flex-wrap gap-2">
                {preview.months.map((m) => (
                  <Badge key={m.id} variant={m.started ? 'secondary' : 'outline'} className={cn(!m.started && 'border-warning text-warning')}>
                    {formatMonth(m.id, true)} · {plural(m.rows, 'row')}
                    {!m.started && ' · not started'}
                  </Badge>
                ))}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {notStarted.length > 0 && (
                <p className="flex gap-2 text-warning">
                  <CircleAlert className="mt-0.5 size-4 shrink-0" />
                  Spending in {notStarted.map((m) => formatMonth(m.id)).join(', ')} will be skipped until you start{' '}
                  {notStarted.length === 1 ? 'that month' : 'those months'} on the Weekly Plan.
                </p>
              )}
              {preview.previouslyImported > 0 && (
                <p className="text-muted-foreground">
                  Replaces {plural(preview.previouslyImported, 'transaction')} imported from Quicken before for these dates.
                  Transactions you typed in yourself are kept.
                </p>
              )}
              {preview.accounts.some((a) => !a.accountId) && (
                <p className="text-muted-foreground">
                  Not matched to an account (add one with the same name to match):{' '}
                  {preview.accounts.filter((a) => !a.accountId).map((a) => a.label).join(', ')}
                </p>
              )}
              {preview.skipped.length > 0 && (
                <p className="text-muted-foreground">
                  Couldn’t read {plural(preview.skipped.length, 'line')}:{' '}
                  {preview.skipped.slice(0, 3).map((s) => `line ${s.line} (${s.reason})`).join('; ')}
                  {preview.skipped.length > 3 && '…'}
                </p>
              )}
            </CardContent>
          </Card>

          <Card className="gap-0 py-0">
            <CardHeader className="border-b py-4">
              <CardTitle className="text-base">Map Quicken categories</CardTitle>
              <CardDescription>
                {unmapped.length
                  ? `${plural(unmapped.length, 'category', 'categories')} still need a home. Unmapped rows are skipped.`
                  : 'Every category has a home.'}
              </CardDescription>
            </CardHeader>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-6">Quicken category</TableHead>
                  <TableHead className="text-right">Rows</TableHead>
                  <TableHead className="text-right">Out</TableHead>
                  <TableHead className="text-right">In</TableHead>
                  <TableHead className="w-80 pr-6">Goes to</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {preview.categories.map((c) => {
                  const value = categoryMap[c.key] ?? null
                  const remembered = c.rule && same(c.rule, value)
                  const suggested = !c.rule && c.suggestion && same(c.suggestion, value)
                  return (
                    <TableRow key={c.key}>
                      <TableCell className="pl-6">
                        <div className="font-medium">{c.label}</div>
                        <div className="text-xs text-muted-foreground">
                          {isCovered(c)
                            ? 'Covered by the payee mappings below'
                            : remembered
                              ? 'Remembered from last time'
                              : suggested
                                ? 'Suggested'
                                : !value
                                  ? fallback
                                    ? 'New · spending goes to the catch-all'
                                    : 'New'
                                  : 'Changed'}
                        </div>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{c.count}</TableCell>
                      <TableCell className="text-right tabular-nums">{c.outCents ? formatCents(c.outCents) : ''}</TableCell>
                      <TableCell className="text-right tabular-nums">{c.inCents ? formatCents(c.inCents) : ''}</TableCell>
                      <TableCell className="pr-6">
                        <TargetSelect
                          ariaLabel={`Where ${c.label} goes`}
                          optional={isCovered(c)}
                          value={value}
                          onChange={(t) => setCategoryMap((m) => ({ ...m, [c.key]: t }))}
                        />
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Anything not mapped</CardTitle>
              <CardDescription>
                Spending in categories you haven’t mapped goes here instead of being left out, so your totals still match
                Quicken. Unmapped deposits are always skipped.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap items-center gap-3">
              <PayeeSelect
                value={fallback ?? undefined}
                onChange={(id) => setFallback(id ?? null)}
                allLabel="Skip it (don’t count it)"
                className="w-72"
              />
              {!allPayees.some((p) => /unbudgeted|unplanned/i.test(p.name)) && (
                <Button variant="outline" onClick={createCatchAll} disabled={createPayee.isPending || createCategory.isPending}>
                  <Plus /> Create “Unbudgeted spending”
                </Button>
              )}
            </CardContent>
          </Card>

          <Card className="gap-0 py-0">
            <button
              type="button"
              className="flex w-full items-start gap-2 px-6 py-4 text-left"
              onClick={() => setShowPayees((v) => !v)}
              aria-expanded={showPayees}
            >
              <div className="flex-1">
                <div className="font-medium">Map specific Quicken payees (optional)</div>
                <div className="text-sm text-muted-foreground">
                  For when one Quicken category covers several budget lines, like City Power and Metro Gas both under
                  Utilities, or two paychecks under Salary. A payee mapping wins over its category.
                </div>
              </div>
              <ChevronDown className={cn('mt-1 size-4 transition-transform', showPayees && 'rotate-180')} />
            </button>
            {showPayees && preview.payees.length === 0 && (
              <p className="border-t px-6 py-4 text-sm text-muted-foreground">
                This file has no payee names. Add the Payee column to your Quicken report to map payees one by one.
              </p>
            )}
            {showPayees && preview.payees.length > 0 && (
              <div className="border-t">
                <div className="px-6 py-3">
                  <Input
                    placeholder="Filter payees or categories…"
                    value={payeeFilter}
                    onChange={(e) => setPayeeFilter(e.target.value)}
                    className="max-w-sm"
                    aria-label="Filter payees"
                  />
                </div>
                <div className="max-h-[28rem] overflow-y-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="pl-6">Quicken payee</TableHead>
                        <TableHead className="text-right">Net</TableHead>
                        <TableHead className="w-80 pr-6">Goes to</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {visiblePayees.map((p) => (
                        <TableRow key={p.key}>
                          <TableCell className="pl-6">
                            <div className="font-medium">{p.label}</div>
                            <div className="text-xs text-muted-foreground">
                              {p.categories.join(', ')} · {plural(p.count, 'row')}
                            </div>
                          </TableCell>
                          <TableCell className="text-right tabular-nums">{formatCents(p.netCents)}</TableCell>
                          <TableCell className="pr-6">
                            <TargetSelect
                              allowUseCategory
                              ariaLabel={`Where ${p.label} goes`}
                              value={payeeMap[p.key] ?? null}
                              onChange={(t) => setPayeeMap((m) => ({ ...m, [p.key]: t }))}
                            />
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </div>
            )}
          </Card>

          <div className="flex flex-wrap items-center justify-end gap-3">
            {unmapped.length > 0 && (
              <span className={cn('text-sm', fallback ? 'text-muted-foreground' : 'text-warning')}>
                {fallback
                  ? `Spending in ${plural(unmapped.length, 'unmapped category', 'unmapped categories')} goes to ${fallbackName}`
                  : `${plural(unmappedRows, 'row')} in unmapped categories will be skipped`}
              </span>
            )}
            <Button onClick={runImport} disabled={busy}>
              Import actuals
            </Button>
          </div>
        </>
      )}

      {result && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <CircleCheck className="size-5 text-success" /> Actuals imported
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            <p>
              {plural(result.transactionsCreated, 'transaction')} added
              {result.transactionsReplaced > 0 && ` (replacing ${result.transactionsReplaced} from an earlier import)`} ·{' '}
              {plural(result.incomeUpdated, 'paycheck')} recorded as pay received · {result.ignored} ignored
            </p>
            {result.fallbackRows > 0 && (
              <p>
                {formatCents(result.fallbackCents)} from {plural(result.fallbackRows, 'unmapped row')} went to{' '}
                <span className="font-medium">{fallbackName ?? 'the catch-all'}</span> ({result.fallbackCategories.join(', ')}). Map
                those categories next time, or review them under Unplanned spending in Results.
              </p>
            )}
            {result.unmapped > 0 && <p className="text-warning">{plural(result.unmapped, 'row')} skipped because they weren’t mapped.</p>}
            {result.skipped.length > 0 && (
              <p className="text-warning">
                {plural(result.skipped.length, 'row')} skipped: {result.skipped.slice(0, 3).map((s) => `line ${s.line} (${s.reason})`).join('; ')}
                {result.skipped.length > 3 && '…'}
              </p>
            )}
          </CardContent>
          <CardFooter className="gap-2">
            {lastMonth && (
              <Button asChild>
                <Link to={`/budget/${lastMonth}?view=actual`}>See actuals for {formatMonth(lastMonth, true)}</Link>
              </Button>
            )}
            {lastMonth && (
              <Button asChild variant="outline">
                <Link to={`/results/${lastMonth}`}>Results</Link>
              </Button>
            )}
            {csv && fileName && (
              <Button variant="outline" onClick={() => load(csv, fileName)} disabled={busy}>
                Change mappings & re-import
              </Button>
            )}
            <Button variant="ghost" onClick={() => inputRef.current?.click()}>
              Import another file
            </Button>
          </CardFooter>
        </Card>
      )}
    </div>
  )
}
