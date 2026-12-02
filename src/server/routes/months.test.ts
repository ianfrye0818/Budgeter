import { describe, expect, it } from 'vitest'

import { summarizePlan } from '@shared/planning'
import type { Category, IncomeSource, MonthListItem, MonthPlan, Payee } from '@shared/types'
import { createTestApp } from '../test-utils'

async function setup() {
  const t = createTestApp()
  const wife = (await t.post<IncomeSource>('/income-sources', { name: 'Jamie', amountCents: 90000, frequency: 'weekly', anchorDate: '2026-11-06' })).body
  const me = (await t.post<IncomeSource>('/income-sources', { name: 'Alex', amountCents: 160000, frequency: 'biweekly', anchorDate: '2026-11-06' })).body
  const cat = (await t.post<Category>('/categories', { name: 'Housing' })).body
  const rent = (await t.post<Payee>('/payees', { categoryId: cat.id, name: 'Rent', defaultAmountCents: 112000 })).body
  const groceries = (await t.post<Payee>('/payees', { categoryId: cat.id, name: 'Groceries', defaultAmountCents: 30000, defaultMode: 'per_payday' })).body
  return { t, wife, me, rent, groceries }
}

describe('/api/months', () => {
  it('creates a month with paydays and income from the schedules', async () => {
    const { t } = await setup()
    expect(await t.get('/months/2026-11/plan')).toEqual({ status: 200, body: null })

    const res = await t.post<MonthPlan>('/months/2026-11', {})
    expect(res.status).toBe(201)
    expect(res.body.paydays.map((p) => p.date)).toEqual(['2026-11-06', '2026-11-13', '2026-11-20', '2026-11-27'])
    const s = summarizePlan(res.body)
    expect([...s.paydays.values()].map((p) => p.incomeCents)).toEqual([250000, 90000, 250000, 90000])

    expect((await t.post('/months/2026-11', {})).status).toBe(409)
    expect((await t.post('/months/2026-13', {})).status).toBe(400)

    const list = await t.get<MonthListItem[]>('/months')
    expect(list.body).toEqual([{ id: '2026-11', paydayCount: 4, incomeCents: 680000, plannedCents: 0 }])
  })

  it('edits cells and income, and zeroes out', async () => {
    const { t, rent, wife } = await setup()
    const plan = (await t.post<MonthPlan>('/months/2026-11', {})).body
    const [p1, p2] = plan.paydays

    expect((await t.put(`/paydays/${p1.id}/allocations/${rent.id}`, { plannedCents: 70000 })).status).toBe(200)
    await t.put(`/paydays/${p1.id}/allocations/${rent.id}`, { plannedCents: 250000 })
    await t.put(`/paydays/${p2.id}/income/${wife.id}`, { expectedCents: 100000, actualCents: 99000 })

    const after = (await t.get<MonthPlan>('/months/2026-11/plan')).body
    const s = summarizePlan(after)
    expect(s.paydays.get(p1.id)?.leftCents).toBe(0)
    expect(s.paydays.get(p2.id)).toMatchObject({ incomeCents: 100000, actualIncomeCents: 99000 })

    expect((await t.put(`/paydays/${p1.id}/allocations/9999`, { plannedCents: 1 })).status).toBe(404)
    expect((await t.put(`/paydays/${p1.id}/allocations/${rent.id}`, {})).status).toBe(400)
  })

  it('sets a rollover amount on a payday', async () => {
    const { t } = await setup()
    const plan = (await t.post<MonthPlan>('/months/2026-11', {})).body
    const [p1, p2] = plan.paydays
    expect(p1.rolloverCents).toBe(0)

    expect((await t.patch(`/paydays/${p2.id}`, { rolloverCents: 4250 })).status).toBe(200)
    expect((await t.patch(`/paydays/${p1.id}`, { rolloverCents: -1000 })).status).toBe(200)
    expect((await t.patch(`/paydays/${p1.id}`, { rolloverCents: 1.5 })).status).toBe(400)

    const after = (await t.get<MonthPlan>('/months/2026-11/plan')).body
    const s = summarizePlan(after)
    expect(s.paydays.get(p2.id)).toMatchObject({ incomeCents: 90000, rolloverCents: 4250, leftCents: 94250 })
    expect(s.paydays.get(p1.id)).toMatchObject({ rolloverCents: -1000, leftCents: 249000 })
    // Not income: the month list total is unchanged.
    expect((await t.get<MonthListItem[]>('/months')).body[0].incomeCents).toBe(680000)
  })

  it('fills from defaults without overwriting', async () => {
    const { t, rent, groceries } = await setup()
    const plan = (await t.post<MonthPlan>('/months/2026-11', { fill: 'defaults' })).body
    const sum = (payeeId: number) =>
      plan.allocations.filter((a) => a.payeeId === payeeId).reduce((s, a) => s + a.plannedCents, 0)
    expect(sum(rent.id)).toBe(112000)
    expect(sum(groceries.id)).toBe(120000)

    await t.put(`/paydays/${plan.paydays[0].id}/allocations/${rent.id}`, { plannedCents: 1 })
    expect((await t.post<{ changed: number }>('/months/2026-11/fill-defaults')).body.changed).toBe(0)
  })

  it('copies the previous month by payday position (5 -> 4 paydays)', async () => {
    const { t, rent, groceries } = await setup()
    const oct = (await t.post<MonthPlan>('/months/2026-10', { fill: 'defaults' })).body
    expect(oct.paydays).toHaveLength(5)

    const nov = (await t.post<MonthPlan>('/months/2026-11', { fill: 'copy' })).body
    const s = summarizePlan(nov)
    expect(s.payeePlanned.get(rent.id)).toBe(112000) // monthly bill keeps its total
    expect(s.payeePlanned.get(groceries.id)).toBe(120000) // 4 x 300

    // copy-previous replaces planned amounts
    await t.put(`/paydays/${nov.paydays[0].id}/allocations/${rent.id}`, { plannedCents: 5 })
    const res = await t.post<{ from: string }>('/months/2026-11/copy-previous')
    expect(res.body.from).toBe('2026-10')
    const again = summarizePlan((await t.get<MonthPlan>('/months/2026-11/plan')).body)
    expect(again.payeePlanned.get(rent.id)).toBe(112000)
  })

  it('adds and removes paydays and syncs with schedules', async () => {
    const { t } = await setup()
    await t.post('/months/2026-11', {})
    const extra = await t.post<{ id: number }>('/months/2026-11/paydays', { date: '2026-11-15' })
    expect(extra.status).toBe(201)
    expect((await t.post('/months/2026-11/paydays', { date: '2026-12-01' })).status).toBe(400)
    expect((await t.post('/months/2026-11/paydays', { date: '2026-11-06' })).status).toBe(409)

    const plan = (await t.get<MonthPlan>('/months/2026-11/plan')).body
    expect(plan.paydays).toHaveLength(5)
    expect(plan.paydays[2].income).toEqual([]) // off-schedule payday has no income yet

    // remove a scheduled payday, then sync brings it back
    await t.delete(`/paydays/${plan.paydays[0].id}`)
    const sync = await t.post<{ changed: number }>('/months/2026-11/sync-income')
    expect(sync.body.changed).toBe(3) // payday + 2 income rows
    expect((await t.get<MonthPlan>('/months/2026-11/plan')).body.paydays).toHaveLength(5)
  })

  it('batch-writes allocations (split a bill)', async () => {
    const { t, rent } = await setup()
    const plan = (await t.post<MonthPlan>('/months/2026-11', {})).body
    const writes = plan.paydays.map((p, i) => ({ paydayId: p.id, payeeId: rent.id, plannedCents: i % 2 ? 0 : 56000 }))
    expect((await t.put('/paydays/allocations', { writes })).status).toBe(200)
    const s = summarizePlan((await t.get<MonthPlan>('/months/2026-11/plan')).body)
    expect(s.payeePlanned.get(rent.id)).toBe(112000)

    expect((await t.put('/paydays/allocations', { writes: [{ paydayId: 999, payeeId: rent.id, plannedCents: 1 }] })).status).toBe(400)
  })

  it('handles bills due every few months when filling and copying', async () => {
    const { t, rent } = await setup()
    const cat = (await t.get<Category[]>('/categories')).body[0]
    expect((await t.post('/payees', { categoryId: cat.id, name: 'No month', defaultMode: 'periodic' })).status).toBe(400)
    expect((await t.post('/payees', { categoryId: cat.id, name: 'Odd', defaultMode: 'periodic', dueMonth: 1, intervalMonths: 5 })).status).toBe(400)
    const taxes = (
      await t.post<Payee>('/payees', { categoryId: cat.id, name: 'Car Taxes', defaultMode: 'periodic', defaultAmountCents: 60000, dueMonth: 11, dueDay: 15, billPlan: 'lump' })
    ).body
    expect(taxes.intervalMonths).toBe(12)
    expect((await t.patch(`/payees/${taxes.id}`, { dueMonth: null })).status).toBe(400)

    const oct = summarizePlan((await t.post<MonthPlan>('/months/2026-10', { fill: 'defaults' })).body)
    expect(oct.payeePlanned.get(taxes.id)).toBeUndefined()
    // November copies October, but the car taxes still land in November
    const nov = summarizePlan((await t.post<MonthPlan>('/months/2026-11', { fill: 'copy' })).body)
    expect(nov.payeePlanned.get(taxes.id)).toBe(60000)
    expect(nov.payeePlanned.get(rent.id)).toBe(112000)
    // ...and December's copy of November doesn't carry them forward
    const dec = summarizePlan((await t.post<MonthPlan>('/months/2026-12', { fill: 'copy' })).body)
    expect(dec.payeePlanned.get(taxes.id) ?? 0).toBe(0)
  })

  it('moves a payday for a holiday, even into the previous month', async () => {
    const { t, rent } = await setup()
    const nov = (await t.post<MonthPlan>('/months/2026-11', {})).body
    const nov27 = nov.paydays[3]

    // Thanksgiving: paid Wednesday instead of Friday
    const moved = await t.patch<{ date: string; scheduledDate: string }>(`/paydays/${nov27.id}`, { date: '2026-11-25' })
    expect(moved.body).toMatchObject({ date: '2026-11-25', scheduledDate: '2026-11-27' })
    // Sync doesn't re-add the Friday
    expect((await t.post<{ changed: number }>('/months/2026-11/sync-income')).body.changed).toBe(0)
    expect((await t.get<MonthPlan>('/months/2026-11/plan')).body.paydays.map((p) => p.date)).toEqual([
      '2026-11-06',
      '2026-11-13',
      '2026-11-20',
      '2026-11-25',
    ])
    // Moving it back clears the marker; too far or onto another payday is refused
    expect((await t.patch(`/paydays/${nov27.id}`, { date: '2026-11-27' })).body).toMatchObject({ scheduledDate: null })
    expect((await t.patch(`/paydays/${nov27.id}`, { date: '2026-12-05' })).status).toBe(400)
    expect((await t.patch(`/paydays/${nov27.id}`, { date: '2026-11-20' })).status).toBe(409)

    // New Year's Day: January's Jan 1 payday paid on Dec 31 still funds January
    const jan = (await t.post<MonthPlan>('/months/2027-01', {})).body
    const jan1 = jan.paydays[0]
    expect(jan1.date).toBe('2027-01-01')
    await t.patch(`/paydays/${jan1.id}`, { date: '2026-12-31' })
    await t.put(`/paydays/${jan1.id}/allocations/${rent.id}`, { plannedCents: 70000 })
    const after = (await t.get<MonthPlan>('/months/2027-01/plan')).body
    expect(after.paydays[0]).toMatchObject({ id: jan1.id, date: '2026-12-31', scheduledDate: '2027-01-01' })
    expect(summarizePlan(after).payeePlanned.get(rent.id)).toBe(70000)
    expect((await t.post<{ changed: number }>('/months/2027-01/sync-income')).body.changed).toBe(0)
  })

  it('deletes a month with everything in it', async () => {
    const { t } = await setup()
    await t.post('/months/2026-11', { fill: 'defaults' })
    expect((await t.delete('/months/2026-11')).status).toBe(204)
    const left = t.sqlite.prepare('select (select count(*) from paydays) p, (select count(*) from allocations) a').get()
    expect(left).toEqual({ p: 0, a: 0 })
  })
})
