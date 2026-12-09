/**
 * Request body validation, shared by the API (to validate) and the client
 * (for types). Money fields are integer cents.
 */
import { z } from 'zod'

import { isValidISODate } from './dates'
import {
  ACCOUNT_TYPES,
  BILL_INTERVALS,
  BILL_PLANS,
  CLEARED_STATES,
  DEFAULT_MODES,
  FREQUENCIES,
  SPLIT_KINDS,
} from './types'

const name = z.string().trim().min(1, 'Name is required').max(80)
const cents = z.number().int()
export const isoDate = z.string().refine(isValidISODate, 'Expected a YYYY-MM-DD date')
const optionalText = z
  .string()
  .trim()
  .max(1000)
  .nullable()
  .transform((s) => (s ? s : null))

// Accounts
export const accountCreate = z.object({
  name,
  type: z.enum(ACCOUNT_TYPES).default('checking'),
  sortOrder: z.number().int().optional(),
  archived: z.boolean().optional(),
  institution: optionalText.optional(),
  mask: z.string().trim().max(8).nullable().optional(),
  /** The register starts here; earlier downloads are ignored. */
  registerStartDate: isoDate.nullable().optional(),
  /** Balance on the start date (account sign: card debt is negative). */
  openingBalanceCents: cents.optional(),
})
export const accountUpdate = accountCreate.partial()
export type AccountCreate = z.input<typeof accountCreate>
export type AccountUpdate = z.input<typeof accountUpdate>

// Categories
export const categoryCreate = z.object({
  name,
  sortOrder: z.number().int().optional(),
  archived: z.boolean().optional(),
})
export const categoryUpdate = categoryCreate.partial()
export type CategoryCreate = z.input<typeof categoryCreate>
export type CategoryUpdate = z.input<typeof categoryUpdate>

// Payees
export const payeeCreate = z.object({
  categoryId: z.number().int().positive(),
  name,
  defaultAccountId: z.number().int().positive().nullable().optional(),
  defaultAmountCents: cents.min(0).optional(),
  defaultMode: z.enum(DEFAULT_MODES).optional(),
  dueDay: z.number().int().min(1).max(31).nullable().optional(),
  dueMonth: z.number().int().min(1).max(12).nullable().optional(),
  intervalMonths: z
    .number()
    .int()
    .refine((n) => (BILL_INTERVALS as readonly number[]).includes(n), 'Interval must be 3, 4, 6 or 12 months')
    .optional(),
  billPlan: z.enum(BILL_PLANS).optional(),
  goalDate: isoDate.nullable().optional(),
  isFund: z.boolean().optional(),
  fundOpeningCents: cents.optional(),
  fundOpeningDate: isoDate.nullable().optional(),
  notes: optionalText.optional(),
  sortOrder: z.number().int().optional(),
  archived: z.boolean().optional(),
})
export const payeeUpdate = payeeCreate.partial()
export type PayeeCreate = z.input<typeof payeeCreate>
export type PayeeUpdate = z.input<typeof payeeUpdate>

// Income sources
export const incomeSourceCreate = z
  .object({
    name,
    amountCents: cents.min(0),
    frequency: z.enum(FREQUENCIES).default('weekly'),
    anchorDate: isoDate.nullable().optional(),
    active: z.boolean().optional(),
    sortOrder: z.number().int().optional(),
  })
export const incomeSourceUpdate = incomeSourceCreate.partial()
export type IncomeSourceCreate = z.input<typeof incomeSourceCreate>
export type IncomeSourceUpdate = z.input<typeof incomeSourceUpdate>

// Reordering any list: ids in their new order.
export const reorder = z.object({ ids: z.array(z.number().int().positive()).min(1) })
export type Reorder = z.input<typeof reorder>

// Months & plan
export const monthCreate = z.object({
  /** How to fill the new month's plan. */
  fill: z.enum(['empty', 'defaults', 'copy']).default('empty'),
})
export type MonthCreate = z.input<typeof monthCreate>

export const monthUpdate = z.object({ notes: optionalText })
export type MonthUpdate = z.input<typeof monthUpdate>

export const paydayCreate = z.object({ date: isoDate })
export type PaydayCreate = z.input<typeof paydayCreate>

