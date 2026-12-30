import { MutationCache, QueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import { ApiError, setUnauthorizedHandler } from './api'
import { qk } from './query-keys'

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Someone else in the household may be editing the same budget, so
      // coming back to the tab picks up their changes.
      staleTime: 30_000,
      refetchOnWindowFocus: true,
      retry: (count, error) => !(error instanceof ApiError && error.status === 401) && count < 1,
    },
  },
  mutationCache: new MutationCache({
    // Surface any failed save as a toast so nothing fails silently.
    onError: (error, _variables, _context, mutation) => {
      if (mutation.meta?.silentError) return
      if (error instanceof ApiError && error.status === 401) return
      toast.error(error.message || 'Could not save')
    },
  }),
})

setUnauthorizedHandler(() => {
  queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== qk.auth[0] })
  void queryClient.invalidateQueries({ queryKey: qk.auth })
})
