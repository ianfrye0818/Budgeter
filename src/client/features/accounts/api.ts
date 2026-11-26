import { createCrudHooks } from '@/lib/crud'
import { qk } from '@/lib/query-keys'
import type { AccountCreate, AccountUpdate } from '@shared/schemas'
import type { Account, AccountType } from '@shared/types'

export const accountHooks = createCrudHooks<Account, AccountCreate, AccountUpdate>(qk.accounts, '/accounts')

export const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  checking: 'Checking',
  savings: 'Savings',
  credit: 'Credit card',
  loan: 'Loan',
  cash: 'Cash',
}
