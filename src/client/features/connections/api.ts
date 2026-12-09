import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { useInvalidateRegisters } from '@/features/register/api'
import { api } from '@/lib/api'
import { qk } from '@/lib/query-keys'
import type { PlaidMapRequest } from '@shared/schemas'
import type { Account, PlaidItem, PlaidStatus, PlaidSyncResult } from '@shared/types'

export const usePlaidStatus = () => useQuery({ queryKey: qk.plaid, queryFn: () => api.get<PlaidStatus>('/plaid/status') })

function useInvalidatePlaid() {
  const qc = useQueryClient()
  const registers = useInvalidateRegisters()
  return () => {
    void qc.invalidateQueries({ queryKey: qk.plaid })
    registers()
  }
}

export const useLinkToken = () => useMutation({ mutationFn: (itemId?: number) => api.post<{ linkToken: string }>('/plaid/link-token', { itemId }) })

export function useExchange() {
  const invalidate = useInvalidatePlaid()
  return useMutation({
    mutationFn: (input: { publicToken: string; institutionId?: string | null; institutionName?: string | null }) => api.post<PlaidItem>('/plaid/exchange', input),
    onSuccess: invalidate,
  })
}

export function useMapAccount() {
  const invalidate = useInvalidatePlaid()
  return useMutation({
    mutationFn: ({ itemId, ...input }: PlaidMapRequest & { itemId: number }) => api.post<{ account: Account | null }>(`/plaid/items/${itemId}/map`, input),
    onSuccess: invalidate,
  })
}

export function useSync() {
  const invalidate = useInvalidatePlaid()
  return useMutation({ mutationFn: (itemId?: number) => api.post<PlaidSyncResult>('/plaid/sync', { itemId }), onSuccess: invalidate })
}

export function useRemoveItem() {
  const invalidate = useInvalidatePlaid()
  return useMutation({ mutationFn: (itemId: number) => api.delete(`/plaid/items/${itemId}`), onSuccess: invalidate })
}

/**
 * The Link token in use, kept across the OAuth round trip: OAuth banks send
 * you to their site and back to /plaid/oauth, where Link has to resume with
 * the same token.
 */
const LINK_KEY = 'budgeter.plaidLink'
export type PendingLink = { token: string; itemId?: number }
export const savePendingLink = (p: PendingLink) => sessionStorage.setItem(LINK_KEY, JSON.stringify(p))
export const takePendingLink = (): PendingLink | null => {
  const raw = sessionStorage.getItem(LINK_KEY)
  return raw ? (JSON.parse(raw) as PendingLink) : null
}
export const clearPendingLink = () => sessionStorage.removeItem(LINK_KEY)
