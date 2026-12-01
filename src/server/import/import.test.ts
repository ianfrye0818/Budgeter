import ExcelJS from 'exceljs'
import { describe, expect, it } from 'vitest'

import { summarizePlan } from '@shared/planning'
import type { Debt, ImportPreview, ImportResult, IncomeSource, MonthPlan, Payee } from '@shared/types'
import { createTestApp } from '../test-utils'
import { parseWorkbook } from './xlsx'

const utc = (iso: string) => new Date(`${iso}T00:00:00Z`)

/** A month tab like November 2026: payday groups of 3 columns (B, E, H, K). */
function addStandardMonth(wb: ExcelJS.Workbook) {
  const ws = wb.addWorksheet('November 2026')
  const cols = [2, 5, 8, 11]
  const dates = ['2026-11-06', '2026-11-13', '2026-11-20', '2026-11-27']
  ws.getCell(4, 1).value = 'Pay Period'
  cols.forEach((c, i) => {
    ws.getCell(4, c).value = utc(dates[i])
    ws.mergeCells(4, c, 4, c + 1) // headers are merged across the group
    ws.getCell(5, c).value = i % 2 ? 900 : 2500
  })
  const rows: [number, string, (number | null)[] | 'header'][] = [
    [6, 'Charitable Gifts', [null, null, null, null]],
    [8, 'Savings', 'header'],
    [9, 'Emergency Fund', [50, 50, 50, 50]],
    [13, 'Housing', 'header'],
    [14, 'Rent', [700, null, 420, null]],
    [19, 'Misc 1', [null, null, null, null]], // unused placeholder
    [30, 'Food*', 'header'],
    [31, 'Groceries', [300, 300, 300, 300]],
    [34, 'Transportation', 'header'],
    [35, 'Minivan', [null, null, 385, null]],
    [41, 'Misc 1', [null, 12.5, null, null]], // used placeholder
  ]
  for (const [r, name, amounts] of rows) {
    ws.getCell(r, 1).value = name
    if (amounts === 'header') continue
    cols.forEach((c, i) => {
      if (amounts[i] !== null) ws.getCell(r, c).value = amounts[i]
      ws.getCell(r, c + 1).value = { formula: `C${r - 1}-B${r}`, result: 0 } as ExcelJS.CellFormulaValue
    })
  }
  // Bill / Amount / Account panel
  ws.getCell(5, 18).value = 'Bill'
  ws.getCell(5, 19).value = 'Amount'
  ws.getCell(4, 20).value = 'Account'
  ws.getCell(6, 18).value = { formula: 'A14', result: 'Rent' } as ExcelJS.CellFormulaValue
  ws.getCell(6, 20).value = 'Acme Bank'
  ws.getCell(7, 18).value = { formula: 'A31', result: 'Groceries' } as ExcelJS.CellFormulaValue
  ws.getCell(7, 20).value = 'Chase (Amazon) / Citibank (Costco)'
  ws.getCell(8, 18).value = { formula: '#REF!', error: '#REF!' } as unknown as ExcelJS.CellFormulaValue
  ws.getCell(8, 20).value = 'Acme Bank'
  ws.getCell(9, 18).value = { formula: 'A9', result: 'Emergency Fund' } as ExcelJS.CellFormulaValue
  ws.getCell(9, 20).value = 'All'
  ws.getCell(10, 18).value = 'Total Bills'
}

