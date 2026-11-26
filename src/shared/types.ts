/**
 * Shapes returned by the API. Kept by hand (not inferred from the DB schema)
 * so the client never depends on server code.
 */
import type { ISODate, YearMonth } from './dates'
import type { Frequency } from './paydays'

export const ACCOUNT_TYPES = ['checking', 'savings', 'credit', 'loan', 'cash'] as const
export type AccountType = (typeof ACCOUNT_TYPES)[number]

export type Account = {
  id: number
  name: string
  type: AccountType
  sortOrder: number
  archived: boolean
}

export type Category = {
  id: number
  name: string
  sortOrder: number
  archived: boolean
}

export type Payee = {
  id: number
  categoryId: number
  name: string
  defaultAccountId: number | null
  defaultAmountCents: number
  dueDay: number | null
  isFund: boolean
  fundOpeningCents: number
  fundOpeningDate: ISODate | null
  notes: string | null
  sortOrder: number
  archived: boolean
}

export const FREQUENCIES = ['weekly', 'biweekly', 'none'] as const satisfies readonly Frequency[]

export type IncomeSource = {
  id: number
  name: string
  amountCents: number
  frequency: Frequency
  anchorDate: ISODate | null
  active: boolean
  sortOrder: number
}

export type { Frequency, ISODate, YearMonth }
