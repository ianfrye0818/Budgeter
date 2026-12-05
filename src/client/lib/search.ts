/**
 * Search by name or by amount, shared by the Weekly Plan and the list pages.
 *
 * "700" matches any amount from 700.00 to 700.99; "700.50" (with cents)
 * matches exactly. "$1,120" and "1120" are the same search.
 */
import { parseMoney } from '@shared/money'

export type SearchQuery = {
  /** Lowercased text to find in payee or category names. */
  text: string
  /** The amount searched for, if the query looks like one. */
  cents: number | null
  /** True when the query had cents, so only an exact match counts. */
  exact: boolean
}

export function parseSearch(query: string): SearchQuery | null {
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

export function amountMatches(search: SearchQuery, cents: number | null | undefined) {
  if (search.cents === null || cents === null || cents === undefined || cents === 0) return false
  return search.exact ? cents === search.cents : Math.trunc(cents / 100) === Math.trunc(search.cents / 100)
}

export function textMatches(search: SearchQuery, ...names: string[]) {
  return names.some((n) => n.toLowerCase().includes(search.text))
}

/** True when any of the names contains the text, or any amount matches. */
export function matchesSearch(search: SearchQuery, names: (string | null | undefined)[], amounts: (number | null | undefined)[] = []) {
  return textMatches(search, ...names.filter((n): n is string => !!n)) || amounts.some((c) => amountMatches(search, c))
}
