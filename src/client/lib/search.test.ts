import { describe, expect, it } from 'vitest'

import { amountMatches, matchesSearch, parseSearch, textMatches } from './search'

describe('search', () => {
  it('ignores an empty query', () => {
    expect(parseSearch('   ')).toBeNull()
  })

  it('matches names case-insensitively', () => {
    const s = parseSearch('City')!
    expect(s.cents).toBeNull()
    expect(textMatches(s, 'City Power')).toBe(true)
    expect(textMatches(s, 'Rent', 'Utilities')).toBe(false)
    expect(textMatches(parseSearch('util')!, 'City Power', 'Utilities')).toBe(true)
  })

  it('matches whole-dollar amounts across any cents', () => {
    const s = parseSearch('$1,120')!
    expect(s).toMatchObject({ cents: 112000, exact: false })
    expect(amountMatches(s, 112000)).toBe(true)
    expect(amountMatches(s, 112099)).toBe(true)
    expect(amountMatches(s, 112100)).toBe(false)
    expect(amountMatches(s, 11200)).toBe(false)
  })

  it('matches exactly when cents are given', () => {
    const s = parseSearch('700.50')!
    expect(amountMatches(s, 70050)).toBe(true)
    expect(amountMatches(s, 70000)).toBe(false)
  })

  it('never matches empty cells, and text queries never match amounts', () => {
    expect(amountMatches(parseSearch('0')!, 0)).toBe(false)
    expect(amountMatches(parseSearch('700')!, null)).toBe(false)
    expect(amountMatches(parseSearch('rent')!, 70000)).toBe(false)
  })

  it('matchesSearch checks names and amounts, skipping blanks', () => {
    expect(matchesSearch(parseSearch('chase')!, [null, 'Chase Visa', undefined])).toBe(true)
    expect(matchesSearch(parseSearch('45')!, ['Groceries'], [4599])).toBe(true)
    expect(matchesSearch(parseSearch('45')!, ['Groceries'], [null, 4600])).toBe(false)
    expect(matchesSearch(parseSearch('gas')!, [null])).toBe(false)
  })
})
