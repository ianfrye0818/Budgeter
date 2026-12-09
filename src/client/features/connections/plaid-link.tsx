import { useEffect } from 'react'
import { usePlaidLink } from 'react-plaid-link'
import { toast } from 'sonner'

import type { PlaidItem } from '@shared/types'

import { clearPendingLink, useExchange, type PendingLink } from './api'

/**
 * Opens Plaid Link as soon as it's ready. New connections are exchanged
 * here; update mode (signing in again) needs no exchange.
 */
export function PlaidLinkLauncher({
  link,
  receivedRedirectUri,
  onLinked,
  onDone,
}: {
  link: PendingLink
  /** Set when resuming after an OAuth bank sent you back. */
  receivedRedirectUri?: string
  onLinked?: (item: PlaidItem) => void
  onDone: () => void
}) {
  const exchange = useExchange()
  const { open, ready, error } = usePlaidLink({
    token: link.token,
    receivedRedirectUri,
    onSuccess: (publicToken, metadata) => {
      clearPendingLink()
      if (link.itemId || !publicToken) {
        toast.success('Signed in again. Downloads will resume on the next sync.')
        onDone()
        return
      }
      exchange.mutate(
        { publicToken, institutionId: metadata.institution?.institution_id, institutionName: metadata.institution?.name },
        {
          onSuccess: (item) => {
            onLinked?.(item)
            onDone()
          },
          onError: onDone,
        },
      )
    },
    onExit: (err) => {
      clearPendingLink()
      if (err) toast.error(err.display_message || err.error_message || 'Linking was cancelled')
      onDone()
    },
  })

  useEffect(() => {
    if (ready) open()
  }, [ready, open])

  useEffect(() => {
    if (error) {
      toast.error('Could not load Plaid Link')
      onDone()
    }
  }, [error, onDone])

  return null
}