/** How far a payday can be moved from its scheduled date (holiday pay). */
export const MAX_PAYDAY_MOVE_DAYS = 7

export const paydayUpdate = z.object({
  notes: optionalText.optional(),
  /** Carried over from earlier paychecks. May be negative. */
  rolloverCents: cents.optional(),
  /** Move the payday (paid early/late for a holiday). Up to 7 days from its scheduled date. */
  date: isoDate.optional(),
})
export type PaydayUpdate = z.input<typeof paydayUpdate>

export const incomeUpsert = z.object({
  expectedCents: cents.optional(),
  actualCents: cents.nullable().optional(),
})
export type IncomeUpsert = z.input<typeof incomeUpsert>

export const allocationUpsert = z.object({
  plannedCents: cents.optional(),
  actualCents: cents.nullable().optional(),
  accountId: z.number().int().positive().nullable().optional(),
  note: optionalText.optional(),
})
export type AllocationUpsert = z.input<typeof allocationUpsert>

export const allocationBatch = z.object({
  writes: z
    .array(
      z.object({
        paydayId: z.number().int().positive(),
        payeeId: z.number().int().positive(),
        plannedCents: cents,
      }),
    )
    .max(2000),
})
export type AllocationBatch = z.input<typeof allocationBatch>

// Transactions
export const transactionCreate = z.object({
  date: isoDate,
  payeeId: z.number().int().positive(),
  /** Positive = spent, negative = refund. */
  amountCents: cents.refine((v) => v !== 0, 'Amount can’t be zero'),
  /** Omit to use the payee's default account; null for none. */
  accountId: z.number().int().positive().nullable().optional(),
  memo: optionalText.optional(),
  /** Omit to use the latest payday on or before the date. */
  paydayId: z.number().int().positive().optional(),
})
export const transactionUpdate = transactionCreate.partial()
export type TransactionCreate = z.input<typeof transactionCreate>
export type TransactionUpdate = z.input<typeof transactionUpdate>

// Debts
export const debtCreate = z.object({
  name,
  minPaymentCents: cents.min(0).optional(),
  /** Interest rate in basis points: 24.99% = 2499. */
  aprBps: z.number().int().min(0).max(10000).nullable().optional(),
  /** Payments to this payee count against the debt. */
  payeeId: z.number().int().positive().nullable().optional(),
  paidOffDate: isoDate.nullable().optional(),
  archived: z.boolean().optional(),
  sortOrder: z.number().int().optional(),
  /** Convenience on create: records the first balance snapshot. */
  balanceCents: cents.min(0).optional(),
  balanceDate: isoDate.optional(),
})
export const debtUpdate = debtCreate.omit({ balanceCents: true, balanceDate: true }).partial()
export type DebtCreate = z.input<typeof debtCreate>
export type DebtUpdate = z.input<typeof debtUpdate>

export const snapshotCreate = z.object({ date: isoDate, balanceCents: cents.min(0) })
export type SnapshotCreate = z.input<typeof snapshotCreate>

export const settingValue = z.object({ value: z.string().max(10000) })

// Quicken actuals import
export const importTarget = z.object({
  target: z.enum(['payee', 'income', 'ignore']),
  targetId: z.number().int().positive().nullable(),
})
/** Remember one mapping outside an import (e.g. "always send Quicken Pets:Vet here"). */
export const rememberRule = importTarget.extend({
  kind: z.enum(['category', 'payee']),
  /** The Quicken category or payee as it appears; the key is derived from it. */
  label: z.string().max(500),
})
export const actualsPreviewRequest = z.object({ csv: z.string().min(1).max(10_000_000) })
export const actualsApplyRequest = z.object({
  csv: z.string().min(1).max(10_000_000),
  rules: z
    .array(
      importTarget.extend({
        /** 'clear' forgets a remembered rule (e.g. a payee goes back to using its category). */
        target: z.enum(['payee', 'income', 'ignore', 'clear']),
        kind: z.enum(['category', 'payee']),
        key: z.string().max(500),
        label: z.string().max(500),
      }),
    )
    .max(5000),
  /** Catch-all payee for unmapped spending; null turns it off, omitted leaves it as is. */
  fallbackPayeeId: z.number().int().positive().nullable().optional(),
  /** Shown in the list of previous imports. */
  fileName: z.string().max(300).optional(),
})
export type ActualsApplyRequest = z.input<typeof actualsApplyRequest>

