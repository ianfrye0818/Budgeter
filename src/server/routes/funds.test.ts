import { describe, expect, it } from 'vitest'

import type { Category, Fund, MonthPlan, Payee } from '@shared/types'
import { createTestApp } from '../test-utils'

describe('/api/funds', () => {
  it('computes fund balances from plan contributions and spending', async () => {
    const t = createTestApp()
    await t.post('/income-sources', { name: 'Jamie', amountCents: 90000, frequency: 'weekly', anchorDate: '2026-11-06' })
    const cat = (await t.post<Category>('/categories', { name: 'Personal' })).body
    const xmas = (
      await t.post<Payee>('/payees', {
        categoryId: cat.id,
        name: 'Christmas Fund',
        isFund: true,
        defaultAmountCents: 20000,
        defaultMode: 'per_payday',
        fundOpeningCents: 40000,
        fundOpeningDate: '2026-11-01',
      })
    ).body
    await t.post('/payees', { categoryId: cat.id, name: 'Not a fund', defaultAmountCents: 100 })
    const plan = (await t.post<MonthPlan>('/months/2026-11', { fill: 'defaults' })).body // 4 x $200
    // Spent $125 by transaction (Nov 15) and $50 by quick actual on the Nov 20 payday
    await t.post('/transactions', { date: '2026-11-15', payeeId: xmas.id, amountCents: 12500 })
    await t.put(`/paydays/${plan.paydays[2].id}/allocations/${xmas.id}`, { actualCents: 5000 })

    const res = await t.get<Fund[]>('/funds?asOf=2026-11-21')
    expect(res.body).toHaveLength(1)
    expect(res.body[0]).toMatchObject({
      name: 'Christmas Fund',
      contributedCents: 60000, // Nov 6, 13, 20
      spentCents: 17500,
      balanceCents: 40000 + 60000 - 17500,
      projectedCents: 40000 + 80000 - 17500,
    })
    expect((await t.get('/funds?asOf=nope')).status).toBe(400)
  })
})
