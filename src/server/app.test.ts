import { describe, expect, it } from 'vitest'

import { createTestApp } from './test-utils'

describe('api', () => {
  it('reports health', async () => {
    const t = createTestApp()
    expect(await t.get('/health')).toEqual({ status: 200, body: { ok: true } })
  })

  it('seeds starter categories on a new database', () => {
    const t = createTestApp({ seed: true })
    const rows = t.sqlite.prepare('select count(*) as n from categories').get() as { n: number }
    expect(rows.n).toBeGreaterThan(5)
  })
})
