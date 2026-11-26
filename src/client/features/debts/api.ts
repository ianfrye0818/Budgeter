import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '@/lib/api'
import { createCrudHooks } from '@/lib/crud'
import { qk } from '@/lib/query-keys'
import type { DebtCreate, DebtUpdate, SnapshotCreate } from '@shared/schemas'
import type { Debt } from '@shared/types'

export const debtHooks = createCrudHooks<Debt, DebtCreate, DebtUpdate>(qk.debts, '/debts', [])

export function useAddSnapshot() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ debtId, ...input }: SnapshotCreate & { debtId: number }) => api.post<Debt>(`/debts/${debtId}/snapshots`, input),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.debts }),
  })
}

export function useDeleteSnapshot() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ debtId, snapshotId }: { debtId: number; snapshotId: number }) =>
      api.delete(`/debts/${debtId}/snapshots/${snapshotId}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.debts }),
  })
}

const settingsKey = ['settings'] as const

export function useSettings() {
  return useQuery({ queryKey: settingsKey, queryFn: () => api.get<Record<string, string>>('/settings') })
}

export function useSetSetting() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ key, value }: { key: string; value: string }) => api.put(`/settings/${key}`, { value }),
    onSuccess: () => qc.invalidateQueries({ queryKey: settingsKey }),
  })
}
