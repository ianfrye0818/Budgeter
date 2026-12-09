/**
 * Matching downloaded bank transactions to entries typed in by hand, the way
 * Quicken does: same account, exact amount, an uncleared entry with no
 * download of its own, dated a little before or after the bank's date.
 *
 * When several entries qualify: a matching check number wins, then the
 * closest date, then the entry typed in first.
 */
import { daysBetween, type ISODate } from './dates'

/** An entry may be dated up to this many days before the bank's date... */
export const MATCH_DAYS_BEFORE = 7
/** ...or this many days after it (you typed in a payment before it posted). */
export const MATCH_DAYS_AFTER = 14

export type MatchDownload = { date: ISODate; amountCents: number; checkNumber?: string | null }

export type MatchCandidate = {
  id: number
  date: ISODate
  amountCents: number
  checkNumber: string | null
  cleared: 'uncleared' | 'cleared' | 'reconciled'
  /** True when a download is already linked to this entry. */
  hasDownload: boolean
}

const cleanCheck = (s: string | null | undefined) => (s ?? '').replace(/^0+/, '').trim()

/** Can this entry be matched to this download at all? */
export function isCandidate(d: MatchDownload, e: MatchCandidate) {
  if (e.hasDownload || e.cleared !== 'uncleared' || e.amountCents !== d.amountCents) return false
  // Positive when the entry is dated after the bank's date.
  const offset = daysBetween(d.date, e.date)
  if (offset < -MATCH_DAYS_BEFORE || offset > MATCH_DAYS_AFTER) return false
  // Both have check numbers and they differ: two different checks for the same amount.
  const dc = cleanCheck(d.checkNumber)
  const ec = cleanCheck(e.checkNumber)
  return !(dc && ec && dc !== ec)
}

/** The best entry to match `d` to, or null. `taken` holds entries already claimed in this batch. */
export function findMatch<E extends MatchCandidate>(d: MatchDownload, entries: E[], taken: Set<number> = new Set()): E | null {
  const dc = cleanCheck(d.checkNumber)
  const ranked = entries
    .filter((e) => !taken.has(e.id) && isCandidate(d, e))
    .sort((a, b) => {
      const ac = dc && cleanCheck(a.checkNumber) === dc ? 0 : 1
      const bc = dc && cleanCheck(b.checkNumber) === dc ? 0 : 1
      if (ac !== bc) return ac - bc
      const ad = Math.abs(daysBetween(d.date, a.date))
      const bd = Math.abs(daysBetween(d.date, b.date))
      return ad - bd || a.id - b.id
    })
  return ranked[0] ?? null
}
