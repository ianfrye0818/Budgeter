import { CircleAlert, Wallet } from 'lucide-react'
import { useState, type FormEvent } from 'react'

import { ModeToggle } from '@/components/mode-toggle'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

import { useLogin, useSetupAccount } from './api'

export function AuthScreen({ mode }: { mode: 'setup' | 'login' }) {
  const isSetup = mode === 'setup'
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [localError, setLocalError] = useState<string | null>(null)

  const setup = useSetupAccount()
  const login = useLogin()
  const active = isSetup ? setup : login
  const errorMessage = localError ?? (active.error instanceof Error ? active.error.message : null)

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setLocalError(null)

    const trimmed = username.trim()
    if (!trimmed) {
      setLocalError('Username is required.')
      return
    }

    if (isSetup) {
      if (password.length < 8) {
        setLocalError('Password must be at least 8 characters.')
        return
      }
      if (password !== confirmPassword) {
        setLocalError('Passwords do not match.')
        return
      }
      setup.mutate({ username: trimmed, password })
    } else {
      if (!password) {
        setLocalError('Password is required.')
        return
      }
      login.mutate({ username: trimmed, password })
    }
  }

  return (
    <div className="relative flex min-h-svh flex-col items-center justify-center bg-muted/30 p-4">
      <div className="absolute top-4 right-4">
        <ModeToggle />
      </div>

      <div className="w-full max-w-sm space-y-6">
        <div className="flex flex-col items-center gap-2 text-center">
          <div className="flex size-10 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-xs">
            <Wallet className="size-5" />
          </div>
          <div className="space-y-0.5">
            <h1 className="text-lg font-semibold tracking-tight">Budgeter</h1>
            <p className="text-xs text-muted-foreground">Weekly zero-based budget</p>
          </div>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>{isSetup ? 'Create your account' : 'Sign in'}</CardTitle>
            <CardDescription>
              {isSetup
                ? 'First-time setup: create your account. You can add other people after you sign in.'
                : 'Enter your credentials to open your budget.'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="grid gap-4">
              {errorMessage && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
                >
                  <CircleAlert className="mt-0.5 size-4 shrink-0" />
                  <span>{errorMessage}</span>
                </div>
              )}

              <div className="grid gap-2">
                <Label htmlFor="auth-username">Username</Label>
                <Input
                  id="auth-username"
                  value={username}
                  onChange={(e) => {
                    setUsername(e.target.value)
                    setLocalError(null)
                  }}
                  autoComplete="username"
                  autoFocus
                  required
                  disabled={active.isPending}
                />
              </div>

              <div className="grid gap-2">
                <Label htmlFor="auth-password">Password</Label>
                <Input
                  id="auth-password"
                  type="password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value)
                    setLocalError(null)
                  }}
                  autoComplete={isSetup ? 'new-password' : 'current-password'}
                  placeholder={isSetup ? 'At least 8 characters' : undefined}
                  minLength={isSetup ? 8 : undefined}
                  required
                  disabled={active.isPending}
                />
              </div>

              {isSetup && (
                <div className="grid gap-2">
                  <Label htmlFor="auth-confirm-password">Confirm password</Label>
                  <Input
                    id="auth-confirm-password"
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value)
                      setLocalError(null)
                    }}
                    autoComplete="new-password"
                    minLength={8}
                    required
                    disabled={active.isPending}
                  />
                </div>
              )}

              <Button type="submit" className="mt-1 w-full" disabled={active.isPending}>
                {isSetup
                  ? active.isPending
                    ? 'Creating account…'
                    : 'Create account'
                  : active.isPending
                    ? 'Signing in…'
                    : 'Sign in'}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
