import { useState } from 'react'
import { useNavigate } from 'react-router'

import { Skeleton } from '@/components/ui/skeleton'

import { takePendingLink } from './api'
import { PlaidLinkLauncher } from './plaid-link'

/** /plaid/oauth — where OAuth banks send you back to finish linking (register this URL in the Plaid dashboard). */
export function PlaidOAuthReturn() {
  const navigate = useNavigate()
  const [link] = useState(takePendingLink)
  const finish = () => navigate('/connections', { replace: true })

  if (!link) {
    return <p className="text-sm text-muted-foreground">This link has expired. Start again from the Connections page.</p>
  }
  return (
    <>
      <Skeleton className="h-32" />
      <PlaidLinkLauncher
        link={link}
        receivedRedirectUri={window.location.href}
        onLinked={(item) => navigate('/connections', { replace: true, state: { mapItemId: item.id } })}
        onDone={finish}
      />
    </>
  )
}
