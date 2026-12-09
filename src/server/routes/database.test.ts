import Database from 'better-sqlite3'
import { describe, expect, it } from 'vitest'

import type { DatabaseResetResult, DatabaseRestorePreview, DatabaseSummary } from '@shared/types'
import {
  accounts,
  allocations,
  categories,
  debts,
  debtSnapshots,
  importFiles,
  importRules,
  incomeSources,
  months,
  paydayIncome,
  paydays,
  payees,
  plaidItems,
  registerEntries,
  sessions,
  settings,
  transactions,
  users,
} from '../db/schema'
import { DEFAULT_CATEGORIES } from '../db/seed'
import { createTestApp } from '../test-utils'

/** Populate a test DB with realistic data across every budget table. */
async function populateBudget(t: ReturnType<typeof createTestApp>) {
  const { body: checking } = await t.post<{ id: number }>('/accounts', { name: 'Checking', type: 'checking' })
  const { body: card } = await t.post<{ id: number }>('/accounts', { name: 'Visa', type: 'credit' })
  const { body: cat } = await t.post<{ id: number }>('/categories', { name: 'Housing' })
  const { body: rent } = await t.post<{ id: number }>('/payees', {
    categoryId: cat.id,
    name: 'Rent',
    defaultAccountId: checking.id,
    defaultAmountCents: 150000,
  })
  const { body: groceries } = await t.post<{ id: number }>('/payees', {
    categoryId: cat.id,
    name: 'Groceries',
    defaultAccountId: card.id,
    defaultAmountCents: 30000,
    isFund: true,
    fundOpeningCents: 25000,
    fundOpeningDate: '2026-01-01',
  })
  const { body: paycheck } = await t.post<{ id: number }>('/income-sources', {
    name: 'Main Paycheck',
    amountCents: 200000,
    frequency: 'weekly',
    anchorDate: '2026-01-02',
  })

  await t.post('/months/2026-01', { fill: 'defaults' })
  await t.post('/months/2026-02', { fill: 'defaults' })
  await t.post('/transactions', {
    date: '2026-01-05',
    payeeId: groceries.id,
    amountCents: 12345,
    memo: 'Weekly shop',
  })
  await t.post('/debts', {
    name: 'Car Loan',
    minPaymentCents: 35000,
    payeeId: rent.id,
    balanceCents: 1200000,
    balanceDate: '2026-01-01',
  })
  await t.put('/settings/snowball.extraCents', { value: '25000' })
  await t.put('/settings/quicken.fallbackPayeeId', { value: String(groceries.id) })

  t.db
    .insert(importRules)
    .values([
      { source: 'quicken', kind: 'category', key: 'foodgroceries', label: 'Food:Groceries', target: 'payee', targetId: groceries.id },
      { source: 'quicken', kind: 'category', key: 'incomesalary', label: 'Income:Salary', target: 'income', targetId: paycheck.id },
      { source: 'quicken', kind: 'category', key: 'transfer', label: 'Transfer', target: 'ignore', targetId: null },
    ])
    .run()

  t.db
    .insert(importFiles)
    .values({
      source: 'quicken',
      fileName: 'jan-2026.csv',
      csv: 'Date,Category,Amount\n01/05/2026,Food:Groceries,-123.45',
      dateFrom: '2026-01-05',
      dateTo: '2026-01-05',
      rowCount: 1,
      transactionCount: 1,
    })
    .run()

  // A register transfer (two linked entries) and a bank connection.
  await t.post(`/register/${checking.id}/entries`, {
    date: '2026-01-10',
    payeeName: 'Card payment',
    amountCents: -5000,
    splits: [{ amountCents: -5000, kind: 'transfer', transferAccountId: card.id }],
  })
  t.db.insert(plaidItems).values({ itemId: 'item-1', accessTokenEnc: 'enc', cursor: 'cursor-1' }).run()

  return { checking, card, cat, rent, groceries, paycheck }
}