/** A month tab like October 2026: 2-column groups and a Due column in the panel. */
function addShiftedMonth(wb: ExcelJS.Workbook) {
  const ws = wb.addWorksheet('October 2026')
  const cols = [2, 4, 6, 8, 10]
  const dates = ['2026-10-02', '2026-10-09', '2026-10-16', '2026-10-23', '2026-10-30']
  cols.forEach((c, i) => {
    ws.getCell(4, c).value = utc(dates[i])
    ws.getCell(5, c).value = i === 1 ? 1865 : null
  })
  ws.getCell(13, 1).value = 'Housing'
  ws.getCell(14, 1).value = 'Rent'
  ws.getCell(15, 1).value = 'Cloud Storage'
  cols.forEach((c) => {
    ws.getCell(14, c + 1).value = { formula: 'C11-B14', result: 0 } as ExcelJS.CellFormulaValue
    ws.getCell(15, c + 1).value = { formula: 'C14-B15', result: 0 } as ExcelJS.CellFormulaValue
  })
  ws.getCell(14, 4).value = 700
  ws.getCell(14, 8).value = 540
  ws.getCell(15, 4).value = 30.68
  ws.getCell(5, 14).value = 'Bill'
  ws.getCell(5, 15).value = 'Amount'
  ws.getCell(5, 16).value = 'Account'
  ws.getCell(5, 17).value = 'Due'
  ws.getCell(6, 14).value = { formula: 'A14', result: 'Rent' } as ExcelJS.CellFormulaValue
  ws.getCell(6, 16).value = 'Acme Bank'
  ws.getCell(6, 17).value = '1st'
  ws.getCell(7, 14).value = { formula: 'A15', result: 'Cloud Storage' } as ExcelJS.CellFormulaValue
  ws.getCell(7, 17).value = '8th (iCloud) | 15th (Google One)' // too fancy -> no due day
}

function addDebts(wb: ExcelJS.Workbook) {
  const ws = wb.addWorksheet('Debt Snowball')
  const block = (row: number, date: string, items: [string, number, number][]) => {
    ws.getCell(row, 1).value = 'Date'
    ws.getCell(row, 2).value = utc(date)
    ws.getCell(row + 1, 1).value = 'Item'
    items.forEach(([name, bal, min], i) => {
      ws.getCell(row + 2 + i, 1).value = name
      ws.getCell(row + 2 + i, 2).value = bal
      ws.getCell(row + 2 + i, 3).value = min
    })
    ws.getCell(row + 2 + items.length, 1).value = 'Total Debt'
  }
  block(1, '2020-11-12', [
    ['Minivan', 18500.00, 350.00],
    ['Jamie’s Car', 1200.00, 250],
  ])
  block(20, '2025-11-21', [
    ['Minivan', 4675.00, 385],
    ['Jamie’s Car', 0, 0], // paid off -> not imported
    ['Iphone 16 Pro', 457.94, 42],
  ])
}

async function fixture() {
  const wb = new ExcelJS.Workbook()
  wb.addWorksheet('Budget Template') // ignored: not a "Month YYYY" name
  addShiftedMonth(wb)
  addStandardMonth(wb)
  addDebts(wb)
  return Buffer.from(await wb.xlsx.writeBuffer())
}

describe('parseWorkbook', () => {
  it('reads paydays, payees, accounts, due days and debts from either layout', async () => {
    const wb = await parseWorkbook(await fixture())
    expect(wb.months.map((m) => m.id)).toEqual(['2026-10', '2026-11'])

    const nov = wb.months[1]
    expect(nov.paydays.map((p) => [p.date, p.incomeCents])).toEqual([
      ['2026-11-06', 250000],
      ['2026-11-13', 90000],
      ['2026-11-20', 250000],
      ['2026-11-27', 90000],
    ])
    expect(nov.paydays[0].allocations).toEqual([
      { payee: 'Emergency Fund', cents: 5000 },
      { payee: 'Rent', cents: 70000 },
      { payee: 'Groceries', cents: 30000 },
    ])
    expect(wb.months[0].paydays[1].allocations).toEqual([
      { payee: 'Rent', cents: 70000 },
      { payee: 'Cloud Storage', cents: 3068 },
    ])

    const byName = new Map(wb.payees.map((p) => [p.name, p]))
    expect(byName.get('Rent')).toMatchObject({ category: 'Housing', account: 'Acme Bank', dueDay: 1, defaultAmountCents: 112000, defaultMode: 'monthly' })
    expect(byName.get('Groceries')).toMatchObject({ category: 'Food', account: 'Chase (Amazon)', defaultAmountCents: 30000, defaultMode: 'per_payday' })
    expect(byName.get('Emergency Fund')).toMatchObject({ category: 'Savings', isFund: true, account: null })
    expect(byName.get('Charitable Gifts')).toMatchObject({ category: 'Giving' })
    expect(byName.get('Cloud Storage')?.dueDay).toBeNull()
    expect(byName.has('Misc 1')).toBe(true) // used once, so kept

    expect(wb.accounts.sort()).toEqual(['Acme Bank', 'Chase (Amazon)', 'Citibank (Costco)'])
    expect(wb.debts).toEqual([
      {
        name: 'Minivan',
        minPaymentCents: 38500,
        snapshots: [
          { date: '2020-11-12', balanceCents: 1850000 },
          { date: '2025-11-21', balanceCents: 467500 },
        ],
      },
      { name: 'Iphone 16 Pro', minPaymentCents: 4200, snapshots: [{ date: '2025-11-21', balanceCents: 45794 }] },
    ])
    expect(wb.warnings).toEqual(['October 2026: 4 paydays have no income entered'])
  })
})

