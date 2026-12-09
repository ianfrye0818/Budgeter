import { FileUp } from 'lucide-react'
import { useState, type DragEvent } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { accountHooks } from '@/features/accounts/api'
import { useOfxApply, useOfxPreview } from '@/features/register/api'
import { plural } from '@/lib/format'
import { cn } from '@/lib/utils'
import { formatDate } from '@shared/dates'
import { formatCents } from '@shared/money'
import type { IngestResult, OfxPreview } from '@shared/types'

const range = (r: { from: string; to: string } | null) =>
  r ? `${formatDate(r.from, { month: 'short', day: 'numeric' })} – ${formatDate(r.to, { month: 'short', day: 'numeric', year: 'numeric' })}` : 'no transactions'

/**
 * QFX / OFX statement files: Apple Card (Wallet → Card Balance → export as
 * QFX) and any bank's "Quicken Web Connect" download. Rows go into the
 * account's register and are matched to entries typed in by hand.
 */
export function QfxImport() {
  const { data: accounts = [] } = accountHooks.useList()
  const preview = useOfxPreview()
  const apply = useOfxApply()
  const [file, setFile] = useState<{ name: string; text: string }>()
  const [parsed, setParsed] = useState<OfxPreview>()
  const [map, setMap] = useState<Record<string, number>>({})
  const [result, setResult] = useState<IngestResult & { accounts: number[] }>()
  const [dragging, setDragging] = useState(false)

  async function choose(f: File | undefined) {
    if (!f) return
    const text = await f.text()
    setResult(undefined)
    preview.mutate(text, {
      onSuccess: (p) => {
        setFile({ name: f.name, text })
        setParsed(p)
        setMap(Object.fromEntries(p.accounts.flatMap((a) => (a.accountId ? [[a.key, a.accountId]] : []))))
      },
    })
  }

  function onDrop(e: DragEvent) {
    e.preventDefault()
    setDragging(false)
    void choose(e.dataTransfer.files[0])
  }

  function runImport() {
    if (!file) return
    apply.mutate(
      { file: file.text, accountMap: map },
      {
        onSuccess: (r) => {
          setResult({ ...r, accounts: Object.values(map) })
          setParsed(undefined)
          setFile(undefined)
          toast.success('Imported')
        },
      },
    )
  }

  return (
    <div className="space-y-4">
      <label
        onDragOver={(e) => {
          e.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cn(
          'flex cursor-pointer flex-col items-center gap-2 rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground transition-colors',
          dragging && 'border-primary bg-primary/5',
        )}
      >
        <FileUp className="size-6" />
        <span>
          <span className="font-medium text-foreground">Choose a .qfx or .ofx file</span> or drop it here
        </span>
        <span>Apple Card: in Wallet, open the card, tap Card Balance, pick a statement and export it as QFX.</span>
        <input type="file" accept=".qfx,.ofx,application/x-ofx,application/vnd.intu.qfx" className="sr-only" onChange={(e) => void choose(e.target.files?.[0])} />
      </label>

      {parsed && file && (
        <Card>
          <CardContent className="space-y-4">
            <div className="text-sm">
              <span className="font-medium">{file.name}</span>
            </div>
            {parsed.accounts.map((a) => (
              <div key={a.key} className="grid gap-2 rounded-md border p-3 sm:grid-cols-[1fr_16rem] sm:items-center">
                <div className="text-sm">
                  <div className="font-medium">
                    {a.type === 'credit' ? 'Card' : 'Account'} ending {a.mask}
                  </div>
                  <div className="text-muted-foreground">
                    {plural(a.rowCount, 'transaction')} · {range(a.range)}
                    {a.ledgerBalanceCents !== null && ` · statement balance ${formatCents(a.type === 'credit' ? -a.ledgerBalanceCents : a.ledgerBalanceCents)}`}
                  </div>
                  {(a.duplicates > 0 || a.beforeStart > 0) && (
                    <div className="text-muted-foreground">
                      {a.duplicates > 0 && `${plural(a.duplicates, 'transaction')} already imported. `}
                      {a.beforeStart > 0 && `${plural(a.beforeStart, 'transaction')} before the register start date will be skipped.`}
                    </div>
                  )}
                </div>
                <div className="grid gap-1">
                  <Label className="sr-only" htmlFor={`map-${a.key}`}>
                    Budgeter account
                  </Label>
                  <Select value={map[a.key] ? String(map[a.key]) : ''} onValueChange={(v) => setMap((m) => ({ ...m, [a.key]: Number(v) }))}>
                    <SelectTrigger id={`map-${a.key}`} className={cn('w-full', !map[a.key] && 'border-warning')}>
                      <SelectValue placeholder="Import into…" />
                    </SelectTrigger>
                    <SelectContent>
                      {accounts
                        .filter((x) => !x.archived)
                        .map((x) => (
                          <SelectItem key={x.id} value={String(x.id)}>
                            {x.name}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            ))}
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setParsed(undefined)}>
                Cancel
              </Button>
              <Button disabled={!Object.keys(map).length || apply.isPending} onClick={runImport}>
                Import
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {result && (
        <Card>
          <CardContent className="space-y-2 text-sm">
            <div className="font-medium">
              {plural(result.created, 'new transaction')}, {plural(result.matched, 'matched to entries you typed in', 'matched to entries you typed in')}
            </div>
            {(result.duplicates > 0 || result.beforeStart > 0) && (
              <div className="text-muted-foreground">
                Skipped {plural(result.duplicates + result.beforeStart, 'transaction')} ({result.duplicates} already imported, {result.beforeStart} before the register start).
              </div>
            )}
            <div className="flex gap-2 pt-1">
              <Button size="sm" asChild>
                <Link to="/review">Review them</Link>
              </Button>
              {result.accounts[0] && (
                <Button size="sm" variant="outline" asChild>
                  <Link to={`/register/${result.accounts[0]}`}>Open register</Link>
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
