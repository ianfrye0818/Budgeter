import { describe, expect, it } from 'vitest'

import { findMatch, isCandidate, type MatchCandidate } from './matching'

const entry = (over: Partial<MatchCandidate> & { id: number }): MatchCandidate => ({
  date: '2026-12-10',
  amountCents: -4250,
  checkNumber: null,
  cleared: 'uncleared',
  hasDownload: false,
  ...over,
})
const download = { date: '2026-12-10', amountCents: -4250 }

describe('isCandidate', () => {
  it('needs the exact amount, an uncleared entry and no download already', () => {
    expect(isCandidate(download, entry({ id: 1 }))).toBe(true)
    expect(isCandidate(download, entry({ id: 1, amountCents: -4251 }))).toBe(false)
    expect(isCandidate(download, entry({ id: 1, cleared: 'cleared' }))).toBe(false)
    expect(isCandidate(download, entry({ id: 1, hasDownload: true }))).toBe(false)
  })

  it('allows the entry 7 days before to 14 days after the bank date', () => {
    expect(isCandidate(download, entry({ id: 1, date: '2026-12-03' }))).toBe(true)
    expect(isCandidate(download, entry({ id: 1, date: '2026-12-02' }))).toBe(false)
    expect(isCandidate(download, entry({ id: 1, date: '2026-12-24' }))).toBe(true)
    expect(isCandidate(download, entry({ id: 1, date: '2026-12-25' }))).toBe(false)
  })

  it('refuses two different check numbers', () => {
    expect(isCandidate({ ...download, checkNumber: '1001' }, entry({ id: 1, checkNumber: '1002' }))).toBe(false)
    expect(isCandidate({ ...download, checkNumber: '001001' }, entry({ id: 1, checkNumber: '1001' }))).toBe(true)
    expect(isCandidate({ ...download, checkNumber: '1001' }, entry({ id: 1 }))).toBe(true)
  })
})

describe('findMatch', () => {
  it('prefers the check number, then the closest date, then the oldest entry', () => {
    const entries = [
      entry({ id: 1, date: '2026-12-08' }),
      entry({ id: 2, date: '2026-12-11' }),
      entry({ id: 3, date: '2026-12-11' }),
      entry({ id: 4, date: '2026-12-20', checkNumber: '1001' }),
    ]
    expect(findMatch(download, entries)?.id).toBe(2)
    expect(findMatch({ ...download, checkNumber: '1001' }, entries)?.id).toBe(4)
  })

  it('gives two identical downloads two different entries', () => {
    const entries = [entry({ id: 1 }), entry({ id: 2 })]
    const taken = new Set<number>()
    const a = findMatch(download, entries, taken)!
    taken.add(a.id)
    const b = findMatch(download, entries, taken)!
    taken.add(b.id)
    expect([a.id, b.id]).toEqual([1, 2])
    expect(findMatch(download, entries, taken)).toBeNull()
  })
})