describe('/api/import', () => {
  async function send<T>(t: ReturnType<typeof createTestApp>, path: string, body: Buffer) {
    const res = await t.app.request(`/api/import${path}`, { method: 'POST', body: new Uint8Array(body) })
    return { status: res.status, body: (await res.json()) as T }
  }

  it('previews, imports, and re-imports without duplicating', async () => {
    const t = createTestApp({ seed: true })
    // A paycheck setup matching November, so its income maps to real sources
    await t.post('/income-sources', { name: 'Jamie', amountCents: 90000, frequency: 'weekly', anchorDate: '2026-11-06' })
    await t.post('/income-sources', { name: 'Alex', amountCents: 160000, frequency: 'biweekly', anchorDate: '2026-11-06' })
    const file = await fixture()

    const preview = await send<ImportPreview>(t, '/preview', file)
    expect(preview.status).toBe(200)
    expect(preview.body.months.map((m) => [m.id, m.paydays, m.exists])).toEqual([
      ['2026-10', 5, false],
      ['2026-11', 4, false],
    ])
    expect(preview.body.debts.map((d) => d.name)).toEqual(['Minivan', 'Iphone 16 Pro'])

    const result = await send<ImportResult>(t, '/apply', file)
    expect(result.body).toMatchObject({ monthsCreated: ['2026-10', '2026-11'], debtsCreated: 2, accountsCreated: 3, snapshotsAdded: 3 })

    const nov = (await t.get<MonthPlan>('/months/2026-11/plan')).body
    const s = summarizePlan(nov)
    expect([...s.paydays.values()].map((p) => p.incomeCents)).toEqual([250000, 90000, 250000, 90000])
    // November income used the real paychecks, not "Imported income"
    const sources = (await t.get<IncomeSource[]>('/income-sources')).body
    expect(nov.paydays[0].income.map((i) => sources.find((x) => x.id === i.incomeSourceId)?.name).sort()).toEqual(['Alex', 'Jamie'])
    // October's odd income didn't match, so it went to "Imported income"
    const oct = (await t.get<MonthPlan>('/months/2026-10/plan')).body
    expect(oct.paydays[1].income).toEqual([expect.objectContaining({ expectedCents: 186500 })])

    // Seeded "Housing" category was reused, not duplicated
    const housing = (await t.get<{ name: string }[]>('/categories')).body.filter((c) => c.name === 'Housing')
    expect(housing).toHaveLength(1)

    // Debt linked to the payee of the same name
    const debts = (await t.get<Debt[]>('/debts')).body
    const payees = (await t.get<Payee[]>('/payees')).body
    expect(debts.find((d) => d.name === 'Minivan')?.payeeId).toBe(payees.find((p) => p.name === 'Minivan')?.id)

    // Re-import: months skipped, nothing duplicated
    const again = await send<ImportResult>(t, '/apply', file)
    expect(again.body).toMatchObject({ monthsCreated: [], monthsSkipped: ['2026-10', '2026-11'], payeesCreated: 0, debtsCreated: 0, snapshotsAdded: 0 })

    // Replace just November
    await t.put(`/paydays/${nov.paydays[0].id}/allocations/${payees[0].id}`, { plannedCents: 1 })
    const replaced = await send<ImportResult>(t, '/apply?months=2026-11&replace=1', file)
    expect(replaced.body.monthsReplaced).toEqual(['2026-11'])
    expect(summarizePlan((await t.get<MonthPlan>('/months/2026-11/plan')).body).month.plannedCents).toBe(s.month.plannedCents)
  })

  it('rejects files that are not spreadsheets', async () => {
    const t = createTestApp()
    const res = await send<{ error: string }>(t, '/preview', Buffer.from('not a spreadsheet'))
    expect(res.status).toBe(400)
    expect(res.body.error).toMatch(/xlsx/i)
  })
})
