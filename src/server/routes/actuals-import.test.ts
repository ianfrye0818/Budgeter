import { describe, expect, it } from 'vitest'

import { summarizeActuals } from '@shared/planning'
import type {
  Account,
  ActualsPreview,
  ActualsResult,
  Category,
  ImportFile,
  ImportRule,
  IncomeSource,
  MonthPlan,
  Payee,
  Transaction,
} from '@shared/types'
import { createTestApp } from '../test-utils'

const CSV = [
  '"Transaction Report"',
  'Date,Account,Payee,Category,Memo,Amount',
  '11/7/2026,Citi Costco,Costco,Food:Groceries,,-187.42',
  '11/14/2026,Citi Costco,Kroger,Food:Groceries,,-64.10',
  '11/15/2026,Citi Costco,Kroger,Food:Groceries,returned item,12.00',
  '11/9/2026,Acme Bank,City Power,Bills:Utilities,,-98.76',
  '11/9/2026,Acme Bank,Metro Gas,Bills:Utilities,,-41.20',
  '11/5/2026,Acme Bank,Jamie Paycheck,Income:Salary,,900.00', // a day early for Nov 6
  '11/6/2026,Acme Bank,Alex Paycheck,Income:Salary,,1600.00',
  '11/10/2026,Acme Bank,Transfer,[Savings],,-50.00',
  '11/12/2026,Acme Bank,Netflix,Entertainment,,-15.49', // left unmapped
  '12/2/2026,Acme Bank,City Power,Bills:Utilities,,-90.00', // December not started
].join('\n')

async function setup() {
  const t = createTestApp()
  const jamie = (await t.post<IncomeSource>('/income-sources', { name: 'Jamie', amountCents: 90000, frequency: 'weekly', anchorDate: '2026-11-06' })).body
  const alex = (await t.post<IncomeSource>('/income-sources', { name: 'Alex', amountCents: 160000, frequency: 'biweekly', anchorDate: '2026-11-06' })).body
  const costco = (await t.post<Account>('/accounts', { name: 'Citi Costco', type: 'credit' })).body
  const cat = (await t.post<Category>('/categories', { name: 'Everything' })).body
  const mk = async (name: string) => (await t.post<Payee>('/payees', { categoryId: cat.id, name })).body
  const groceries = await mk('Groceries')
  const power = await mk('City Power')
  const gas = await mk('Metro Gas')
  await t.post('/months/2026-11', {})
  return { t, jamie, alex, costco, groceries, power, gas }
}

