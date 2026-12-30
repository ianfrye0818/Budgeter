import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '@/lib/api'
import { qk } from '@/lib/query-keys'
import type { AuthLogin, AuthPasswordChange, AuthSetup, AuthUserCreate } from '@shared/schemas'
import type { AuthStatus, AuthUser, HouseholdUser } from '@shared/types'

export function useAuthStatus() {
  return useQuery({
    queryKey: qk.auth,
    queryFn: () => api.get<AuthStatus>('/auth/status'),
    staleTime: 60_000,
    retry: false,
  })
}

export function useSetupAccount() {
  const qc = useQueryClient()
  return useMutation({
    meta: { silentError: true },
    mutationFn: (input: AuthSetup) => api.post<{ user: AuthUser }>('/auth/setup', input),
    onSuccess: ({ user }) => {
      qc.setQueryData<AuthStatus>(qk.auth, {
        authEnabled: true,
        needsSetup: false,
        authenticated: true,
        user,
      })
    },
  })
}

export function useLogin() {
  const qc = useQueryClient()
  return useMutation({
    meta: { silentError: true },
    mutationFn: (input: AuthLogin) => api.post<{ user: AuthUser }>('/auth/login', input),
    onSuccess: ({ user }) => {
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== qk.auth[0] })
      qc.setQueryData<AuthStatus>(qk.auth, {
        authEnabled: true,
        needsSetup: false,
        authenticated: true,
        user,
      })
    },
  })
}

export function useLogout() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => api.post<void>('/auth/logout'),
    onSuccess: () => {
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== qk.auth[0] })
      qc.setQueryData<AuthStatus>(qk.auth, {
        authEnabled: true,
        needsSetup: false,
        authenticated: false,
        user: null,
      })
    },
  })
}

export function useChangePassword() {
  return useMutation({
    meta: { silentError: true },
    mutationFn: (input: AuthPasswordChange) => api.post<{ ok: true }>('/auth/password', input),
  })
}

/** Everyone who can sign in to this budget. */
export function useHouseholdUsers() {
  return useQuery({ queryKey: qk.householdUsers, queryFn: () => api.get<HouseholdUser[]>('/auth/users') })
}

export function useAddHouseholdUser() {
  const qc = useQueryClient()
  return useMutation({
    meta: { silentError: true },
    mutationFn: (input: AuthUserCreate) => api.post<HouseholdUser>('/auth/users', input),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.householdUsers }),
  })
}

export function useRemoveHouseholdUser() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => api.delete(`/auth/users/${id}`),
    onSettled: () => qc.invalidateQueries({ queryKey: qk.householdUsers }),
  })
}
