import { useQuery } from '@tanstack/react-query'

import { api } from '@/lib/api'
import { qk } from '@/lib/query-keys'
import type { Fund } from '@shared/types'

/** Every sinking fund with its balance as of today. */
export function useFunds() {
  return useQuery({ queryKey: qk.funds, queryFn: () => api.get<Fund[]>('/funds') })
}
