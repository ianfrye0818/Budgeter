import { Wallet } from 'lucide-react'
import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

import { useAuthStatus } from './api'
import { AuthScreen } from './auth-screen'

/**
 * Blocks mounting app routes until the user is signed in (or auth is disabled,
 * as in the local Mac desktop app). On a fresh database, prompts to create the
 * single account first.
 */
export function AuthGate({ children }: { children: ReactNode }) {
  const { data, isPending, isError, refetch } = useAuthStatus()

  if (isPending) {
    return (
      <div className="flex min-h-svh items-center justify-center bg-background">
        <div className="flex items-center gap-2.5 text-sm text-muted-foreground">
          <div className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Wallet className="size-4" />
          </div>
          <span>Loading…</span>
        </div>
      </div>
    )
  }

  if (isError || !data) {
    return (
      <div className="flex min-h-svh items-center justify-center bg-muted/30 p-4">
        <Card className="w-full max-w-sm">
          <CardHeader>
            <CardTitle>Could not reach Budgeter</CardTitle>
            <CardDescription>Check that the server is running and try again.</CardDescription>
          </CardHeader>
          <CardContent>
            <Button onClick={() => void refetch()} className="w-full">
              Retry
            </Button>
          </CardContent>
        </Card>
      </div>
    )
  }

  if (data.needsSetup) return <AuthScreen mode="setup" />
  if (!data.authenticated) return <AuthScreen mode="login" />

  return <>{children}</>
}
