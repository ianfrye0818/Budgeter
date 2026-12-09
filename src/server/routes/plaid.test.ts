import { describe, expect, it } from 'vitest'

import type { Account, PlaidItem, PlaidStatus, PlaidSyncResult, RegisterEntry, RegisterView } from '@shared/types'
import { createApp } from '../app'
import { openDb } from '../db'
import { plaidItems } from '../db/schema'
import { MIGRATIONS_DIR } from '../paths'
import { readPlaidEnv } from '../plaid-config'
import { PlaidApiError, type PlaidAccount, type PlaidGateway, type PlaidSyncPage, type PlaidTransaction } from '../plaid-client'
import type { PlaidSetup } from '../services/plaid'

const KEY = 's'.repeat(40)

/** A stand-in for Plaid: pages of sync results queued per test. */
function fakeGateway() {
  const accounts: PlaidAccount[] = [
    { account_id: 'pa-chk', name: 'Checking', mask: '1234', type: 'depository', subtype: 'checking', balances: { current: 1500.25 } },
    { account_id: 'pa-cc', name: 'Visa', mask: '9876', type: 'credit', subtype: 'credit card', balances: { current: 320.1 } },
  ]
  const pages: (PlaidSyncPage | PlaidApiError)[] = []
  const calls: { cursor: string | null; token: string }[] = []
  const removed: string[] = []
  const gateway: PlaidGateway = {
    createLinkToken: async ({ accessToken }) => (accessToken ? `link-update-${accessToken}` : 'link-new'),
    exchangePublicToken: async (publicToken) => ({ accessToken: `access-${publicToken}`, itemId: `item-${publicToken}` }),
    getAccounts: async () => accounts,
    syncTransactions: async (token, cursor) => {
      calls.push({ token, cursor })
      const next = pages.shift()
      if (!next) return { added: [], modified: [], removed: [], accounts, next_cursor: cursor ?? 'c0', has_more: false }
      if (next instanceof PlaidApiError) throw next
      return next
    },
    removeItem: async (token) => void removed.push(token),
  }
  return { gateway, pages, calls, removed, accounts }
}

const txn = (id: string, amount: number, over: Partial<PlaidTransaction> = {}): PlaidTransaction => ({
  transaction_id: id,
  account_id: 'pa-chk',
  amount,
  date: '2026-12-05',
  name: 'POS DEBIT STARBUCKS',
  merchant_name: 'Starbucks',
  pending: false,
  personal_finance_category: { primary: 'FOOD_AND_DRINK', detailed: 'FOOD_AND_DRINK_COFFEE' },
  ...over,
})

const page = (over: Partial<PlaidSyncPage>): PlaidSyncPage => ({ added: [], modified: [], removed: [], accounts: [], next_cursor: 'c1', has_more: false, ...over })

