import { MutationCache, QueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Single local user: data only changes when we change it.
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
  mutationCache: new MutationCache({
    // Surface any failed save as a toast so nothing fails silently.
    onError: (error) => toast.error(error.message || 'Could not save'),
  }),
})
