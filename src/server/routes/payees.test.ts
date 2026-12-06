import { describe, expect, it } from 'vitest'

import type { Account, Category, Payee } from '@shared/types'
import { createTestApp } from '../test-utils'

async function setup() {
  const t = createTestApp()
  const housing = (await t.post<Category>('/categories', { name: 'Housing' })).body
  const card = (await t.post<Account>('/accounts', { name: 'Acme Bank' })).body
  return { t, housing, card }
}

describe('/api/categories', () => {
  it('creates, renames and reorders', async () => {
    const { t, housing } = await setup()
    const food = (await t.post<Category>('/categories', { name: 'Food' })).body
    expect(food.sortOrder).toBe(1)
    await t.patch(`/categories/${housing.id}`, { name: 'Home' })
    await t.post('/categories/reorder', { ids: [food.id, housing.id] })
    expect((await t.get<Category[]>('/categories')).body.map((c) => c.name)).toEqual(['Food', 'Home'])
  })

  it('refuses to delete a category that has payees', async () => {
    const { t, housing } = await setup()
    await t.post('/payees', { categoryId: housing.id, name: 'Rent' })
    expect((await t.delete(`/categories/${housing.id}`)).status).toBe(409)
  })
})

describe('/api/payees', () => {
  it('creates a payee with defaults and updates it', async () => {
    const { t, housing, card } = await setup()
    const res = await t.post<Payee>('/payees', {
      categoryId: housing.id,
      name: 'Rent',
      defaultAccountId: card.id,
      defaultAmountCents: 112000,
      dueDay: 1,
    })
    expect(res.status).toBe(201)
    expect(res.body).toMatchObject({ name: 'Rent', isFund: false, dueDay: 1, defaultAmountCents: 112000 })

    const upd = await t.patch<Payee>(`/payees/${res.body.id}`, { isFund: true, notes: '  ' })
    expect(upd.body).toMatchObject({ isFund: true, notes: null })
  })

  it('a savings goal is always a fund, needs an amount, and only it keeps a date', async () => {
    const { t, housing } = await setup()
    expect((await t.post('/payees', { categoryId: housing.id, name: 'Trip', defaultMode: 'goal' })).status).toBe(400)
    const goal = await t.post<Payee>('/payees', {
      categoryId: housing.id,
      name: 'Vacation',
      defaultMode: 'goal',
      defaultAmountCents: 300000,
      goalDate: '2027-06-15',
    })
    expect(goal.status).toBe(201)
    expect(goal.body).toMatchObject({ isFund: true, goalDate: '2027-06-15' })
    const off = await t.patch<Payee>(`/payees/${goal.body.id}`, { isFund: false })
    expect(off.body.isFund).toBe(true)
    const monthly = await t.patch<Payee>(`/payees/${goal.body.id}`, { defaultMode: 'monthly' })
    expect(monthly.body).toMatchObject({ defaultMode: 'monthly', goalDate: null })
  })

  it('rejects unknown categories and bad values', async () => {
    const { t } = await setup()
    expect((await t.post('/payees', { categoryId: 999, name: 'X' })).status).toBe(400)
    const { housing } = await setup()
    expect((await t.post('/payees', { categoryId: housing.id, name: 'X', dueDay: 40 })).status).toBe(400)
  })

  it('allows deleting a payee without history only', async () => {
    const { t, housing } = await setup()
    const p = (await t.post<Payee>('/payees', { categoryId: housing.id, name: 'Rent' })).body
    expect((await t.delete(`/payees/${p.id}`)).status).toBe(204)

    const q = (await t.post<Payee>('/payees', { categoryId: housing.id, name: 'Storage' })).body
    t.sqlite.exec(`insert into months (id) values ('2026-11')`)
    t.sqlite.exec(`insert into paydays (month_id, date) values ('2026-11', '2026-11-06')`)
    t.sqlite.exec(`insert into allocations (payday_id, payee_id, planned_cents) values (1, ${q.id}, 11800)`)
    expect((await t.delete(`/payees/${q.id}`)).status).toBe(409)
  })
})
