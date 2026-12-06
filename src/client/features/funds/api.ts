import { useQuery } from '@tanstack/react-query'

import { api } from '@/lib/api'
import { qk } from '@/lib/query-keys'
import type { YearMonth } from '@shared/dates'
import type { Fund, FundCarried } from '@shared/types'

/** Every sinking fund with its balance as of today. */
export function useFunds() {
  return useQuery({ queryKey: qk.funds, queryFn: () => api.get<Fund[]>('/funds') })
}

/** What each sinking fund carries into a month (projected for months still ahead). */
export function useFundsCarried(month: YearMonth) {
  return useQuery({
    queryKey: [...qk.funds, 'carried', month],
    queryFn: () => api.get<FundCarried[]>(`/funds/carried?month=${month}`),
  })
}
