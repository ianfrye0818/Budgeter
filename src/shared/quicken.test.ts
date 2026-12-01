import { describe, expect, it } from 'vitest'

import { parseCsv } from './csv'
import { fingerprints, isTransferCategory, parseQuicken, parseQuickenDate, STANDARD_EXAMPLE } from './quicken'

describe('parseCsv', () => {
  it('handles quotes, escaped quotes, commas and newlines in fields, CRLF and BOM', () => {
    const text = '﻿a,b,c\r\n"x, y","say ""hi""","multi\nline"\r\nlast,,'
    expect(parseCsv(text)).toEqual([
      ['a', 'b', 'c'],
      ['x, y', 'say "hi"', 'multi\nline'],
      ['last', '', ''],
    ])
  })
})

describe('parseQuickenDate', () => {
  it.each([
    ['11/06/2026', '2026-11-06'],
    ['11/6/26', '2026-11-06'],
    ['2026-11-06', '2026-11-06'],
    ['2/30/2026', null],
    ['Total', null],
  ])('%s -> %s', (input, out) => expect(parseQuickenDate(input)).toBe(out))
})

describe('parseQuicken', () => {
  it('reads the standard format', () => {
    const r = parseQuicken(STANDARD_EXAMPLE)
    expect(r.error).toBeUndefined()
    expect(r.rows).toHaveLength(4)
    expect(r.rows[0]).toEqual({
      line: 2,
      date: '2026-11-14',
      account: 'Citi Costco',
      payee: 'Costco',
      category: 'Food:Groceries',
      memo: '',
      amountCents: -18742,
    })
    expect(r.rows[2].amountCents).toBe(90000)
  })

  it('copes with a typical Quicken report: title lines, synonyms, $ and (), totals', () => {
    const report = [
      '"Transaction Report"',
      '"11/1/2026 through 11/30/2026"',
      '',
      'Date,Account,Num,Description,Memo,Category,Tag,Amount',
      '11/2/26,Citi Costco,,"Costco Wholesale","","Food:Groceries",,"($1,204.10)"',
      '11/3/26,Acme Bank,,Shell,,"Auto:Fuel",,-41.37',
      ',,,,,,"Total Food",-1245.47',
      '11/4/26,Acme Bank,,Refund,,"Food:Groceries",,$12.00',
      '13/40/26,Acme Bank,,Bad,,"Food:Groceries",,-1',
      '',
      '"Grand Total",,,,,,,"-1,233.47"',
    ].join('\r\n')
    const r = parseQuicken(report)
    expect(r.columns).toMatchObject({ payee: 'Description', category: 'Category', amount: 'Amount' })
    expect(r.rows.map((x) => [x.date, x.payee, x.amountCents])).toEqual([
      ['2026-11-02', 'Costco Wholesale', -120410],
      ['2026-11-03', 'Shell', -4137],
      ['2026-11-04', 'Refund', 1200],
    ])
    expect(r.skipped).toEqual([{ line: 9, reason: 'unreadable date "13/40/26"' }])
  })

  it('reads reports grouped by payee (name on its own line, blank on the rows)', () => {
    const report = [
      '﻿Budgeter',
      '11/1/2026 - 11/30/2026',
      'All Accounts, 289 Categories, All Tags, All Payees',
      '',
      '"Payee",,Date,Account,Category,Memo/Notes,Amount',
      '----,----,----,----,----,----,----',
      '"Amazon",,,,,,',
      ',,"11/3/26","Chase (Amazon)","Kids Clothing","Sleep sacks","-21.39"',
      ',,"11/5/26","Chase (Amazon)","Service & Parts","","-9.43"',
      ',"Total Amazon",,,,,"-30.82"',
      '"Hulu",,,,,,',
      ',,"11/12/26","Acme Bank Checking","Video Streaming","","-23.53"',
      '"Netflix",,,,,,',
      ',,"11/12/26","Acme Bank Checking","Video Streaming","","-21.39"',
      '"Total",,,,,,"-75.74"',
    ].join('\n')
    const r = parseQuicken(report)
    expect(r.skipped).toEqual([])
    expect(r.rows.map((x) => [x.payee, x.category, x.memo, x.amountCents])).toEqual([
      ['Amazon', 'Kids Clothing', 'Sleep sacks', -2139],
      ['Amazon', 'Service & Parts', '', -943],
      ['Hulu', 'Video Streaming', '', -2353],
      ['Netflix', 'Video Streaming', '', -2139],
    ])
  })

  it('explains what is missing', () => {
    expect(parseQuicken('Foo,Bar\n1,2').error).toMatch(/Date and Amount/)
    expect(parseQuicken('Date,Amount\n11/1/2026,5').error).toMatch(/Category/)
  })
})

describe('fingerprints', () => {
  it('is stable and tells identical rows apart', () => {
    const { rows } = parseQuicken(['Date,Payee,Category,Amount', '11/1/26,Coffee,Food,-5', '11/1/26,Coffee,Food,-5', '11/2/26,Coffee,Food,-5'].join('\n'))
    const f = fingerprints(rows)
    expect(new Set(f).size).toBe(3)
    expect(fingerprints(rows)).toEqual(f)
  })
})

describe('isTransferCategory', () => {
  it('spots Quicken transfers', () => {
    expect(isTransferCategory('[Savings]')).toBe(true)
    expect(isTransferCategory('Food:Groceries')).toBe(false)
  })
})
