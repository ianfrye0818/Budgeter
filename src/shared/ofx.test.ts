import { describe, expect, it } from 'vitest'

import { APPLE_CARD_QFX as appleCard } from './__fixtures__/apple-card'
import { parseOfx, parseOfxAmount, parseOfxDate } from './ofx'

const XML_BANK = `<?xml version="1.0" encoding="UTF-8"?>
<?OFX OFXHEADER="200" VERSION="220" SECURITY="NONE"?>
<OFX>
  <BANKMSGSRSV1><STMTTRNRS><STMTRS>
    <CURDEF>USD</CURDEF>
    <BANKACCTFROM><BANKID>021000021</BANKID><ACCTID>987654321</ACCTID><ACCTTYPE>CHECKING</ACCTTYPE></BANKACCTFROM>
    <BANKTRANLIST>
      <STMTTRN><TRNTYPE>CHECK</TRNTYPE><DTPOSTED>20261102</DTPOSTED><TRNAMT>-120.00</TRNAMT><FITID>X1</FITID><CHECKNUM>1001</CHECKNUM><NAME>Check 1001</NAME><MEMO></MEMO></STMTTRN>
      <STMTTRN><TRNTYPE>DEBIT</TRNTYPE><DTPOSTED>20261103</DTPOSTED><TRNAMT>-9.99</TRNAMT><NAME>Netflix</NAME></STMTTRN>
      <STMTTRN><TRNTYPE>DEBIT</TRNTYPE><DTPOSTED>20261103</DTPOSTED><TRNAMT>-9.99</TRNAMT><NAME>Netflix</NAME></STMTTRN>
    </BANKTRANLIST>
    <LEDGERBAL><BALAMT>2500.10</BALAMT><DTASOF>20261130</DTASOF></LEDGERBAL>
  </STMTRS></STMTTRNRS></BANKMSGSRSV1>
</OFX>`

describe('parseOfx', () => {
  it('reads an SGML credit card statement (Apple Card QFX)', () => {
    const r = parseOfx(appleCard)
    expect(r.error).toBeUndefined()
    expect(r.statements).toHaveLength(1)
    const s = r.statements[0]
    expect(s).toMatchObject({ key: 'cc::0000111122223333', type: 'credit', mask: '3333', ledgerBalanceCents: -123456, ledgerBalanceDate: '2026-11-30' })
    expect(s.transactions).toEqual([
      { fitId: '2026110312345A', date: '2026-11-03', amountCents: -4250, name: 'Trader Joe&s', memo: '', checkNumber: null, type: 'DEBIT' },
      expect.objectContaining({ name: 'Blue Bottle Coffee', memo: 'Oakland CA', amountCents: -525 }),
      expect.objectContaining({ amountCents: 35000, type: 'CREDIT' }),
    ])
  })

  it('reads an XML bank statement, check numbers, and rows without a FITID', () => {
    const s = parseOfx(XML_BANK).statements[0]
    expect(s).toMatchObject({ key: 'bank:021000021:987654321', type: 'bank', accountType: 'CHECKING', ledgerBalanceCents: 250010 })
    expect(s.transactions[0]).toMatchObject({ fitId: 'X1', checkNumber: '1001', amountCents: -12000 })
    // Two identical rows without FITIDs still get different ids.
    expect(s.transactions[1].fitId).not.toBe(s.transactions[2].fitId)
    expect(parseOfx(XML_BANK).statements[0].transactions.map((t) => t.fitId)).toEqual(s.transactions.map((t) => t.fitId))
  })

  it('reports files that aren’t OFX', () => {
    expect(parseOfx('Date,Amount\n1/1/2026,5').error).toMatch('OFX')
    expect(parseOfx('<OFX><SIGNONMSGSRSV1></SIGNONMSGSRSV1></OFX>').error).toMatch('No bank')
  })
})

describe('OFX values', () => {
  it.each([
    ['20261114120000.000[-5:EST]', '2026-11-14'],
    ['20261114', '2026-11-14'],
    ['20260230', null],
    ['', null],
  ])('date %s -> %s', (s, out) => expect(parseOfxDate(s)).toBe(out))

  it.each([
    ['-42.50', -4250],
    ['+1,234.56', 123456],
    ['42,5', 4250],
    ['.99', 99],
    ['1-2', null],
    ['', null],
  ])('amount %s -> %s', (s, out) => expect(parseOfxAmount(s)).toBe(out))
})
