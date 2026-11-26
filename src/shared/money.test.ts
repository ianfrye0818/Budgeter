import { describe, expect, it } from 'vitest'

import { centsToInput, formatCents, parseMoney, splitEvenly, sumCents } from './money'

describe('parseMoney', () => {
  it.each([
    ['700', 70000],
    ['$1,234.56', 123456],
    ['12.5', 1250],
    ['.99', 99],
    ['5.', 500],
    ['-12', -1200],
    ['(12.00)', -1200],
    ['700+420', 112000],
    ['1200/2', 60000],
    ['45*4', 18000],
    ['100 - 20.5', 7950],
    ['(100+50)/3', 5000],
    ['10/3', 333],
    ['0.005', 1], // rounds half away from zero
    ['1.005', 101], // no float drift
  ])('%s -> %i cents', (input, cents) => {
    expect(parseMoney(input)).toBe(cents)
  })

  it.each(['', '   ', 'abc', '1+', '5/0', '1..2', '$'])('rejects %j', (input) => {
    expect(parseMoney(input)).toBeNull()
  })
})

describe('formatCents', () => {
  it('formats dollars and cents', () => {
    expect(formatCents(123456)).toBe('$1,234.56')
    expect(formatCents(-500)).toBe('-$5.00')
    expect(formatCents(0)).toBe('$0.00')
  })
  it('supports whole dollars and explicit plus sign', () => {
    expect(formatCents(123456, { whole: true })).toBe('$1,235')
    expect(formatCents(500, { signed: true })).toBe('+$5.00')
  })
})

describe('centsToInput', () => {
  it('drops trailing .00 and empties zero', () => {
    expect(centsToInput(70000)).toBe('700')
    expect(centsToInput(1069)).toBe('10.69')
    expect(centsToInput(1005)).toBe('10.05')
    expect(centsToInput(-1250)).toBe('-12.50')
    expect(centsToInput(0)).toBe('')
    expect(centsToInput(null)).toBe('')
  })
})

describe('splitEvenly', () => {
  it('splits exactly, remainder to the first parts', () => {
    expect(splitEvenly(112000, 2)).toEqual([56000, 56000])
    expect(splitEvenly(1001, 2)).toEqual([501, 500])
    expect(splitEvenly(100, 3)).toEqual([34, 33, 33])
    expect(splitEvenly(-100, 3)).toEqual([-34, -33, -33])
    expect(splitEvenly(100, 0)).toEqual([])
  })
  it('always sums back to the total', () => {
    for (const total of [1, 99, 12345, 65432]) {
      for (const parts of [1, 2, 3, 4, 5]) {
        expect(sumCents(splitEvenly(total, parts))).toBe(total)
      }
    }
  })
})
