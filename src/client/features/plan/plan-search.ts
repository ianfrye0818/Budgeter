/**
 * Search on the Weekly Plan: by payee/category name, or by amount.
 *
 * "700" matches any amount from 700.00 to 700.99; "700.50" (with cents)
 * matches exactly. "$1,120" and "1120" are the same search.
 */
import { parseMoney } from '@shared/money'

export type PlanSearch = {
  /** Lowercased text to find in payee or category names. */
  text: string
  /** The amount searched for, if the query looks like one. */
  cents: number | null
  /** True when the query had cents, so only an exact match counts. */
  exact: boolean
}

export function parsePlanSearch(query: string): PlanSearch | null {
  const q = query.trim()
  if (!q) return null
  const numeric = q.replace(/[$,\s]/g, '')
  const isAmount = /^-?\d+(\.\d{1,2})?$/.test(numeric)
  return {
    text: q.toLowerCase(),
    cents: isAmount ? parseMoney(numeric) : null,
    exact: isAmount && numeric.includes('.'),
  }
}

export function amountMatches(search: PlanSearch, cents: number | null | undefined) {
  if (search.cents === null || cents === null || cents === undefined || cents === 0) return false
  return search.exact ? cents === search.cents : Math.trunc(cents / 100) === Math.trunc(search.cents / 100)
}

export function textMatches(search: PlanSearch, ...names: string[]) {
  return names.some((n) => n.toLowerCase().includes(search.text))
}