describe('/api/database', () => {
  it('returns accurate table counts from GET /summary', async () => {
    const t = createTestApp()
    await populateBudget(t)

    const { status, body } = await t.get<DatabaseSummary>('/database/summary')
    expect(status).toBe(200)
    expect(body.accounts).toBe(2)
    expect(body.categories).toBe(1)
    expect(body.payees).toBe(2)
    expect(body.incomeSources).toBe(1)
    expect(body.months).toBe(2)
    expect(body.paydays).toBeGreaterThan(0)
    expect(body.allocations).toBeGreaterThan(0)
    expect(body.transactions).toBe(1)
    expect(body.debts).toBe(1)
    expect(body.debtSnapshots).toBe(1)
    expect(body.importRules).toBe(3)
    expect(body.importFiles).toBe(1)
  })

  it('resets budget history while keeping accounts, payees, income, and import rules', async () => {
    const t = createTestApp({ auth: true })
    await t.post('/auth/setup', { username: 'ian', password: 'password123' })
    const { checking } = await populateBudget(t)

    const { status, body } = await t.post<DatabaseResetResult>('/database/reset', {
      keepAccounts: true,
      keepPayees: true,
      keepIncome: true,
      keepImportRules: true,
    })
    expect(status).toBe(200)
    expect(body.summary).toEqual({
      accounts: 2,
      categories: 1,
      payees: 2,
      incomeSources: 1,
      months: 0,
      paydays: 0,
      allocations: 0,
      transactions: 0,
      debts: 0,
      debtSnapshots: 0,
      importRules: 3,
      importFiles: 0,
      registerEntries: 0,
      downloadedTransactions: 0,
      plaidItems: 1,
    })
    // Bank connections stay, but sync starts over into the empty registers.
    expect(t.db.select().from(plaidItems).all()[0]?.cursor).toBeNull()

    // Default account references on payees remain intact.
    const payeeRows = t.db.select().from(payees).all()
    expect(payeeRows.find((p) => p.name === 'Rent')?.defaultAccountId).toBe(checking.id)

    // Snowball extra was cleared, fallback payee was kept.
    const settingRows = Object.fromEntries(t.db.select().from(settings).all().map((s) => [s.key, s.value]))
    expect(settingRows['snowball.extraCents']).toBeUndefined()
    expect(settingRows['quicken.fallbackPayeeId']).toBeDefined()

    // Auth user and active session were NOT touched.
    expect(t.db.select().from(users).all()).toHaveLength(1)
    expect(t.db.select().from(sessions).all()).toHaveLength(1)
    expect((await t.get('/accounts')).status).toBe(200)
  })

  it('handles selective keep combinations without dangling references', async () => {
    const t = createTestApp()
    await populateBudget(t)

    // Keep payees + import rules, but clear accounts & income.
    const { status, body } = await t.post<DatabaseResetResult>('/database/reset', {
      keepAccounts: false,
      keepPayees: true,
      keepIncome: false,
      keepImportRules: true,
    })
    expect(status).toBe(200)
    expect(body.summary.accounts).toBe(0)
    expect(body.summary.payees).toBe(2)
    expect(body.summary.categories).toBe(1)
    expect(body.summary.incomeSources).toBe(0)
    // Only the income rule was pruned; payee + ignore rules remain.
    expect(body.summary.importRules).toBe(2)

    const payeeRows = t.db.select().from(payees).all()
    expect(payeeRows.every((p) => p.defaultAccountId === null)).toBe(true)

    const ruleTargets = t.db.select().from(importRules).all().map((r) => r.target)
    expect(ruleTargets.sort()).toEqual(['ignore', 'payee'])
  })

  it('clears everything and re-seeds starter categories while keeping auth', async () => {
    const t = createTestApp({ auth: true })
    await t.post('/auth/setup', { username: 'ian', password: 'password123' })
    await populateBudget(t)

    const { status, body } = await t.post<DatabaseResetResult>('/database/reset', {
      keepAccounts: false,
      keepPayees: false,
      keepIncome: false,
      keepImportRules: false,
    })
    expect(status).toBe(200)
    expect(body.summary).toEqual({
      accounts: 0,
      categories: DEFAULT_CATEGORIES.length,
      payees: 0,
      incomeSources: 0,
      months: 0,
      paydays: 0,
      allocations: 0,
      transactions: 0,
      debts: 0,
      debtSnapshots: 0,
      importRules: 0,
      importFiles: 0,
      registerEntries: 0,
      downloadedTransactions: 0,
      plaidItems: 1,
    })
    expect(t.db.select().from(settings).all()).toHaveLength(0)
    expect(t.db.select().from(users).all()).toHaveLength(1)
    expect(t.db.select().from(sessions).all()).toHaveLength(1)
  })

  it('exports a standalone SQLite backup without active sessions and restores it into another database', async () => {
    // Source device (with auth enabled and an active session)
    const src = createTestApp({ auth: true })
    await src.post('/auth/setup', { username: 'source-user', password: 'password123' })
    await populateBudget(src)

    const exportRes = await src.app.request('/api/database/export', {
      headers: { Cookie: src.getCookie()! },
    })
    expect(exportRes.status).toBe(200)
    expect(exportRes.headers.get('content-type')).toBe('application/vnd.sqlite3')
    expect(exportRes.headers.get('content-disposition')).toMatch(/^attachment; filename="budgeter-backup-\d{4}-\d{2}-\d{2}\.db"$/)
    expect(exportRes.headers.get('cache-control')).toBe('no-store')

    const backupBytes = Buffer.from(await exportRes.arrayBuffer())
    // Pure standalone SQLite header (journal_mode = DELETE -> header bytes 18,19 = 1,1).
    expect(backupBytes[18]).toBe(1)
    expect(backupBytes[19]).toBe(1)

    // Verify exported DB directly with better-sqlite3 and confirm sessions were stripped.
    const inspected = new Database(backupBytes)
    try {
      expect(inspected.prepare('SELECT count(*) as n FROM transactions').get()).toEqual({ n: 1 })
      expect(inspected.prepare('SELECT count(*) as n FROM sessions').get()).toEqual({ n: 0 })
      expect(inspected.prepare('SELECT count(*) as n FROM users').get()).toEqual({ n: 1 })
    } finally {
      inspected.close()
    }

    // Target device (different user account + different existing data)
    const dst = createTestApp({ auth: true })
    await dst.post('/auth/setup', { username: 'target-user', password: 'targetpass123' })
    await dst.post('/accounts', { name: 'Old Target Account', type: 'cash' })

    // Preview backup first
    const previewRes = await dst.app.request('/api/database/restore/preview', {
      method: 'POST',
      headers: { Cookie: dst.getCookie()! },
      body: backupBytes,
    })
    expect(previewRes.status).toBe(200)
    const preview = (await previewRes.json()) as DatabaseRestorePreview
    expect(preview.firstMonth).toBe('2026-01')
    expect(preview.lastMonth).toBe('2026-02')
    expect(preview.summary.accounts).toBe(2)
    expect(preview.summary.transactions).toBe(1)
    expect(preview.summary.debts).toBe(1)

    // Target DB was NOT mutated by preview.
    expect(dst.db.select().from(accounts).all().map((a) => a.name)).toEqual(['Old Target Account'])

    // Apply restore
    const restoreRes = await dst.app.request('/api/database/restore', {
      method: 'POST',
      headers: { Cookie: dst.getCookie()! },
      body: backupBytes,
    })
    expect(restoreRes.status).toBe(200)
    const restored = (await restoreRes.json()) as DatabaseResetResult
    expect(restored.summary.accounts).toBe(2)
    expect(restored.summary.payees).toBe(2)
    expect(restored.summary.months).toBe(2)
    expect(restored.summary.transactions).toBe(1)
    expect(restored.summary.debts).toBe(1)
    expect(restored.summary.importRules).toBe(3)
    expect(restored.summary.importFiles).toBe(1)
    expect(restored.summary.plaidItems).toBe(1)
    const entries = dst.db.select().from(registerEntries).all()
    expect(entries).toHaveLength(2)
    expect(entries[0].transferEntryId).toBe(entries[1].id)
    expect(entries[1].transferEntryId).toBe(entries[0].id)

    // Verify all tables transferred faithfully.
    expect(dst.db.select().from(accounts).all().map((a) => a.name).sort()).toEqual(['Checking', 'Visa'])
    expect(dst.db.select().from(months).all().map((m) => m.id).sort()).toEqual(['2026-01', '2026-02'])
    expect(dst.db.select().from(transactions).all()[0]?.memo).toBe('Weekly shop')
    expect(dst.db.select().from(debts).all()[0]?.name).toBe('Car Loan')
    expect(dst.db.select().from(debtSnapshots).all()[0]?.balanceCents).toBe(1200000)
    expect(dst.db.select().from(paydayIncome).all().length).toBeGreaterThan(0)
    expect(dst.db.select().from(allocations).all().length).toBeGreaterThan(0)
    expect(dst.db.select().from(paydays).all().length).toBeGreaterThan(0)
    expect(dst.db.select().from(categories).all()[0]?.name).toBe('Housing')
    expect(dst.db.select().from(incomeSources).all()[0]?.name).toBe('Main Paycheck')

    // Target device's login account and session were preserved!
    expect(dst.db.select().from(users).all().map((u) => u.username)).toEqual(['target-user'])
    const me = await dst.get<{ authenticated: boolean; user: { username: string } }>('/auth/status')
    expect(me.body.authenticated).toBe(true)
    expect(me.body.user.username).toBe('target-user')
  })

  it('rejects empty, non-SQLite, and non-Budgeter files on restore without modifying data', async () => {
    const t = createTestApp()
    await t.post('/accounts', { name: 'Keep Me', type: 'checking' })

    // Empty body
    const emptyRes = await t.app.request('/api/database/restore/preview', { method: 'POST', body: new Uint8Array() })
    expect(emptyRes.status).toBe(400)

    // Plain text
    const textRes = await t.app.request('/api/database/restore', { method: 'POST', body: 'not a database' })
    expect(textRes.status).toBe(400)

    // Valid SQLite file, but not a Budgeter database
    const foreign = new Database(':memory:')
    foreign.exec('CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT);')
    const foreignBytes = foreign.serialize()
    foreign.close()

    const foreignRes = await t.app.request('/api/database/restore', { method: 'POST', body: foreignBytes })
    expect(foreignRes.status).toBe(400)
    expect(((await foreignRes.json()) as { error?: string }).error).toMatch(/Budgeter/i)

    // Original data untouched
    expect(t.db.select().from(accounts).all().map((a) => a.name)).toEqual(['Keep Me'])
  })

  it('requires authentication for all /api/database endpoints when auth is enabled', async () => {
    const t = createTestApp({ auth: true })
    expect((await t.app.request('/api/database/summary')).status).toBe(401)
    expect((await t.app.request('/api/database/export')).status).toBe(401)
    expect((await t.app.request('/api/database/restore/preview', { method: 'POST', body: 'x' })).status).toBe(401)
    expect((await t.app.request('/api/database/restore', { method: 'POST', body: 'x' })).status).toBe(401)
    expect(
      (
        await t.app.request('/api/database/reset', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        })
      ).status,
    ).toBe(401)
  })
})
