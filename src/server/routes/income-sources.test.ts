import { describe, expect, it } from 'vitest'

import type { IncomeSource } from '@shared/types'
import { createTestApp } from '../test-utils'

describe('/api/income-sources', () => {
  it('creates weekly and biweekly paychecks', async () => {
    const t = createTestApp()
    const wife = await t.post<IncomeSource>('/income-sources', {
      name: 'Jamie',
      amountCents: 90000,
      frequency: 'weekly',
      anchorDate: '2026-11-06',
    })
    expect(wife.status).toBe(201)
    expect(wife.body).toMatchObject({ active: true, frequency: 'weekly', anchorDate: '2026-11-06' })

    const alex = await t.post<IncomeSource>('/income-sources', {
      name: 'Alex',
      amountCents: 160000,
      frequency: 'biweekly',
      anchorDate: '2026-11-06',
    })
    expect(alex.body.sortOrder).toBe(1)
    expect((await t.get<IncomeSource[]>('/income-sources')).body).toHaveLength(2)
  })

  it('requires an anchor date for recurring pay, checked before saving', async () => {
    const t = createTestApp()
    expect((await t.post('/income-sources', { name: 'X', amountCents: 1, frequency: 'weekly' })).status).toBe(400)
    expect((await t.post('/income-sources', { name: 'Bad date', amountCents: 1, anchorDate: '2026-02-30' })).status).toBe(400)

    const once = await t.post<IncomeSource>('/income-sources', { name: 'Bonus', amountCents: 1, frequency: 'none' })
    expect(once.status).toBe(201)
    expect((await t.patch(`/income-sources/${once.body.id}`, { frequency: 'weekly' })).status).toBe(400)
    // The rejected update must not have been saved
    const after = (await t.get<IncomeSource[]>('/income-sources')).body[0]
    expect(after.frequency).toBe('none')
  })
})