describe('/api/actuals-import', () => {
  it('previews with suggestions, imports with rules, and re-imports by replacing', async () => {
    const { t, jamie, alex, costco, groceries, power, gas } = await setup()

    const preview = (await t.post<ActualsPreview>('/actuals-import/preview', { csv: CSV })).body
    expect(preview.rowCount).toBe(10)
    expect(preview.range).toEqual({ from: '2026-11-05', to: '2026-12-02' })
    expect(preview.months).toEqual([
      { id: '2026-11', started: true, rows: 9, outCents: 45697, inCents: 251200 },
      { id: '2026-12', started: false, rows: 1, outCents: 9000, inCents: 0 },
    ])
    const cat = (label: string) => preview.categories.find((c) => c.label === label)!
    expect(cat('Food:Groceries').suggestion).toEqual({ target: 'payee', targetId: groceries.id }) // leaf matches
    expect(cat('[Savings]').suggestion).toEqual({ target: 'ignore', targetId: null })
    expect(cat('Bills:Utilities').suggestion).toBeNull()
    expect(cat('Income:Salary').suggestion).toBeNull() // two paychecks: needs payee rules
    const payee = (label: string) => preview.payees.find((p) => p.label === label)!
    expect(payee('Jamie Paycheck').suggestion).toEqual({ target: 'income', targetId: jamie.id })
    expect(preview.accounts).toEqual([
      { label: 'Citi Costco', accountId: costco.id },
      { label: 'Acme Bank', accountId: null },
    ])

    const rules = [
      { kind: 'category', key: cat('Food:Groceries').key, label: 'Food:Groceries', target: 'payee', targetId: groceries.id },
      { kind: 'category', key: cat('[Savings]').key, label: '[Savings]', target: 'ignore', targetId: null },
      { kind: 'category', key: cat('Bills:Utilities').key, label: 'Bills:Utilities', target: 'payee', targetId: power.id },
      { kind: 'payee', key: payee('Metro Gas').key, label: 'Metro Gas', target: 'payee', targetId: gas.id },
      { kind: 'payee', key: payee('Jamie Paycheck').key, label: 'Jamie Paycheck', target: 'income', targetId: jamie.id },
      { kind: 'payee', key: payee('Alex Paycheck').key, label: 'Alex Paycheck', target: 'income', targetId: alex.id },
    ]
    const result = (await t.post<ActualsResult>('/actuals-import/apply', { csv: CSV, rules })).body
    expect(result).toMatchObject({ transactionsCreated: 5, transactionsReplaced: 0, incomeUpdated: 2, ignored: 1, unmapped: 1 })
    expect(result.skipped).toEqual([{ line: 12, reason: "2026-12 hasn't been started on the Weekly Plan" }])

    const plan = (await t.get<MonthPlan>('/months/2026-11/plan')).body
    const s = summarizeActuals(plan)
    expect(s.payeeActual.get(groceries.id)).toBe(18742 + 6410 - 1200) // refund nets out
    expect(s.payeeActual.get(power.id)).toBe(9876)
    expect(s.payeeActual.get(gas.id)).toBe(4120) // payee rule beat the category rule
    // Both paychecks landed on Nov 6 (Jamie's arrived a day early)
    expect(s.paydays.get(plan.paydays[0].id)?.receivedCents).toBe(250000)

    const txns = (await t.get<Transaction[]>('/transactions?month=2026-11')).body
    const costcoRow = txns.find((x) => x.memo === 'Costco')!
    expect(costcoRow).toMatchObject({ accountId: costco.id, amountCents: 18742, paydayDate: '2026-11-06' })

    // A typed-in transaction survives re-imports
    await t.post('/transactions', { date: '2026-11-08', payeeId: groceries.id, amountCents: 500, memo: 'cash' })

    // Second time: rules are remembered and the import replaces, not duplicates
    const again = (await t.post<ActualsPreview>('/actuals-import/preview', { csv: CSV })).body
    expect(again.previouslyImported).toBe(5)
    expect(again.categories.find((c) => c.label === 'Bills:Utilities')!.rule).toEqual({ target: 'payee', targetId: power.id })
    const second = (await t.post<ActualsResult>('/actuals-import/apply', { csv: CSV, rules: [] })).body
    expect(second).toMatchObject({ transactionsCreated: 5, transactionsReplaced: 5 })
    const after = summarizeActuals((await t.get<MonthPlan>('/months/2026-11/plan')).body)
    expect(after.payeeActual.get(groceries.id)).toBe(18742 + 6410 - 1200 + 500)

    // Clearing the Metro Gas exception sends it back to its category (City Power)
    await t.post('/actuals-import/apply', {
      csv: CSV,
      rules: [{ kind: 'payee', key: payee('Metro Gas').key, label: 'Metro Gas', target: 'clear', targetId: null }],
    })
    const cleared = summarizeActuals((await t.get<MonthPlan>('/months/2026-11/plan')).body)
    expect(cleared.payeeActual.get(power.id)).toBe(9876 + 4120)
    expect(cleared.payeeActual.has(gas.id)).toBe(false)
  })

  it('sends unmapped spending to a catch-all payee and keeps the Quicken category', async () => {
    const { t, groceries } = await setup()
    const cat = (await t.get<Category[]>('/categories')).body[0]
    const unbudgeted = (await t.post<Payee>('/payees', { categoryId: cat.id, name: 'Unbudgeted spending' })).body
    const csv = [
      'Date,Account,Payee,Category,Memo,Amount',
      '11/7/2026,Citi Costco,Costco,Food:Groceries,,-100.00',
      '11/12/2026,Acme Bank,Netflix,Entertainment,,-15.49',
      '11/14/2026,Acme Bank,Old Navy,Shopping:Clothing,,-42.00',
      '11/16/2026,Acme Bank,Venmo,Gifts Received,,25.00', // unmapped money in: still skipped
    ].join('\n')
    const preview = (await t.post<ActualsPreview>('/actuals-import/preview', { csv })).body
    expect(preview.fallbackPayeeId).toBeNull()
    const groceriesRule = { kind: 'category', key: preview.categories.find((c) => c.label === 'Food:Groceries')!.key, label: 'Food:Groceries', target: 'payee', targetId: groceries.id }

    const result = (await t.post<ActualsResult>('/actuals-import/apply', { csv, rules: [groceriesRule], fallbackPayeeId: unbudgeted.id })).body
    expect(result).toMatchObject({
      transactionsCreated: 3,
      fallbackRows: 2,
      fallbackCents: 1549 + 4200,
      fallbackCategories: ['Entertainment', 'Shopping:Clothing'],
      unmapped: 1,
    })
    const txns = (await t.get<Transaction[]>(`/transactions?payeeId=${unbudgeted.id}`)).body
    expect(txns.map((x) => [x.memo, x.sourceCategory, x.sourcePayee, x.amountCents])).toEqual([
      ['Old Navy', 'Shopping:Clothing', 'Old Navy', 4200],
      ['Netflix', 'Entertainment', 'Netflix', 1549],
    ])
    // Remembered for next time; null turns it off
    expect((await t.post<ActualsPreview>('/actuals-import/preview', { csv })).body.fallbackPayeeId).toBe(unbudgeted.id)
    const off = (await t.post<ActualsResult>('/actuals-import/apply', { csv, rules: [], fallbackPayeeId: null })).body
    expect(off).toMatchObject({ fallbackRows: 0, unmapped: 3, transactionsCreated: 1 })
  })

  it('remembers a single mapping fixed after the import', async () => {
    const { t, groceries, power } = await setup()
    const csv = CSV.split('\n').slice(1).join('\n')

    // "Always send Quicken Food:Groceries to Groceries" and "Only City Power" from Results.
    const cat = await t.post<ImportRule & { id: number }>('/actuals-import/rules', { kind: 'category', label: 'Food:Groceries', target: 'payee', targetId: groceries.id })
    expect(cat.status).toBe(201)
    expect(cat.body).toMatchObject({ kind: 'category', label: 'Food:Groceries', target: 'payee', targetId: groceries.id })
    await t.post('/actuals-import/rules', { kind: 'payee', label: 'City Power', target: 'payee', targetId: power.id })

    const preview = (await t.post<ActualsPreview>('/actuals-import/preview', { csv })).body
    expect(preview.categories.find((c) => c.label === 'Food:Groceries')!.rule).toEqual({ target: 'payee', targetId: groceries.id })
    expect(preview.payees.find((p) => p.label === 'City Power')!.rule).toEqual({ target: 'payee', targetId: power.id })

    // Saving again updates instead of duplicating; bad targets are refused.
    await t.post('/actuals-import/rules', { kind: 'category', label: 'food: groceries', target: 'ignore', targetId: null })
    const rules = (await t.get<ImportRule[]>('/actuals-import/rules')).body
    expect(rules.filter((r) => r.kind === 'category')).toMatchObject([{ target: 'ignore', targetId: null }])
    expect((await t.post('/actuals-import/rules', { kind: 'payee', label: 'Kroger', target: 'payee', targetId: 9999 })).status).toBe(400)
    expect((await t.post('/actuals-import/rules', { kind: 'payee', label: '!!', target: 'ignore', targetId: null })).status).toBe(400)
  })

  it('keeps each imported file so it can be re-opened, replacing ones for the same dates', async () => {
    const { t } = await setup()
    await t.post('/actuals-import/apply', { csv: CSV, rules: [], fileName: 'nov.csv' })
    let files = (await t.get<ImportFile[]>('/actuals-import/files')).body
    expect(files).toMatchObject([{ fileName: 'nov.csv', dateFrom: '2026-11-05', dateTo: '2026-12-02', rowCount: 10 }])
    expect((await t.get<{ csv: string }>(`/actuals-import/files/${files[0].id}`)).body.csv).toBe(CSV)

    // Re-importing the same dates (e.g. after changing mappings) replaces the entry.
    await t.post('/actuals-import/apply', { csv: CSV, rules: [], fileName: 'nov.csv' })
    files = (await t.get<ImportFile[]>('/actuals-import/files')).body
    expect(files).toHaveLength(1)
    expect((await t.get('/actuals-import/files/999')).status).toBe(404)
  })

  it('reports files it cannot read', async () => {
    const { t } = await setup()
    const res = await t.post<{ error: string }>('/actuals-import/preview', { csv: 'not,a,report\n1,2,3' })
    expect(res.status).toBe(400)
    expect(res.body.error).toMatch(/Date and Amount/)
  })
})
