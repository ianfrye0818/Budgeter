import { describe, expect, it } from 'vitest'

import { todayISO } from '@shared/dates'
import type { Category, Debt, MonthPlan, Payee } from '@shared/types'
import { createTestApp } from '../test-utils'

describe('/api/debts', () => {
  it('tracks balance from snapshots and linked payments', async () => {
    const t = createTestApp()
    await t.post('/income-sources', { name: 'Alex', amountCents: 160000, frequency: 'biweekly', anchorDate: '2026-11-06' })
    const cat = (await t.post<Category>('/categories', { name: 'Transportation' })).body
    const pilot = (await t.post<Payee>('/payees', { categoryId: cat.id, name: 'Minivan' })).body

    const created = await t.post<Debt>('/debts', {
      name: 'Minivan',
      minPaymentCents: 38500,
      payeeId: pilot.id,
      balanceCents: 467500,
      balanceDate: '2026-10-31',
    })
    expect(created.status).toBe(201)
    expect(created.body).toMatchObject({ balanceCents: 467500, balanceAsOf: '2026-10-31', startingBalanceCents: 467500 })

    // Pay it from the plan: one logged transaction, one quick actual
    const plan = (await t.post<MonthPlan>('/months/2026-11', {})).body
    await t.post('/transactions', { date: '2026-11-06', payeeId: pilot.id, amountCents: 38500 })
    await t.put(`/paydays/${plan.paydays[1].id}/allocations/${pilot.id}`, { actualCents: 10000 })

    const today = todayISO()
    const debt = (await t.get<Debt[]>('/debts')).body[0]
    // Only payments on/before today count
    const expectedPaid = (today >= '2026-11-06' ? 38500 : 0) + (today >= plan.paydays[1].date ? 10000 : 0)
    expect(debt.paidSinceCents).toBe(expectedPaid)
    expect(debt.balanceCents).toBe(467500 - expectedPaid)

    // A newer snapshot resets the starting point; same-date snapshot replaces
    await t.post(`/debts/${debt.id}/snapshots`, { date: '2026-11-07', balanceCents: 390000 })
    const upd = (await t.post<Debt>(`/debts/${debt.id}/snapshots`, { date: '2026-11-07', balanceCents: 429000 })).body
    expect(upd.snapshots.map((s) => s.balanceCents)).toEqual([467500, 429000])

    // Paid off -> zero
    const paid = (await t.patch<Debt>(`/debts/${debt.id}`, { paidOffDate: '2026-12-01' })).body
    expect(paid.balanceCents).toBe(0)

    expect((await t.delete(`/debts/${debt.id}/snapshots/${upd.snapshots[0].id}`)).status).toBe(204)
    expect((await t.delete(`/debts/${debt.id}`)).status).toBe(204)
  })

  it('validates', async () => {
    const t = createTestApp()
    expect((await t.post('/debts', { name: 'X', payeeId: 999 })).status).toBe(400)
    expect((await t.post('/debts', { name: 'X', aprBps: -1 })).status).toBe(400)
    expect((await t.post('/debts/1/snapshots', { date: '2026-11-01', balanceCents: 1 })).status).toBe(404)
  })
})

describe('/api/settings', () => {
  it('stores key/value preferences', async () => {
    const t = createTestApp()
    await t.put('/settings/snowball.extraCents', { value: '20000' })
    expect((await t.get('/settings')).body).toEqual({ 'snowball.extraCents': '20000' })
    await t.put('/settings/snowball.extraCents', { value: '25000' })
    expect((await t.get('/settings')).body).toEqual({ 'snowball.extraCents': '25000' })
  })
})
