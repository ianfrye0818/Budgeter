import { createCrudHooks } from '@/lib/crud'
import { qk } from '@/lib/query-keys'
import type { IncomeSourceCreate, IncomeSourceUpdate } from '@shared/schemas'
import type { Frequency, IncomeSource } from '@shared/types'

export const incomeHooks = createCrudHooks<IncomeSource, IncomeSourceCreate, IncomeSourceUpdate>(
  qk.incomeSources,
  '/income-sources',
)

export const FREQUENCY_LABELS: Record<Frequency, string> = {
  weekly: 'Every week',
  biweekly: 'Every other week',
  none: 'Not recurring',
}
