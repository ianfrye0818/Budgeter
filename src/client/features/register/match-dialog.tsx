import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { formatDate } from '@shared/dates'
import { formatCents } from '@shared/money'
import type { RegisterEntry } from '@shared/types'

import { useCandidates, useMatch } from './api'

/** Match a new download to an entry you typed in yourself (same account and amount). */
export function MatchDialog({ entry, onOpenChange }: { entry: RegisterEntry | undefined; onOpenChange: (open: boolean) => void }) {
  const { data: candidates, isLoading } = useCandidates(entry?.id)
  const match = useMatch()

  return (
    <Dialog open={!!entry} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Match to an entry</DialogTitle>
          <DialogDescription>
            {entry && (
              <>
                The bank’s {formatCents(entry.amountCents)} on {formatDate(entry.date)} ({entry.download?.name ?? entry.payeeName}) replaces the
                entry you pick, which keeps its payee and category.
              </>
            )}
          </DialogDescription>
        </DialogHeader>
        {isLoading ? (
          <Skeleton className="h-16" />
        ) : !candidates?.length ? (
          <p className="text-sm text-muted-foreground">No typed-in entries in this account have the same amount within 30 days.</p>
        ) : (
          <div className="grid gap-2">
            {candidates.map((c) => (
              <button
                key={c.id}
                type="button"
                className="flex items-center justify-between rounded-md border px-3 py-2 text-left text-sm hover:bg-muted"
                disabled={match.isPending}
                onClick={() => entry && match.mutate({ id: entry.id, targetEntryId: c.id }, { onSuccess: () => onOpenChange(false) })}
              >
                <span>
                  <span className="font-medium">{c.payeeName || 'No payee'}</span>
                  {c.checkNumber && <span className="text-muted-foreground"> · #{c.checkNumber}</span>}
                  {c.memo && <span className="text-muted-foreground"> · {c.memo}</span>}
                </span>
                <span className="text-muted-foreground tabular-nums">
                  {formatDate(c.date)} · {formatCents(c.amountCents)}
                </span>
              </button>
            ))}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
