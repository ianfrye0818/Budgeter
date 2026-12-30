import { CircleAlert, Trash2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { HouseholdUser } from '@shared/types'

import { useAddHouseholdUser, useHouseholdUsers, useRemoveHouseholdUser } from './api'

/** Who can sign in to this budget: list, add and remove logins. */
export function PeopleDialog({
  open,
  onOpenChange,
  currentUserId,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  currentUserId: number
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>People</DialogTitle>
          <DialogDescription>
            Each person has their own login. Everyone here can see and edit the whole budget.
          </DialogDescription>
        </DialogHeader>
        <PeopleList currentUserId={currentUserId} />
        <AddPersonForm />
      </DialogContent>
    </Dialog>
  )
}

function PeopleList({ currentUserId }: { currentUserId: number }) {
  const { data, isError } = useHouseholdUsers()
  const remove = useRemoveHouseholdUser()
  const [removing, setRemoving] = useState<HouseholdUser | null>(null)

  if (isError) return <p className="text-sm text-destructive">Could not load the list of people.</p>

  return (
    <>
      <ul className="divide-y rounded-md border">
        {data?.map((user) => (
          <li key={user.id} className="flex min-h-11 items-center justify-between gap-2 px-3 py-1 text-sm">
            <span className="truncate font-medium">{user.username}</span>
            {user.id === currentUserId ? (
              <span className="text-xs text-muted-foreground">You</span>
            ) : (
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Remove ${user.username}`}
                disabled={remove.isPending}
                onClick={() => setRemoving(user)}
              >
                <Trash2 />
              </Button>
            )}
          </li>
        ))}
      </ul>

      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={`Remove ${removing?.username ?? 'this person'}?`}
        description="They'll be signed out and won't be able to sign in again. The budget itself isn't changed."
        confirmLabel="Remove"
        onConfirm={() => {
          if (removing) remove.mutate(removing.id)
          setRemoving(null)
        }}
      />
    </>
  )
}

function AddPersonForm() {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [mismatch, setMismatch] = useState(false)
  const add = useAddHouseholdUser()

  const errorMessage = mismatch ? 'Passwords do not match.' : add.error?.message

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setMismatch(password !== confirmPassword)
    if (password !== confirmPassword) return
    add.mutate(
      { username: username.trim(), password },
      {
        onSuccess: (user) => {
          toast.success(`${user.username} can now sign in`)
          setUsername('')
          setPassword('')
          setConfirmPassword('')
        },
      },
    )
  }

  return (
    <form onSubmit={handleSubmit} className="grid gap-4">
      <h3 className="text-sm font-medium">Add a person</h3>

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
        <Label htmlFor="person-username">Username</Label>
        <Input
          id="person-username"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoComplete="off"
          maxLength={50}
          required
          disabled={add.isPending}
        />
      </div>

      <div className="grid gap-2">
        <Label htmlFor="person-password">Password</Label>
        <Input
          id="person-password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="new-password"
          placeholder="At least 8 characters"
          minLength={8}
          required
          disabled={add.isPending}
        />
        <p className="text-xs text-muted-foreground">They can change it from their own account menu.</p>
      </div>

      <div className="grid gap-2">
        <Label htmlFor="person-confirm-password">Confirm password</Label>
        <Input
          id="person-confirm-password"
          type="password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          autoComplete="new-password"
          minLength={8}
          required
          disabled={add.isPending}
        />
      </div>

      <Button type="submit" className="justify-self-end" disabled={add.isPending}>
        {add.isPending ? 'Adding…' : 'Add person'}
      </Button>
    </form>
  )
}
