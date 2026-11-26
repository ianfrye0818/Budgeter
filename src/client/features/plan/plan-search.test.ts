import { describe, expect, it } from 'vitest'

import { amountMatches, parsePlanSearch, textMatches } from './plan-search'

describe('plan search', () => {
  it('ignores an empty query', () => {
    expect(parsePlanSearch('   ')).toBeNull()
  })

  it('matches names case-insensitively', () => {
    const s = parsePlanSearch('City')!
    expect(s.cents).toBeNull()
    expect(textMatches(s, 'City Power')).toBe(true)
    expect(textMatches(s, 'Rent', 'Utilities')).toBe(false)
    expect(textMatches(parsePlanSearch('util')!, 'City Power', 'Utilities')).toBe(true)
  })

  it('matches whole-dollar amounts across any cents', () => {
    const s = parsePlanSearch('$1,120')!
    expect(s).toMatchObject({ cents: 112000, exact: false })
    expect(amountMatches(s, 112000)).toBe(true)
    expect(amountMatches(s, 112099)).toBe(true)
    expect(amountMatches(s, 112100)).toBe(false)
    expect(amountMatches(s, 11200)).toBe(false)
  })

  it('matches exactly when cents are given', () => {
    const s = parsePlanSearch('700.50')!
    expect(amountMatches(s, 70050)).toBe(true)
    expect(amountMatches(s, 70000)).toBe(false)
  })

  it('never matches empty cells, and text queries never match amounts', () => {
    expect(amountMatches(parsePlanSearch('0')!, 0)).toBe(false)
    expect(amountMatches(parsePlanSearch('700')!, null)).toBe(false)
    expect(amountMatches(parsePlanSearch('rent')!, 70000)).toBe(false)
  })
})
