import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '@/lib/api'
import { qk } from '@/lib/query-keys'
import type { BankRule, EntryCreate, EntryUpdate, ReconcileRequest } from '@shared/schemas'
import type { IngestResult, MatchCandidate, MemorizedPayee, OfxPreview, RegisterEntry, RegisterView, ReviewList } from '@shared/types'

/** Register changes can touch any register, the review inbox and everything the budget shows. */
export function useInvalidateRegisters() {
  const qc = useQueryClient()
  return () => {
    for (const key of [['register'], ['register-payees'], qk.review, ['plan'], ['results'], ['transactions'], qk.funds, qk.debts, qk.trends, qk.accounts]) {
      void qc.invalidateQueries({ queryKey: key })
    }
  }
}

export const useRegister = (accountId: number | undefined) =>
  useQuery({
    queryKey: qk.register(accountId ?? 0),
    queryFn: () => api.get<RegisterView>(`/register/${accountId}`),
    enabled: !!accountId,
  })

export const useReview = () => useQuery({ queryKey: qk.review, queryFn: () => api.get<ReviewList>('/register/review') })

export function useCreateEntry() {
  const invalidate = useInvalidateRegisters()
  return useMutation({
    mutationFn: ({ accountId, ...input }: EntryCreate & { accountId: number }) => api.post<RegisterEntry>(`/register/${accountId}/entries`, input),
    onSuccess: invalidate,
  })
}

export function useUpdateEntry() {
  const invalidate = useInvalidateRegisters()
  return useMutation({
    mutationFn: ({ id, ...input }: EntryUpdate & { id: number }) => api.patch<RegisterEntry>(`/register/entries/${id}`, input),
    onSuccess: invalidate,
  })
}

export function useDeleteEntry() {
  const invalidate = useInvalidateRegisters()
  return useMutation({ mutationFn: (id: number) => api.delete(`/register/entries/${id}`), onSuccess: invalidate })
}

export function useAccept() {
  const invalidate = useInvalidateRegisters()
  return useMutation({ mutationFn: (ids: number[]) => api.post<{ accepted: number }>('/register/accept', { ids }), onSuccess: invalidate })
}

export function useUnmatch() {
  const invalidate = useInvalidateRegisters()
  return useMutation({ mutationFn: (id: number) => api.post(`/register/entries/${id}/unmatch`), onSuccess: invalidate })
}

export const useCandidates = (entryId: number | undefined) =>
  useQuery({
    queryKey: ['match-candidates', entryId],
    queryFn: () => api.get<MatchCandidate[]>(`/register/entries/${entryId}/candidates`),
    enabled: !!entryId,
    staleTime: 0,
  })

export function useMatch() {
  const invalidate = useInvalidateRegisters()
  return useMutation({
    mutationFn: ({ id, targetEntryId }: { id: number; targetEntryId: number }) => api.post(`/register/entries/${id}/match`, { targetEntryId }),
    onSuccess: invalidate,
  })
}

export function useReconcile() {
  const invalidate = useInvalidateRegisters()
  return useMutation({
    mutationFn: ({ accountId, ...input }: ReconcileRequest & { accountId: number }) =>
      api.post<{ reconciled: number; difference: number }>(`/register/${accountId}/reconcile`, input),
    onSuccess: invalidate,
  })
}

export function useSaveBankRule() {
  const qc = useQueryClient()
  const invalidate = useInvalidateRegisters()
  return useMutation({
    mutationFn: ({ apply, ...rule }: BankRule & { apply?: boolean }) => api.post<{ applied: number }>(`/register/rules${apply ? '?apply=1' : ''}`, rule),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qk.bankRules })
      invalidate()
    },
  })
}

// QFX / OFX files
export function useOfxPreview() {
  return useMutation({ mutationFn: (file: string) => api.post<OfxPreview>('/ofx-import/preview', { file }) })
}

export function useOfxApply() {
  const invalidate = useInvalidateRegisters()
  return useMutation({
    mutationFn: (input: { file: string; accountMap: Record<string, number> }) => api.post<IngestResult>('/ofx-import/apply', input),
    onSuccess: invalidate,
  })
}

export const useMemorizedPayees = () =>
  useQuery({ queryKey: ['register-payees'], queryFn: () => api.get<MemorizedPayee[]>('/register/payees'), staleTime: 60_000 })
