/**
 * Request body validation, shared by the API (to validate) and the client
 * (for types). Money fields are integer cents.
 */
import { z } from 'zod'

import { isValidISODate } from './dates'
import { ACCOUNT_TYPES, FREQUENCIES } from './types'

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
  dueDay: z.number().int().min(1).max(31).nullable().optional(),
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
