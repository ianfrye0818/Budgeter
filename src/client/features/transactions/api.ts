import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '@/lib/api'
import { qk } from '@/lib/query-keys'
import type { TransactionCreate, TransactionUpdate } from '@shared/schemas'
import type { Transaction } from '@shared/types'

export type TransactionFilters = { month?: string; payeeId?: number; accountId?: number; paydayId?: number }

export function useTransactions(filters: TransactionFilters, enabled = true) {
  const params = new URLSearchParams()
  for (const [k, v] of Object.entries(filters)) if (v !== undefined) params.set(k, String(v))
  return useQuery({
    queryKey: qk.transactions(filters),
    queryFn: () => api.get<Transaction[]>(`/transactions?${params}`),
    enabled,
  })
}

/** Transactions change actuals everywhere, so refresh every derived view. */
function useInvalidate() {
  const qc = useQueryClient()
  return () => {
    for (const key of [['transactions'], ['plan'], ['months'], ['results'], qk.funds, qk.debts, qk.trends]) {
      qc.invalidateQueries({ queryKey: key })
    }
  }
}

export function useCreateTransaction() {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (input: TransactionCreate) => api.post<Transaction>('/transactions', input),
    onSuccess: invalidate,
  })
}

export function useUpdateTransaction() {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: ({ id, ...input }: TransactionUpdate & { id: number }) => api.patch<Transaction>(`/transactions/${id}`, input),
    onSuccess: invalidate,
  })
}

export function useDeleteTransaction() {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: (id: number) => api.delete(`/transactions/${id}`), onSuccess: invalidate })
}
