import { useMutation, useQuery } from '@tanstack/react-query'

import { api } from '@/lib/api'
import type { ImportFile, ImportTarget } from '@shared/types'

export type RememberRule = ImportTarget & { kind: 'category' | 'payee'; label: string }

/** Remember one Quicken mapping for the next import (no import needed). */
export function useRememberRule() {
  return useMutation({ mutationFn: (input: RememberRule) => api.post('/actuals-import/rules', input) })
}

/** Files imported before, newest first. */
export function useImportFiles() {
  return useQuery({ queryKey: ['import-files'], queryFn: () => api.get<ImportFile[]>('/actuals-import/files') })
}

/** One earlier file's contents, to re-open it. */
export const fetchImportFile = (id: number) => api.get<ImportFile & { csv: string }>(`/actuals-import/files/${id}`)
