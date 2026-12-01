import { History } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { plural } from '@/lib/format'
import { formatDate } from '@shared/dates'

import { fetchImportFile, useImportFiles } from './api'

const short = { month: 'short', day: 'numeric' } as const

/** "2026-12-01 14:05:00" (UTC, from SQLite) -> "Dec 1". */
const importedOn = (ts: string) =>
  new Date(`${ts.replace(' ', 'T')}Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })

/**
 * Files imported before. Opening one brings back its mapping screen (with the
 * saved mappings), and importing again replaces what it brought in.
 */
export function PreviousImports({ onOpen, disabled }: { onOpen: (csv: string, fileName: string) => void; disabled?: boolean }) {
  const { data: files = [] } = useImportFiles()
  const [opening, setOpening] = useState<number>()
  if (!files.length) return null

  async function open(id: number) {
    setOpening(id)
    try {
      const file = await fetchImportFile(id)
      onOpen(file.csv, file.fileName)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not open that import')
    } finally {
      setOpening(undefined)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <History className="size-4 text-muted-foreground" /> Previous imports
        </CardTitle>
        <CardDescription>
          Change how an earlier file was mapped and import it again. It replaces what that file brought in.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="divide-y rounded-lg border text-sm">
          {files.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2">
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">{f.fileName}</div>
                <div className="text-muted-foreground">
                  {formatDate(f.dateFrom, short)} – {formatDate(f.dateTo, { ...short, year: 'numeric' })} ·{' '}
                  {plural(f.transactionCount, 'transaction')} · imported {importedOn(f.importedAt)}
                </div>
              </div>
              <Button size="sm" variant="outline" onClick={() => open(f.id)} disabled={disabled || opening !== undefined}>
                {opening === f.id ? 'Opening…' : 'Edit mappings'}
              </Button>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  )
}
