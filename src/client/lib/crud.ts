import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query'

import { api } from '@/lib/api'

/**
 * Standard list/create/update/delete/reorder hooks for a REST resource.
 * `alsoInvalidate` lists other queries that show this data (e.g. the plan).
 */
export function createCrudHooks<T extends { id: number }, Create, Update>(
  key: QueryKey,
  path: string,
  alsoInvalidate: QueryKey[] = [['plan'], ['results'], ['funds'], ['debts']],
) {
  function useInvalidate() {
    const qc = useQueryClient()
    return () => {
      qc.invalidateQueries({ queryKey: key })
      for (const k of alsoInvalidate) qc.invalidateQueries({ queryKey: k })
    }
  }

  return {
    useList: () => useQuery({ queryKey: key, queryFn: () => api.get<T[]>(path) }),

    useCreate: () => {
      const invalidate = useInvalidate()
      return useMutation({ mutationFn: (input: Create) => api.post<T>(path, input), onSuccess: invalidate })
    },

    useUpdate: () => {
      const invalidate = useInvalidate()
      return useMutation({
        mutationFn: ({ id, ...input }: Update & { id: number }) => api.patch<T>(`${path}/${id}`, input),
        onSuccess: invalidate,
      })
    },

    useRemove: () => {
      const invalidate = useInvalidate()
      return useMutation({ mutationFn: (id: number) => api.delete(`${path}/${id}`), onSuccess: invalidate })
    },

    /** Optimistically reorders the cached list, then saves. */
    useReorder: () => {
      const qc = useQueryClient()
      const invalidate = useInvalidate()
      return useMutation({
        mutationFn: (ids: number[]) => api.post(`${path}/reorder`, { ids }),
        onMutate: (ids) => {
          const prev = qc.getQueryData<T[]>(key)
          if (prev) {
            const rank = new Map(ids.map((id, i) => [id, i]))
            qc.setQueryData<T[]>(key, [...prev].sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0)))
          }
          return { prev }
        },
        onError: (_e, _ids, ctx) => ctx?.prev && qc.setQueryData(key, ctx.prev),
        onSettled: invalidate,
      })
    },
  }
}

/** Move the item at `index` up (-1) or down (+1) and return the new id order. */
export function moveId<T extends { id: number }>(items: T[], index: number, delta: -1 | 1) {
  const ids = items.map((i) => i.id)
  const target = index + delta
  if (target < 0 || target >= ids.length) return null
  ;[ids[index], ids[target]] = [ids[target], ids[index]]
  return ids
}