function setup(plaid?: PlaidSetup) {
  const fake = fakeGateway()
  const { db } = openDb({ filename: ':memory:', migrationsFolder: MIGRATIONS_DIR, seed: false })
  const app = createApp(db, { auth: false, plaid: plaid ?? { gateway: fake.gateway, secretKey: KEY, redirectUri: null } })
  const call = async <T,>(method: string, path: string, body?: unknown) => {
    const res = await app.request(`/api${path}`, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const text = await res.text()
    return { status: res.status, body: (text ? JSON.parse(text) : undefined) as T }
  }
  return { ...fake, db, call }
}

async function linked() {
  const t = setup()
  const item = (await t.call<PlaidItem>('POST', '/plaid/exchange', { publicToken: 'pub', institutionName: 'Acme Bank' })).body
  const mapped = (
    await t.call<{ account: Account }>('POST', `/plaid/items/${item.id}/map`, {
      plaidAccountId: 'pa-chk',
      accountId: 'new',
      registerStartDate: '2026-12-01',
      openingBalanceCents: 100000,
    })
  ).body.account
  return { ...t, item, account: mapped }
}

describe('/api/plaid', () => {
  it('reports why it is off', async () => {
    const t = setup({ disabled: 'Set PLAID_CLIENT_ID' })
    expect((await t.call<PlaidStatus>('GET', '/plaid/status')).body).toEqual({ enabled: false, reason: 'Set PLAID_CLIENT_ID', items: [] })
    expect((await t.call('POST', '/plaid/link-token', {})).status).toBe(503)
  })

  it('links a bank, keeps the token encrypted, and maps accounts', async () => {
    const t = await linked()
    expect(t.item).toMatchObject({ institutionName: 'Acme Bank', status: 'ok' })
    expect(t.item.accounts.map((a) => a.plaidAccountId)).toEqual(['pa-chk', 'pa-cc'])

    const stored = t.db.select().from(plaidItems).get()!
    expect(stored.accessTokenEnc).not.toContain('access-pub')
    expect(JSON.stringify((await t.call('GET', '/plaid/status')).body)).not.toContain('access-pub')

    expect(t.account).toMatchObject({ name: 'Acme Bank Checking 1234', type: 'checking', registerStartDate: '2026-12-01', openingBalanceCents: 100000, bankBalanceCents: 150025 })
    // The card maps with defaults: starts today at the bank balance (owed = negative).
    const card = (await t.call<{ account: Account }>('POST', `/plaid/items/${t.item.id}/map`, { plaidAccountId: 'pa-cc', accountId: 'new' })).body.account
    expect(card).toMatchObject({ type: 'credit', openingBalanceCents: -32010 })

    const link = (await t.call<{ linkToken: string }>('POST', '/plaid/link-token', { itemId: t.item.id })).body
    expect(link.linkToken).toBe('link-update-access-pub')
  })

  it('syncs posted transactions into the register, skipping pending and other accounts', async () => {
    const t = await linked()
    t.pages.push(
      page({ added: [txn('t1', 4.75), txn('t2', 10, { pending: true }), txn('t3', 99, { account_id: 'pa-cc' })], has_more: true, next_cursor: 'c1' }),
      page({ added: [txn('t4', -2500, { name: 'PAYROLL', merchant_name: null, date: '2026-12-04' })], accounts: t.accounts, next_cursor: 'c2' }),
    )
    const r = (await t.call<PlaidSyncResult>('POST', '/plaid/sync', {})).body
    expect(r).toMatchObject({ created: 2, items: 1, errors: [] })
    expect(t.calls.map((c) => c.cursor)).toEqual([null, 'c1'])
    expect(t.calls[0].token).toBe('access-pub')

    const view = (await t.call<RegisterView>('GET', `/register/${t.account.id}`)).body
    expect(view.entries.map((e) => [e.payeeName, e.amountCents, e.reviewStatus])).toEqual([
      ['PAYROLL', 250000, 'new'],
      ['Starbucks', -475, 'new'],
    ])
    expect(view.balances.bankCents).toBe(150025)

    // Next sync starts from the saved cursor; bank changes and removals follow.
    t.pages.push(page({ modified: [txn('t1', 5.25)], removed: [{ transaction_id: 't4', account_id: 'pa-chk' }], next_cursor: 'c3' }))
    const r2 = (await t.call<PlaidSyncResult>('POST', '/plaid/sync', {})).body
    expect(r2).toMatchObject({ updated: 1, removed: 1 })
    expect(t.calls.at(-1)?.cursor).toBe('c2')
    const after = (await t.call<RegisterView>('GET', `/register/${t.account.id}`)).body.entries
    expect(after).toEqual([expect.objectContaining({ payeeName: 'Starbucks', amountCents: -525 })])
  })

  it('matches downloads to entries typed in first', async () => {
    const t = await linked()
    const typed = (await t.call<RegisterEntry>('POST', `/register/${t.account.id}/entries`, { date: '2026-12-04', payeeName: 'Coffee', amountCents: -475 })).body
    t.pages.push(page({ added: [txn('t1', 4.75)] }))
    expect((await t.call<PlaidSyncResult>('POST', '/plaid/sync', {})).body).toMatchObject({ matched: 1, created: 0 })
    const entry = (await t.call<RegisterView>('GET', `/register/${t.account.id}`)).body.entries[0]
    expect(entry).toMatchObject({ id: typed.id, reviewStatus: 'matched', payeeName: 'Coffee' })
  })

  it('restarts paging when Plaid changes mid-sync, and flags banks that need signing in again', async () => {
    const t = await linked()
    t.pages.push(
      page({ added: [txn('t1', 1)], has_more: true, next_cursor: 'c1' }),
      new PlaidApiError('changed', 'TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION'),
      page({ added: [txn('t1', 1), txn('t2', 2)], next_cursor: 'c2' }),
    )
    expect((await t.call<PlaidSyncResult>('POST', '/plaid/sync', {})).body).toMatchObject({ created: 2, duplicates: 0 })

    t.pages.push(new PlaidApiError('Sign in again', 'ITEM_LOGIN_REQUIRED'))
    const r = (await t.call<PlaidSyncResult>('POST', '/plaid/sync', {})).body
    expect(r.errors).toEqual(['Acme Bank: Sign in again'])
    const status = (await t.call<PlaidStatus>('GET', '/plaid/status')).body
    expect(status.items[0]).toMatchObject({ status: 'login_required', lastError: 'Sign in again' })
    // The cursor didn't move past what was applied.
    expect(t.db.select().from(plaidItems).get()?.cursor).toBe('c2')
  })

  it('a different secret key means linking again, not a crash', async () => {
    const t = await linked()
    const { db } = t
    const other = createApp(db, { auth: false, plaid: { gateway: t.gateway, secretKey: 'x'.repeat(40), redirectUri: null } })
    const res = await other.request('/api/plaid/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
    const body = (await res.json()) as PlaidSyncResult
    expect(body.errors[0]).toMatch('linked again')
    expect(db.select().from(plaidItems).get()?.status).toBe('login_required')
  })

  it('removes a connection at Plaid and keeps the register', async () => {
    const t = await linked()
    t.pages.push(page({ added: [txn('t1', 4.75)] }))
    await t.call('POST', '/plaid/sync', {})
    expect((await t.call('DELETE', `/plaid/items/${t.item.id}`)).status).toBe(204)
    expect(t.removed).toEqual(['access-pub'])
    expect((await t.call<PlaidStatus>('GET', '/plaid/status')).body.items).toEqual([])
    const view = (await t.call<RegisterView>('GET', `/register/${t.account.id}`)).body
    expect(view.account.plaidItemId).toBeNull()
    expect(view.entries).toHaveLength(1)
  })
})

describe('readPlaidEnv', () => {
  const base = { PLAID_CLIENT_ID: 'id', PLAID_SECRET: 'secret', BUDGET_SECRET_KEY: KEY }
  it('needs credentials and a long secret key', () => {
    expect(readPlaidEnv({})).toMatchObject({ ok: false })
    expect(readPlaidEnv({ ...base, BUDGET_SECRET_KEY: 'short' })).toMatchObject({ ok: false, reason: expect.stringMatching('BUDGET_SECRET_KEY') })
    expect(readPlaidEnv(base)).toMatchObject({ ok: true, plaidEnv: 'production', syncHours: 6, redirectUri: null })
  })
  it('requires https redirects in production', () => {
    expect(readPlaidEnv({ ...base, PLAID_REDIRECT_URI: 'http://budgeter.local/plaid/oauth' })).toMatchObject({ ok: false })
    expect(readPlaidEnv({ ...base, PLAID_ENV: 'sandbox', PLAID_REDIRECT_URI: 'http://localhost:5173/plaid/oauth' })).toMatchObject({ ok: true })
  })
})
