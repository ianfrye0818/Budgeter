import { createCrudHooks } from '@/lib/crud'
import { qk } from '@/lib/query-keys'
import type { AccountCreate, AccountUpdate } from '@shared/schemas'
import { ACCOUNT_TYPES, type Account, type AccountType } from '@shared/types'

export const accountHooks = createCrudHooks<Account, AccountCreate, AccountUpdate>(qk.accounts, '/accounts')

export const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  checking: 'Checking',
  savings: 'Savings',
  credit: 'Credit card',
  loan: 'Loan',
  cash: 'Cash',
}

const ACCOUNT_GROUP_LABELS: Record<AccountType, string> = {
  checking: 'Checking',
  savings: 'Savings',
  credit: 'Credit cards',
  loan: 'Loans',
  cash: 'Cash',
}

/** Accounts grouped by type (checking, savings, credit…), alphabetical within each group. */
export function groupAccountsByType(accounts: Account[]) {
  return ACCOUNT_TYPES.map((type) => ({
    type,
    label: ACCOUNT_GROUP_LABELS[type],
    accounts: accounts.filter((a) => a.type === type).sort((a, b) => a.name.localeCompare(b.name)),
  })).filter((g) => g.accounts.length > 0)
}
