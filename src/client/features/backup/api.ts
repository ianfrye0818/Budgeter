import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { ApiError, api, notifyUnauthorized } from '@/lib/api'
import { qk } from '@/lib/query-keys'
import type { DatabaseReset } from '@shared/schemas'
import type { DatabaseResetResult, DatabaseRestorePreview, DatabaseSummary } from '@shared/types'

export function useDatabaseSummary() {
  return useQuery({
    queryKey: qk.databaseSummary,
    queryFn: () => api.get<DatabaseSummary>('/database/summary'),
  })
}

async function uploadBackup<T>(path: string, file: File): Promise<T> {
  const res = await fetch(`/api/database${path}`, { method: 'POST', body: file })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    if (res.status === 401) notifyUnauthorized()
    throw new ApiError(res.status, data.error ?? res.statusText)
  }
  return data as T
}

/** Download a standalone .db backup of the SQLite database. */
export async function downloadDatabaseBackup(): Promise<string> {
  const res = await fetch('/api/database/export')
  if (!res.ok) {
    let message = res.statusText
    try {
      const data = await res.json()
      if (data?.error) message = data.error
    } catch {
      // non-JSON error body
    }
    if (res.status === 401) notifyUnauthorized()
    throw new ApiError(res.status, message)
  }

  const disposition = res.headers.get('content-disposition') ?? ''
  const match = /filename="([^"]+)"/.exec(disposition)
  const filename = match?.[1] ?? `budgeter-backup-${new Date().toISOString().slice(0, 10)}.db`

  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  try {
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    a.remove()
  } finally {
    // Give the browser a moment to start the download before revoking the blob URL.
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return filename
}

/** Validate and summarize a .db backup file without modifying the live database. */
export function previewDatabaseBackup(file: File) {
  return uploadBackup<DatabaseRestorePreview>('/restore/preview', file)
}

/** Replace all budget data with an uploaded .db backup. */
export function useRestoreDatabase() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (file: File) => uploadBackup<DatabaseResetResult>('/restore', file),
    onSuccess: async () => {
      await qc.invalidateQueries()
    },
  })
}

/** Reset budget data with selective keep options. */
export function useResetDatabase() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (options: DatabaseReset) => api.post<DatabaseResetResult>('/database/reset', options),
    onSuccess: async () => {
      await qc.invalidateQueries()
    },
  })
}
