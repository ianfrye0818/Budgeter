import { describe, expect, it } from 'vitest'

import { APPLE_CARD_QFX } from '@shared/__fixtures__/apple-card'
import type { Account, IngestResult, OfxPreview, RegisterEntry, RegisterView } from '@shared/types'
import { createTestApp } from '../test-utils'

describe('/api/ofx-import', () => {
  it('previews, maps the account once, imports, and skips repeats', async () => {
    const t = createTestApp()
    const card = (await t.post<Account>('/accounts', { name: 'Apple Card', type: 'credit' })).body
    // Typed in before the statement arrived: will be matched.
    const typed = (await t.post<RegisterEntry>(`/register/${card.id}/entries`, { date: '2026-11-04', payeeName: 'Coffee', amountCents: -525 })).body

    const preview = (await t.post<OfxPreview>('/ofx-import/preview', { file: APPLE_CARD_QFX })).body
    expect(preview.accounts).toEqual([
      expect.objectContaining({ key: 'cc::0000111122223333', mask: '3333', rowCount: 3, accountId: null, range: { from: '2026-11-03', to: '2026-11-15' } }),
    ])

    const key = preview.accounts[0].key
    const res = await t.post<IngestResult>('/ofx-import/apply', { file: APPLE_CARD_QFX, accountMap: { [key]: card.id } })
    expect(res.body).toMatchObject({ created: 2, matched: 1, duplicates: 0 })

    const view = (await t.get<RegisterView>(`/register/${card.id}`)).body
    expect(view.entries.find((e) => e.id === typed.id)).toMatchObject({ reviewStatus: 'matched' })
    expect(view.balances.bankCents).toBe(-123456)
    expect(view.account).toMatchObject({ ofxAccountKey: key, mask: '3333' })

    // Next time the account is known and everything is a duplicate.
    const again = (await t.post<OfxPreview>('/ofx-import/preview', { file: APPLE_CARD_QFX })).body
    expect(again.accounts[0]).toMatchObject({ accountId: card.id, duplicates: 3 })
    expect((await t.post<IngestResult>('/ofx-import/apply', { file: APPLE_CARD_QFX, accountMap: { [key]: card.id } })).body).toMatchObject({ created: 0, duplicates: 3 })
  })

  it('rejects files that aren’t OFX', async () => {
    const t = createTestApp()
    const res = await t.post<{ error: string }>('/ofx-import/preview', { file: 'Date,Amount' })
    expect(res.status).toBe(400)
    expect(res.body.error).toMatch('OFX')
  })
})
