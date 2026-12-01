import { describe, expect, it } from 'vitest'

import {
  addDays,
  addMonths,
  dayOfWeek,
  daysBetween,
  daysInMonth,
  formatDate,
  formatMonth,
  isValidISODate,
  monthEnd,
} from './dates'

describe('dates', () => {
  it('adds days across month and year boundaries', () => {
    expect(addDays('2026-11-27', 7)).toBe('2026-12-04')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
    // DST change in the US (Nov 1 2026) must not shift dates
    expect(addDays('2026-10-30', 7)).toBe('2026-11-06')
  })

  it('counts days between dates', () => {
    expect(daysBetween('2026-11-06', '2026-11-20')).toBe(14)
    expect(daysBetween('2026-11-20', '2026-11-06')).toBe(-14)
  })

  it('knows weekdays and month lengths', () => {
    expect(dayOfWeek('2026-11-06')).toBe(5) // Friday
    expect(daysInMonth('2028-02')).toBe(29)
    expect(monthEnd('2026-11')).toBe('2026-11-30')
  })

  it('adds months', () => {
    expect(addMonths('2026-11', 1)).toBe('2026-12')
    expect(addMonths('2026-12', 1)).toBe('2027-01')
    expect(addMonths('2026-01', -1)).toBe('2025-12')
    expect(addMonths('2026-06', 14)).toBe('2027-08')
  })

  it('validates dates', () => {
    expect(isValidISODate('2026-02-28')).toBe(true)
    expect(isValidISODate('2026-02-30')).toBe(false)
    expect(isValidISODate('2026-2-3')).toBe(false)
  })

  it('formats for display', () => {
    expect(formatDate('2026-11-06')).toBe('Fri, Nov 6')
    expect(formatMonth('2026-11')).toBe('November 2026')
    expect(formatMonth('2026-11', true)).toBe('Nov 2026')
  })
})
