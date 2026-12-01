import { describe, expect, it } from 'vitest'

import { summarizeActuals } from '@shared/planning'
import type { Account, Category, MonthPlan, Payee, Transaction } from '@shared/types'
import { createTestApp } from '../test-utils'

async function setup() {
  const t = createTestApp()
  await t.post('/income-sources', { name: 'Jamie', amountCents: 90000, frequency: 'weekly', anchorDate: '2026-11-06' })
  const card = (await t.post<Account>('/accounts', { name: 'Citi Costco', type: 'credit' })).body
  const checking = (await t.post<Account>('/accounts', { name: 'Acme Bank' })).body
  const cat = (await t.post<Category>('/categories', { name: 'Food' })).body
  const groceries = (await t.post<Payee>('/payees', { categoryId: cat.id, name: 'Groceries', defaultAccountId: card.id })).body
  const plan = (await t.post<MonthPlan>('/months/2026-11', {})).body
  return { t, card, checking, groceries, plan }
}

describe('/api/transactions', () => {
  it('assigns the payday from the date and defaults the account', async () => {
    const { t, groceries, card, plan } = await setup()
    const res = await t.post<Transaction>('/transactions', { date: '2026-11-15', payeeId: groceries.id, amountCents: 12345, memo: 'Costco' })
    expect(res.status).toBe(201)
    expect(res.body).toMatchObject({ paydayDate: '2026-11-13', accountId: card.id, memo: 'Costco' })

    // Before the first payday of the month -> first payday
    const early = await t.post<Transaction>('/transactions', { date: '2026-11-02', payeeId: groceries.id, amountCents: 500, accountId: null })
    expect(early.body).toMatchObject({ paydayDate: '2026-11-06', accountId: null })

    // Explicit payday in the same month is respected
    const pinned = await t.post<Transaction>('/transactions', { date: '2026-11-15', payeeId: groceries.id, amountCents: 100, paydayId: plan.paydays[0].id })
    expect(pinned.body.paydayDate).toBe('2026-11-06')
  })

  it('rolls transactions up into actuals, overriding the quick entry', async () => {
    const { t, groceries, plan } = await setup()
    const p2 = plan.paydays[1]
    await t.put(`/paydays/${p2.id}/allocations/${groceries.id}`, { plannedCents: 30000, actualCents: 1 })
    await t.post('/transactions', { date: '2026-11-14', payeeId: groceries.id, amountCents: 20000 })
    await t.post('/transactions', { date: '2026-11-16', payeeId: groceries.id, amountCents: 12000 })
    await t.post('/transactions', { date: '2026-11-17', payeeId: groceries.id, amountCents: -1500 }) // refund

    const after = (await t.get<MonthPlan>('/months/2026-11/plan')).body
    const a = after.allocations.find((x) => x.paydayId === p2.id && x.payeeId === groceries.id)!
    expect(a).toMatchObject({ txnCount: 3, txnCents: 30500, actualCents: 1 })
    expect(summarizeActuals(after).paydays.get(p2.id)?.spentCents).toBe(30500)
  })

  it('creates a virtual allocation when a payee has transactions but no plan', async () => {
    const { t, groceries } = await setup()
    await t.post('/transactions', { date: '2026-11-20', payeeId: groceries.id, amountCents: 999 })
    const plan = (await t.get<MonthPlan>('/months/2026-11/plan')).body
    expect(plan.allocations).toEqual([expect.objectContaining({ plannedCents: 0, txnCents: 999, txnCount: 1 })])
  })

  it('filters, edits and deletes', async () => {
    const { t, groceries, checking } = await setup()
    const a = (await t.post<Transaction>('/transactions', { date: '2026-11-07', payeeId: groceries.id, amountCents: 100 })).body
    await t.post('/transactions', { date: '2026-11-21', payeeId: groceries.id, amountCents: 200, accountId: checking.id })

    expect((await t.get<Transaction[]>('/transactions?month=2026-11')).body.map((x) => x.amountCents)).toEqual([200, 100])
    expect((await t.get<Transaction[]>(`/transactions?accountId=${checking.id}`)).body).toHaveLength(1)
    expect((await t.get<Transaction[]>('/transactions?month=2026-10')).body).toHaveLength(0)

    // moving the date re-derives the payday
    const moved = await t.patch<Transaction>(`/transactions/${a.id}`, { date: '2026-11-28', amountCents: 150 })
    expect(moved.body).toMatchObject({ paydayDate: '2026-11-27', amountCents: 150 })
    // changing only the memo keeps the payday
    expect((await t.patch<Transaction>(`/transactions/${a.id}`, { memo: 'x' })).body.paydayDate).toBe('2026-11-27')

    expect((await t.delete(`/transactions/${a.id}`)).status).toBe(204)
    expect((await t.delete(`/transactions/${a.id}`)).status).toBe(404)
  })

  it('validates', async () => {
    const { t, groceries, plan } = await setup()
    expect((await t.post('/transactions', { date: '2026-12-01', payeeId: groceries.id, amountCents: 1 })).status).toBe(400) // month not started
    expect((await t.post('/transactions', { date: '2026-11-01', payeeId: groceries.id, amountCents: 0 })).status).toBe(400)
    expect((await t.post('/transactions', { date: '2026-11-01', payeeId: 999, amountCents: 1 })).status).toBe(400)
    await t.post('/months/2026-12', {})
    const dec = (await t.get<MonthPlan>('/months/2026-12/plan')).body
    expect((await t.post('/transactions', { date: '2026-11-10', payeeId: groceries.id, amountCents: 1, paydayId: dec.paydays[0].id })).status).toBe(400)
    // and a payday with transactions can't be deleted
    await t.post('/transactions', { date: '2026-11-10', payeeId: groceries.id, amountCents: 1 })
    expect((await t.delete(`/paydays/${plan.paydays[0].id}`)).status).toBe(409)
  })
})
