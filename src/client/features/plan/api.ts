import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'

import { api } from '@/lib/api'
import { qk } from '@/lib/query-keys'
import type { YearMonth } from '@shared/dates'
import type { AllocationBatch, AllocationUpsert, IncomeUpsert, MonthCreate, PaydayUpdate } from '@shared/schemas'
import type { MonthListItem, MonthPlan, PlanAllocation } from '@shared/types'

export function useMonths() {
  return useQuery({ queryKey: qk.months, queryFn: () => api.get<MonthListItem[]>('/months') })
}

/** The month's plan, or `null` when the month hasn't been started. */
export function usePlan(ym: YearMonth) {
  return useQuery({
    queryKey: qk.plan(ym),
    queryFn: () => api.get<MonthPlan | null>(`/months/${ym}/plan`),
    enabled: !!ym,
  })
}

/**
 * Every view built from a month's plan. Sinking funds, debts and trends read
 * planned amounts and payday dates, so any plan change must refresh them too.
 */
function invalidatePlanViews(qc: QueryClient, ym: YearMonth) {
  for (const queryKey of [qk.plan(ym), qk.months, ['results'], qk.funds, qk.debts, qk.trends, ['transactions']]) {
    qc.invalidateQueries({ queryKey })
  }
}

/** Refetch everything derived from a month once no edits are in flight. */
function useSettle(ym: YearMonth, mutationKey: readonly unknown[]) {
  const qc = useQueryClient()
  return () => {
    // Avoid refetching over a newer optimistic edit that's still saving.
    if (qc.isMutating({ mutationKey }) > 1) return
    invalidatePlanViews(qc, ym)
  }
}

function useInvalidateMonth(ym: YearMonth) {
  const qc = useQueryClient()
  return () => invalidatePlanViews(qc, ym)
}

export function useCreateMonth(ym: YearMonth) {
  const invalidate = useInvalidateMonth(ym)
  return useMutation({
    mutationFn: (input: MonthCreate) => api.post<MonthPlan>(`/months/${ym}`, input),
    onSuccess: invalidate,
  })
}

export function useDeleteMonth(ym: YearMonth) {
  const invalidate = useInvalidateMonth(ym)
  return useMutation({ mutationFn: () => api.delete(`/months/${ym}`), onSuccess: invalidate })
}

/** Month-level actions that rewrite the plan on the server. */
export function useMonthAction(ym: YearMonth) {
  const invalidate = useInvalidateMonth(ym)
  return useMutation({
    mutationFn: (action: 'fill-defaults' | 'copy-previous' | 'sync-income') =>
      api.post<{ changed: number; from?: string }>(`/months/${ym}/${action}`),
    onSuccess: invalidate,
  })
}

export function useAddPayday(ym: YearMonth) {
  const invalidate = useInvalidateMonth(ym)
  return useMutation({
    mutationFn: (date: string) => api.post(`/months/${ym}/paydays`, { date }),
    onSuccess: invalidate,
  })
}

export function useDeletePayday(ym: YearMonth) {
  const invalidate = useInvalidateMonth(ym)
  return useMutation({ mutationFn: (id: number) => api.delete(`/paydays/${id}`), onSuccess: invalidate })
}

/** Change a payday's notes or date (holiday pay). */
export function useUpdatePayday(ym: YearMonth) {
  const invalidate = useInvalidateMonth(ym)
  return useMutation({
    mutationFn: ({ id, ...input }: PaydayUpdate & { id: number }) => api.patch(`/paydays/${id}`, input),
    onSuccess: invalidate,
  })
}

const allocationKey = ['upsert-allocation'] as const

/** Edit one grid cell, updating the cached plan immediately. */
export function useUpsertAllocation(ym: YearMonth) {
  const qc = useQueryClient()
  const settle = useSettle(ym, allocationKey)
  return useMutation({
    mutationKey: allocationKey,
    mutationFn: ({ paydayId, payeeId, ...input }: AllocationUpsert & { paydayId: number; payeeId: number }) =>
      api.put(`/paydays/${paydayId}/allocations/${payeeId}`, input),
    onMutate: async ({ paydayId, payeeId, ...input }) => {
      await qc.cancelQueries({ queryKey: qk.plan(ym) })
      const prev = qc.getQueryData<MonthPlan | null>(qk.plan(ym))
      if (prev) {
        const exists = prev.allocations.some((a) => a.paydayId === paydayId && a.payeeId === payeeId)
        const blank: PlanAllocation = {
          paydayId,
          payeeId,
          plannedCents: 0,
          actualCents: null,
          accountId: null,
          note: null,
          txnCents: 0,
          txnCount: 0,
        }
        const allocations = exists
          ? prev.allocations.map((a) =>
              a.paydayId === paydayId && a.payeeId === payeeId ? ({ ...a, ...input } as PlanAllocation) : a,
            )
          : [...prev.allocations, { ...blank, ...input } as PlanAllocation]
        qc.setQueryData(qk.plan(ym), { ...prev, allocations })
      }
      return { prev }
    },
    onError: (_e, _v, ctx) => ctx?.prev !== undefined && qc.setQueryData(qk.plan(ym), ctx.prev),
    onSettled: settle,
  })
}

/** Replace planned amounts for several cells at once (split a bill). */
export function useBatchAllocations(ym: YearMonth) {
  const invalidate = useInvalidateMonth(ym)
  return useMutation({
    mutationFn: (writes: AllocationBatch['writes']) => api.put('/paydays/allocations', { writes }),
    onSuccess: invalidate,
  })
}

const incomeKey = ['upsert-income'] as const

/** Edit expected/actual income for one source on one payday. */
export function useUpsertIncome(ym: YearMonth) {
  const qc = useQueryClient()
  const settle = useSettle(ym, incomeKey)
  return useMutation({
    mutationKey: incomeKey,
    mutationFn: ({ paydayId, incomeSourceId, ...input }: IncomeUpsert & { paydayId: number; incomeSourceId: number }) =>
      api.put(`/paydays/${paydayId}/income/${incomeSourceId}`, input),
    onMutate: async ({ paydayId, incomeSourceId, ...input }) => {
      await qc.cancelQueries({ queryKey: qk.plan(ym) })
      const prev = qc.getQueryData<MonthPlan | null>(qk.plan(ym))
      if (prev) {
        const paydays = prev.paydays.map((p) => {
          if (p.id !== paydayId) return p
          const has = p.income.some((i) => i.incomeSourceId === incomeSourceId)
          const income = has
            ? p.income.map((i) => (i.incomeSourceId === incomeSourceId ? { ...i, ...input } : i))
            : [...p.income, { incomeSourceId, expectedCents: 0, actualCents: null, ...input }]
          return { ...p, income }
        })
        qc.setQueryData(qk.plan(ym), { ...prev, paydays })
      }
      return { prev }
    },
    onError: (_e, _v, ctx) => ctx?.prev !== undefined && qc.setQueryData(qk.plan(ym), ctx.prev),
    onSettled: settle,
  })
}
