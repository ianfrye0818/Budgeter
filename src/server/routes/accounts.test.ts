import { describe, expect, it } from 'vitest'

import type { Account } from '@shared/types'
import { createTestApp } from '../test-utils'

describe('/api/accounts', () => {
  it('creates, lists, updates and deletes', async () => {
    const t = createTestApp()
    const a = await t.post<Account>('/accounts', { name: 'Acme Bank' })
    expect(a.status).toBe(201)
    expect(a.body).toMatchObject({ name: 'Acme Bank', type: 'checking', archived: false, sortOrder: 0 })

    const b = await t.post<Account>('/accounts', { name: 'Apple Card', type: 'credit' })
    expect(b.body.sortOrder).toBe(1)

    const list = await t.get<Account[]>('/accounts')
    expect(list.body.map((x) => x.name)).toEqual(['Acme Bank', 'Apple Card'])

    const upd = await t.patch<Account>(`/accounts/${b.body.id}`, { archived: true })
    expect(upd.body.archived).toBe(true)

    expect((await t.delete(`/accounts/${a.body.id}`)).status).toBe(204)
    expect((await t.get<Account[]>('/accounts')).body).toHaveLength(1)
  })

  it('validates input and reports duplicates', async () => {
    const t = createTestApp()
    const bad = await t.post<{ error: string }>('/accounts', { name: '  ' })
    expect(bad.status).toBe(400)
    expect(bad.body.error).toMatch(/name/i)

    await t.post('/accounts', { name: 'Acme Bank' })
    const dup = await t.post('/accounts', { name: 'Acme Bank' })
    expect(dup.status).toBe(409)

    expect((await t.patch('/accounts/999', { name: 'x' })).status).toBe(404)
    expect((await t.patch('/accounts/abc', { name: 'x' })).status).toBe(400)
  })

  it('reorders', async () => {
    const t = createTestApp()
    const a = await t.post<Account>('/accounts', { name: 'A' })
    const b = await t.post<Account>('/accounts', { name: 'B' })
    await t.post('/accounts/reorder', { ids: [b.body.id, a.body.id] })
    expect((await t.get<Account[]>('/accounts')).body.map((x) => x.name)).toEqual(['B', 'A'])
  })
})
