import { Landmark, Plug, RefreshCw, Trash2, TriangleAlert } from 'lucide-react'
import { useCallback, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { EmptyState } from '@/components/empty-state'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { accountHooks } from '@/features/accounts/api'
import { plural } from '@/lib/format'
import type { PlaidItem, PlaidLinkedAccount } from '@shared/types'

import { savePendingLink, useLinkToken, usePlaidStatus, useRemoveItem, useSync, type PendingLink } from './api'
import { MapAccountDialog } from './map-account-dialog'
import { PlaidLinkLauncher } from './plaid-link'

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : 'never')

/** /connections — banks linked through Plaid and which register each account feeds. */
export function ConnectionsPage() {
  const { data: status, isLoading } = usePlaidStatus()
  const { data: accounts = [] } = accountHooks.useList()
  const linkToken = useLinkToken()
  const sync = useSync()
  const remove = useRemoveItem()
  const navigate = useNavigate()
  const location = useLocation()
  const [link, setLink] = useState<PendingLink>()
  const [mapping, setMapping] = useState<{ item: PlaidItem; account: PlaidLinkedAccount }>()
  const [removing, setRemoving] = useState<PlaidItem>()
  const [newItemId, setNewItemId] = useState<number | undefined>((location.state as { mapItemId?: number } | null)?.mapItemId)

  function startLink(itemId?: number) {
    linkToken.mutate(itemId, {
      onSuccess: ({ linkToken: token }) => {
        const pending = { token, itemId }
        savePendingLink(pending)
        setLink(pending)
      },
    })
  }

  // After linking, walk through the new connection's accounts one at a time.
  // Accounts already offered (skipping one doesn't re-open it):
  const [asked, setAsked] = useState<Set<string>>(new Set())
  const newItem = status?.items.find((i) => i.id === newItemId)
  const walk = newItem?.accounts.find((a) => !a.accountId && !asked.has(a.plaidAccountId))
  const dialog = mapping ?? (newItem && walk ? { item: newItem, account: walk } : undefined)

  function closeDialog() {
    if (!mapping && newItem && walk) {
      const done = new Set(asked).add(walk.plaidAccountId)
      setAsked(done)
      if (!newItem.accounts.some((a) => !a.accountId && !done.has(a.plaidAccountId))) {
        // Every account offered: download right away instead of waiting for the schedule.
        setNewItemId(undefined)
        navigate(location.pathname, { replace: true, state: null })
        sync.mutate(newItem.id, { onSuccess: (r) => toast.success(`Downloaded ${plural(r.created + r.matched, 'transaction')}`) })
      }
    }
    setMapping(undefined)
  }

  const closeLink = useCallback(() => setLink(undefined), [])

  if (isLoading) return <Skeleton className="h-64" />

  const accountName = (id: number | null) => accounts.find((a) => a.id === id)?.name

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title="Connections"
        description={
          status?.enabled
            ? `Banks download into your registers automatically. ${plural(status.items.length, 'connection')} in use.`
            : 'Connect banks through Plaid to download transactions every day.'
        }
        actions={
          status?.enabled && (
            <>
              {!!status.items.length && (
                <Button variant="outline" disabled={sync.isPending} onClick={() => sync.mutate(undefined, { onSuccess: (r) => toast.success(r.errors.length ? r.errors.join('; ') : `${plural(r.created, 'new transaction')}, ${r.matched} matched`) })}>
                  <RefreshCw className={sync.isPending ? 'animate-spin' : undefined} /> Sync now
                </Button>
              )}
              <Button disabled={linkToken.isPending} onClick={() => startLink()}>
                <Plug /> Connect a bank
              </Button>
            </>
          )
        }
      />

      {!status?.enabled ? (
        <EmptyState icon={Plug} title="Bank connections are off" description={status?.reason ?? 'Plaid isn’t set up on this server.'} />
      ) : !status.items.length ? (
        <EmptyState
          icon={Landmark}
          title="No banks connected"
          description="Connect a bank to download its transactions into your registers. Apple Card isn’t available through Plaid: import its QFX statements instead."
          action={
            <Button asChild variant="outline">
              <Link to="/import">Import a QFX file</Link>
            </Button>
          }
        />
      ) : (
        status.items.map((item) => (
          <Card key={item.id}>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <div className="space-y-1">
                <CardTitle className="flex items-center gap-2">
                  {item.institutionName ?? 'Bank'}
                  {item.status === 'login_required' && <Badge variant="destructive">Sign in again</Badge>}
                  {item.status === 'error' && <Badge variant="outline">Sync problem</Badge>}
                </CardTitle>
                <div className="text-sm text-muted-foreground">Last synced {when(item.lastSyncedAt)}</div>
              </div>
              <div className="flex gap-2">
                {item.status !== 'ok' && (
                  <Button size="sm" onClick={() => startLink(item.id)}>
                    Fix connection
                  </Button>
                )}
                <Button size="sm" variant="ghost" aria-label={`Sync ${item.institutionName}`} disabled={sync.isPending} onClick={() => sync.mutate(item.id)}>
                  <RefreshCw />
                </Button>
                <Button size="sm" variant="ghost" className="text-destructive" aria-label={`Remove ${item.institutionName}`} onClick={() => setRemoving(item)}>
                  <Trash2 />
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-2">
              {item.lastError && (
                <p className="flex items-center gap-2 text-sm text-destructive">
                  <TriangleAlert className="size-4" /> {item.lastError}
                </p>
              )}
              {item.accounts.map((a) => (
                <div key={a.plaidAccountId} className="flex items-center justify-between gap-3 rounded-md border px-3 py-2 text-sm">
                  <div>
                    <span className="font-medium">{a.name}</span>
                    {a.mask && <span className="text-muted-foreground"> ··{a.mask}</span>}
                    <span className="text-muted-foreground"> · {a.subtype ?? a.type}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    {a.accountId ? (
                      <Link to={`/register/${a.accountId}`} className="hover:underline">
                        → {accountName(a.accountId)}
                      </Link>
                    ) : (
                      <span className="text-muted-foreground">Not downloaded</span>
                    )}
                    <Button size="sm" variant="outline" onClick={() => setMapping({ item, account: a })}>
                      {a.accountId ? 'Change' : 'Set up'}
                    </Button>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        ))
      )}

      {link && <PlaidLinkLauncher link={link} onLinked={(item) => setNewItemId(item.id)} onDone={closeLink} />}
      <MapAccountDialog item={dialog?.item} account={dialog?.account} onOpenChange={(o) => !o && closeDialog()} />
      <ConfirmDialog
        open={!!removing}
        onOpenChange={(o) => !o && setRemoving(undefined)}
        title={`Disconnect ${removing?.institutionName ?? 'this bank'}?`}
        description="Downloads stop and the connection is removed at Plaid (freeing one of your connections). Your registers and their entries stay."
        onConfirm={() => removing && remove.mutate(removing.id)}
      />
    </div>
  )
}
