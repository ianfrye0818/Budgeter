import { describe, expect, it } from 'vitest'

import type { Category, MonthPlan, MonthTrend, Payee } from '@shared/types'
import { createTestApp } from '../test-utils'

describe('/api/trends', () => {
  it('summarizes each month oldest first', async () => {
    const t = createTestApp()
    const src = (await t.post<{ id: number }>('/income-sources', { name: 'Jamie', amountCents: 100000, frequency: 'weekly', anchorDate: '2026-11-06' })).body
    const cat = (await t.post<Category>('/categories', { name: 'Food' })).body
    const food = (await t.post<Payee>('/payees', { categoryId: cat.id, name: 'Groceries', defaultAmountCents: 30000, defaultMode: 'per_payday' })).body
    await t.post('/months/2026-10', { fill: 'defaults' })
    const nov = (await t.post<MonthPlan>('/months/2026-11', { fill: 'defaults' })).body
    await t.put(`/paydays/${nov.paydays[0].id}/allocations/${food.id}`, { actualCents: 32000 })
    await t.put(`/paydays/${nov.paydays[0].id}/income/${src.id}`, { actualCents: 100000 })

    const res = await t.get<MonthTrend[]>('/trends')
    expect(res.body).toEqual([
      { month: '2026-10', expectedIncomeCents: 500000, receivedCents: 0, plannedCents: 150000, spentCents: 0, netCents: 0, hasActuals: false },
      { month: '2026-11', expectedIncomeCents: 400000, receivedCents: 100000, plannedCents: 120000, spentCents: 32000, netCents: 68000, hasActuals: true },
    ])
    expect((await t.get<MonthTrend[]>('/trends?limit=1')).body.map((r) => r.month)).toEqual(['2026-11'])
  })
})
