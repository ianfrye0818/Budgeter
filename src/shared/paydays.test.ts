import { describe, expect, it } from 'vitest'

import { generatePaydays, nextPayDates, payDatesInMonth, type ScheduledSource } from './paydays'

// The real pattern from the spreadsheet: one weekly paycheck, one biweekly.
const weekly: ScheduledSource = { id: 1, amountCents: 90000, frequency: 'weekly', anchorDate: '2026-11-06' }
const biweekly: ScheduledSource = { id: 2, amountCents: 160000, frequency: 'biweekly', anchorDate: '2026-11-06' }

describe('payDatesInMonth', () => {
  it('finds every Friday for a weekly schedule', () => {
    expect(payDatesInMonth(weekly, '2026-11')).toEqual(['2026-11-06', '2026-11-13', '2026-11-20', '2026-11-27'])
    // October 2026 has five Fridays
    expect(payDatesInMonth(weekly, '2026-10')).toEqual([
      '2026-10-02',
      '2026-10-09',
      '2026-10-16',
      '2026-10-23',
      '2026-10-30',
    ])
  })

  it('works backwards and forwards from the anchor for biweekly', () => {
    expect(payDatesInMonth(biweekly, '2026-11')).toEqual(['2026-11-06', '2026-11-20'])
    expect(payDatesInMonth(biweekly, '2026-10')).toEqual(['2026-10-09', '2026-10-23'])
    expect(payDatesInMonth(biweekly, '2027-01')).toEqual(['2027-01-01', '2027-01-15', '2027-01-29'])
  })

  it('returns nothing without a schedule', () => {
    expect(payDatesInMonth({ frequency: 'none', anchorDate: '2026-11-06' }, '2026-11')).toEqual([])
    expect(payDatesInMonth({ frequency: 'weekly', anchorDate: null }, '2026-11')).toEqual([])
  })
})

describe('nextPayDates', () => {
  it('lists upcoming dates including the start day', () => {
    expect(nextPayDates(biweekly, '2026-11-06', 3)).toEqual(['2026-11-06', '2026-11-20', '2026-12-04'])
    expect(nextPayDates(weekly, '2026-11-07', 2)).toEqual(['2026-11-13', '2026-11-20'])
  })
})

describe('generatePaydays', () => {
  it('merges sources into one column per pay date', () => {
    const paydays = generatePaydays([weekly, biweekly], '2026-11')
    expect(paydays.map((p) => p.date)).toEqual(['2026-11-06', '2026-11-13', '2026-11-20', '2026-11-27'])
    const totals = paydays.map((p) => p.income.reduce((s, i) => s + i.expectedCents, 0))
    // Matches the spreadsheet: 2500 / 900 / 2500 / 900
    expect(totals).toEqual([250000, 90000, 250000, 90000])
  })

  it('handles sources on different weekdays', () => {
    const monthly15th: ScheduledSource = { id: 3, amountCents: 1000, frequency: 'biweekly', anchorDate: '2026-11-03' }
    const paydays = generatePaydays([weekly, monthly15th], '2026-11')
    expect(paydays.map((p) => p.date)).toEqual([
      '2026-11-03',
      '2026-11-06',
      '2026-11-13',
      '2026-11-17',
      '2026-11-20',
      '2026-11-27',
    ])
  })
})
