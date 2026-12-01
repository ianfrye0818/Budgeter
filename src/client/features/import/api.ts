import { useMutation } from '@tanstack/react-query'

import { api } from '@/lib/api'
import type { ImportTarget } from '@shared/types'

export type RememberRule = ImportTarget & { kind: 'category' | 'payee'; label: string }

/** Remember one Quicken mapping for the next import (no import needed). */
export function useRememberRule() {
  return useMutation({ mutationFn: (input: RememberRule) => api.post('/actuals-import/rules', input) })
}