// Auth
const username = z
  .string()
  .trim()
  .min(1, 'Username is required')
  .max(50, 'Username must be 50 characters or fewer')
const password = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password must be 128 characters or fewer')

export const authSetup = z.object({ username, password })
export const authLogin = z.object({
  username: z.string().trim().min(1, 'Username is required').max(50),
  password: z.string().min(1, 'Password is required').max(128),
})
export const authPasswordChange = z.object({
  currentPassword: z.string().min(1, 'Current password is required').max(128),
  newPassword: password,
})
export type AuthSetup = z.input<typeof authSetup>
export type AuthLogin = z.input<typeof authLogin>
export type AuthPasswordChange = z.input<typeof authPasswordChange>

// Database reset
export const databaseReset = z.object({
  keepAccounts: z.boolean().default(false),
  keepPayees: z.boolean().default(false),
  keepIncome: z.boolean().default(false),
  keepImportRules: z.boolean().default(false),
})
export type DatabaseReset = z.input<typeof databaseReset>

// Account registers
const id = z.number().int().positive()

export const splitInput = z.object({
  /** Account sign, like the entry. */
  amountCents: cents,
  kind: z.enum(SPLIT_KINDS),
  payeeId: id.nullable().optional(),
  incomeSourceId: id.nullable().optional(),
  transferAccountId: id.nullable().optional(),
  memo: optionalText.optional(),
})
export type SplitInput = z.input<typeof splitInput>

export const entryCreate = z.object({
  date: isoDate,
  payeeName: z.string().trim().max(120).default(''),
  /** Account sign: negative = money out / card charge. */
  amountCents: cents,
  checkNumber: z.string().trim().max(20).nullable().optional(),
  memo: optionalText.optional(),
  cleared: z.enum(CLEARED_STATES).optional(),
  /** Omit for one uncategorized split for the whole amount. */
  splits: z.array(splitInput).min(1).max(50).optional(),
})
export const entryUpdate = entryCreate.partial()
export type EntryCreate = z.input<typeof entryCreate>
export type EntryUpdate = z.input<typeof entryUpdate>

export const entryIds = z.object({ ids: z.array(id).min(1).max(5000) })
export const matchRequest = z.object({ targetEntryId: id })

export const reconcileRequest = z.object({
  statementDate: isoDate,
  /** Ending balance on the statement (account sign). */
  statementBalanceCents: cents,
  /** Entries checked off as on the statement; they become reconciled. */
  entryIds: z.array(id).max(10000),
})
export type ReconcileRequest = z.input<typeof reconcileRequest>

/** Remember how a bank payee name should be categorized from now on. */
export const bankRule = z.object({
  label: z.string().trim().min(1).max(200),
  target: z.enum(['payee', 'income', 'transfer']),
  targetId: id,
})
export type BankRule = z.input<typeof bankRule>

// QFX / OFX import
export const ofxPreviewRequest = z.object({ file: z.string().min(1).max(20_000_000) })
export const ofxApplyRequest = ofxPreviewRequest.extend({
  /** File account key -> Budgeter account id. Keys left out are skipped. */
  accountMap: z.record(z.string(), id),
})
export type OfxApplyRequest = z.input<typeof ofxApplyRequest>

// Plaid
export const plaidLinkTokenRequest = z.object({ itemId: id.optional() })
export const plaidExchangeRequest = z.object({
  publicToken: z.string().min(1).max(500),
  institutionId: z.string().max(100).nullable().optional(),
  institutionName: z.string().max(200).nullable().optional(),
})
export const plaidMapRequest = z.object({
  plaidAccountId: z.string().min(1).max(200),
  /** An existing account, 'new' to create one, or null to stop feeding any account. */
  accountId: z.union([id, z.literal('new'), z.null()]),
  /** For a new account. */
  name: z.string().trim().min(1).max(80).optional(),
  type: z.enum(ACCOUNT_TYPES).optional(),
  registerStartDate: isoDate.optional(),
  openingBalanceCents: cents.optional(),
})
export type PlaidMapRequest = z.input<typeof plaidMapRequest>
export const plaidSyncRequest = z.object({ itemId: id.optional() })
