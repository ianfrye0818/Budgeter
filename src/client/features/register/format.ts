import { formatDate } from '@shared/dates'
import type { AccountType } from '@shared/types'

/** "12/5/26", like Quicken's register. */
export const shortDate = (iso: string) => formatDate(iso, { month: 'numeric', day: 'numeric', year: '2-digit' })

/** Words for money out / in: cards have charges and payments, bank accounts payments and deposits. */
export function directionLabels(type: AccountType) {
  return type === 'credit' || type === 'loan' ? { out: 'Charge', in: 'Payment' } : { out: 'Payment', in: 'Deposit' }
}

/** Cards and loans: balances are shown as the positive amount owed. */
export const isOwed = (type: AccountType) => type === 'credit' || type === 'loan'

export const STATUS_TEXT = {
  manual: 'Entered by hand, not downloaded yet',
  matched: 'Matched to a download, not reviewed',
  new: 'New download, not reviewed',
  reviewed: 'Reviewed',
} as const
