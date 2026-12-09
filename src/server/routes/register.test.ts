import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'

import type { Account, Category, IncomeSource, MonthPlan, Payee, RegisterEntry, RegisterView, ReviewList, Transaction } from '@shared/types'
import { transactions } from '../db/schema'
import { ingestTransactions, modifyTransactions, removeTransactions } from '../services/ingest'
import { createTestApp } from '../test-utils'

async function setup({ month = true } = {}) {
  const t = createTestApp()
  const jamie = (await t.post<IncomeSource>('/income-sources', { name: 'Jamie', amountCents: 90000, frequency: 'weekly', anchorDate: '2026-11-06' })).body
  const checking = (await t.post<Account>('/accounts', { name: 'Checking', openingBalanceCents: 100000 })).body
  const card = (await t.post<Account>('/accounts', { name: 'Card', type: 'credit' })).body
  const cat = (await t.post<Category>('/categories', { name: 'Food' })).body
  const groceries = (await t.post<Payee>('/payees', { categoryId: cat.id, name: 'Groceries' })).body
  const dining = (await t.post<Payee>('/payees', { categoryId: cat.id, name: 'Dining' })).body
  if (month) await t.post('/months/2026-11', {})
  const ingest = (accountId: number, rows: Parameters<typeof ingestTransactions>[3], source: 'plaid' | 'ofx' = 'ofx') =>
    t.db.transaction((tx) => ingestTransactions(tx, accountId, source, rows))
  const postings = () => t.db.select().from(transactions).all()
  return { t, jamie, checking, card, groceries, dining, ingest, postings }
}

const dl = (externalId: string, date: string, amountCents: number, name = 'Store', extra = {}) => ({ externalId, date, amountCents, name, ...extra })

describe('/api/register entries', () => {
  it('adds a manual entry with a running balance and a budget posting', async () => {
    const { t, checking, groceries, postings } = await setup()
    const res = await t.post<RegisterEntry>(`/register/${checking.id}/entries`, {
      date: '2026-11-15',
      payeeName: 'Costco',
      amountCents: -12345,
      splits: [{ amountCents: -12345, kind: 'budget', payeeId: groceries.id }],
    })
    expect(res.status).toBe(201)
    expect(res.body).toMatchObject({ reviewStatus: 'manual', cleared: 'uncleared', payeeName: 'Costco' })

    const view = (await t.get<RegisterView>(`/register/${checking.id}`)).body
    expect(view.entries[0].runningBalanceCents).toBe(100000 - 12345)
    expect(view.balances).toMatchObject({ registerCents: 87655, clearedCents: 100000 })

    expect(postings()).toEqual([expect.objectContaining({ payeeId: groceries.id, amountCents: 12345, source: 'register', date: '2026-11-15' })])
    const plan = (await t.get<MonthPlan>('/months/2026-11/plan')).body
    expect(plan.allocations.find((a) => a.payeeId === groceries.id)).toMatchObject({ txnCents: 12345, txnCount: 1 })
  })

  it('defaults to one uncategorized line and rejects lines that don’t add up', async () => {
    const { t, checking, groceries, postings } = await setup()
    const e = (await t.post<RegisterEntry>(`/register/${checking.id}/entries`, { date: '2026-11-15', amountCents: -500 })).body
    expect(e.splits).toEqual([expect.objectContaining({ kind: 'uncategorized', amountCents: -500 })])
    expect(postings()).toEqual([])

    const bad = await t.post(`/register/${checking.id}/entries`, {
      date: '2026-11-15',
      amountCents: -500,
      splits: [{ amountCents: -400, kind: 'budget', payeeId: groceries.id }],
    })
    expect(bad.status).toBe(400)
  })

  it('splits across budget lines and keeps postings in step with edits and deletes', async () => {
    const { t, checking, groceries, dining, postings } = await setup()
    const e = (
      await t.post<RegisterEntry>(`/register/${checking.id}/entries`, {
        date: '2026-11-15',
        amountCents: -10000,
        splits: [
          { amountCents: -7000, kind: 'budget', payeeId: groceries.id },
          { amountCents: -3000, kind: 'budget', payeeId: dining.id },
        ],
      })
    ).body
    expect(postings().map((p) => p.amountCents).sort()).toEqual([3000, 7000])

    // Changing the amount of a split entry without new lines is refused.
    expect((await t.patch(`/register/entries/${e.id}`, { amountCents: -9000 })).status).toBe(400)

    await t.patch(`/register/entries/${e.id}`, { date: '2026-11-21', amountCents: -9000, splits: [{ amountCents: -9000, kind: 'budget', payeeId: dining.id }] })
    expect(postings()).toEqual([expect.objectContaining({ payeeId: dining.id, amountCents: 9000, date: '2026-11-21' })])

    expect((await t.delete(`/register/entries/${e.id}`)).status).toBe(204)
    expect(postings()).toEqual([])
  })

  it('posts entries in a month once that month is started', async () => {
    const { t, checking, groceries, postings } = await setup({ month: false })
    await t.post(`/register/${checking.id}/entries`, {
      date: '2026-11-15',
      amountCents: -2500,
      splits: [{ amountCents: -2500, kind: 'budget', payeeId: groceries.id }],
    })
    expect(postings()).toEqual([])
    await t.post('/months/2026-11', {})
    const plan = (await t.get<MonthPlan>('/months/2026-11/plan')).body
    expect(plan.allocations.find((a) => a.payeeId === groceries.id)).toMatchObject({ txnCents: 2500 })
    expect((await t.get<Transaction[]>('/transactions?month=2026-11')).body).toHaveLength(1)
  })

  it('sets pay received from income lines on the nearest payday', async () => {
    const { t, checking, jamie } = await setup()
    const e = (
      await t.post<RegisterEntry>(`/register/${checking.id}/entries`, {
        date: '2026-11-12',
        payeeName: 'ACME PAYROLL',
        amountCents: 88000,
        splits: [{ amountCents: 88000, kind: 'income', incomeSourceId: jamie.id }],
      })
    ).body
    let plan = (await t.get<MonthPlan>('/months/2026-11/plan')).body
    const p13 = plan.paydays.find((p) => p.date === '2026-11-13')!
    expect(p13.income.find((i) => i.incomeSourceId === jamie.id)?.actualCents).toBe(88000)

    await t.delete(`/register/entries/${e.id}`)
    plan = (await t.get<MonthPlan>('/months/2026-11/plan')).body
    expect(plan.paydays.find((p) => p.date === '2026-11-13')!.income.find((i) => i.incomeSourceId === jamie.id)?.actualCents).toBeNull()
  })
})

describe('transfers', () => {
  it('creates the other side, keeps it in step, and removes it with the entry', async () => {
    const { t, checking, card } = await setup()
    const pay = (
      await t.post<RegisterEntry>(`/register/${checking.id}/entries`, {
        date: '2026-11-20',
        payeeName: 'Card payment',
        amountCents: -50000,
        splits: [{ amountCents: -50000, kind: 'transfer', transferAccountId: card.id }],
      })
    ).body
    let cardView = (await t.get<RegisterView>(`/register/${card.id}`)).body
    expect(cardView.entries).toEqual([
      expect.objectContaining({ amountCents: 50000, transferEntryId: pay.id, reviewStatus: 'manual', splits: [expect.objectContaining({ kind: 'transfer', transferAccountId: checking.id })] }),
    ])

    await t.patch(`/register/entries/${pay.id}`, { amountCents: -45000 })
    cardView = (await t.get<RegisterView>(`/register/${card.id}`)).body
    expect(cardView.entries[0].amountCents).toBe(45000)

    await t.delete(`/register/entries/${pay.id}`)
    expect((await t.get<RegisterView>(`/register/${card.id}`)).body.entries).toEqual([])
  })

  it('pairs with an existing opposite entry in the other account', async () => {
    const { t, checking, card, ingest } = await setup()
    ingest(card.id, [dl('c1', '2026-11-21', 50000, 'PAYMENT THANK YOU')])
    const pay = (
      await t.post<RegisterEntry>(`/register/${checking.id}/entries`, {
        date: '2026-11-20',
        amountCents: -50000,
        splits: [{ amountCents: -50000, kind: 'transfer', transferAccountId: card.id }],
      })
    ).body
    const cardEntries = (await t.get<RegisterView>(`/register/${card.id}`)).body.entries
    expect(cardEntries).toHaveLength(1)
    expect(cardEntries[0]).toMatchObject({ transferEntryId: pay.id, reviewStatus: 'new', splits: [expect.objectContaining({ kind: 'transfer' })] })
  })
})

describe('downloads', () => {
  it('matches a typed-in entry by amount and date, else adds a new one', async () => {
    const { t, checking, groceries, ingest } = await setup()
    const typed = (
      await t.post<RegisterEntry>(`/register/${checking.id}/entries`, {
        date: '2026-11-14',
        payeeName: 'Costco',
        amountCents: -4250,
        splits: [{ amountCents: -4250, kind: 'budget', payeeId: groceries.id }],
      })
    ).body
    const r = ingest(checking.id, [dl('a', '2026-11-16', -4250, 'COSTCO #123'), dl('b', '2026-11-16', -999, 'NETFLIX')])
    expect(r).toMatchObject({ matched: 1, created: 1 })

    const view = (await t.get<RegisterView>(`/register/${checking.id}`)).body
    const matched = view.entries.find((e) => e.id === typed.id)!
    expect(matched).toMatchObject({ reviewStatus: 'matched', cleared: 'cleared', payeeName: 'Costco', download: expect.objectContaining({ name: 'COSTCO #123' }) })
    expect(view.entries.find((e) => e.id !== typed.id)).toMatchObject({ reviewStatus: 'new', cleared: 'cleared', payeeName: 'NETFLIX' })

    // Same file again: nothing new.
    expect(ingest(checking.id, [dl('a', '2026-11-16', -4250), dl('b', '2026-11-16', -999)])).toMatchObject({ duplicates: 2, created: 0, matched: 0 })

    const review = (await t.get<ReviewList>('/register/review')).body
    expect(review.counts).toMatchObject({ manual: 0, matched: 1, new: 1 })
    await t.post('/register/accept', { ids: review.entries.map((e) => e.id) })
    expect((await t.get<ReviewList>('/register/review')).body.entries).toEqual([])
  })

  it('ignores downloads before the register start date', async () => {
    const { t, checking, ingest } = await setup()
    await t.patch(`/accounts/${checking.id}`, { registerStartDate: '2026-11-10' })
    expect(ingest(checking.id, [dl('a', '2026-11-09', -100), dl('b', '2026-11-10', -100)])).toMatchObject({ beforeStart: 1, created: 1 })
  })

  it('categorizes new downloads with bank rules and can apply a new rule to waiting entries', async () => {
    const { t, checking, groceries, ingest, postings } = await setup()
    ingest(checking.id, [dl('a', '2026-11-16', -999, 'NETFLIX.COM', { merchantName: 'Netflix' })])
    const res = await t.post<{ applied: number }>('/register/rules?apply=1', { label: 'Netflix', target: 'payee', targetId: groceries.id })
    expect(res.body.applied).toBe(1)
    expect(postings()).toEqual([expect.objectContaining({ payeeId: groceries.id, amountCents: 999 })])

    ingest(checking.id, [dl('b', '2026-11-20', -999, 'NETFLIX.COM', { merchantName: 'Netflix' })])
    expect(postings()).toHaveLength(2)
  })

  it('unmatches and matches by hand', async () => {
    const { t, checking, ingest } = await setup()
    const typed = (await t.post<RegisterEntry>(`/register/${checking.id}/entries`, { date: '2026-11-14', amountCents: -4250 })).body
    ingest(checking.id, [dl('a', '2026-11-16', -4250, 'COSTCO')])

    const un = (await t.post<{ manualId: number; newId: number }>(`/register/entries/${typed.id}/unmatch`)).body
    let view = (await t.get<RegisterView>(`/register/${checking.id}`)).body
    expect(view.entries.find((e) => e.id === typed.id)).toMatchObject({ reviewStatus: 'manual', cleared: 'uncleared', download: null })
    expect(view.entries.find((e) => e.id === un.newId)).toMatchObject({ reviewStatus: 'new', download: expect.objectContaining({ name: 'COSTCO' }) })

    const candidates = (await t.get<{ id: number }[]>(`/register/entries/${un.newId}/candidates`)).body
    expect(candidates.map((c) => c.id)).toEqual([typed.id])
    await t.post(`/register/entries/${un.newId}/match`, { targetEntryId: typed.id })
    view = (await t.get<RegisterView>(`/register/${checking.id}`)).body
    expect(view.entries).toEqual([expect.objectContaining({ id: typed.id, reviewStatus: 'matched' })])
  })

  it('follows bank changes and removals depending on review state', async () => {
    const { t, checking, ingest } = await setup()
    const typed = (await t.post<RegisterEntry>(`/register/${checking.id}/entries`, { date: '2026-11-14', amountCents: -100 })).body
    ingest(checking.id, [dl('m', '2026-11-14', -100), dl('n', '2026-11-15', -200), dl('r', '2026-11-16', -300)], 'plaid')
    const all = (await t.get<RegisterView>(`/register/${checking.id}`)).body.entries
    const reviewed = all.find((e) => e.amountCents === -300)!
    await t.post(`/register/entries/${reviewed.id}/accept`)

    t.db.transaction((tx) => modifyTransactions(tx, 'plaid', [{ ...dl('n', '2026-11-15', -250, 'Store 2'), accountId: checking.id }]))
    expect((await t.get<RegisterView>(`/register/${checking.id}`)).body.entries.find((e) => e.download?.name === 'Store 2')).toMatchObject({ amountCents: -250 })

    t.db.transaction((tx) => removeTransactions(tx, 'plaid', ['m', 'n', 'r']))
    const after = (await t.get<RegisterView>(`/register/${checking.id}`)).body.entries
    expect(after).toHaveLength(2)
    expect(after.find((e) => e.id === typed.id)).toMatchObject({ reviewStatus: 'manual', cleared: 'uncleared', download: null })
    expect(after.find((e) => e.id === reviewed.id)).toMatchObject({ bankRemoved: true })
  })
})

describe('reconcile', () => {
  it('marks checked entries reconciled only when they balance', async () => {
    const { t, checking } = await setup()
    const a = (await t.post<RegisterEntry>(`/register/${checking.id}/entries`, { date: '2026-11-10', amountCents: -1000, cleared: 'cleared' })).body
    const b = (await t.post<RegisterEntry>(`/register/${checking.id}/entries`, { date: '2026-11-11', amountCents: -2000 })).body
    const off = await t.post<{ difference: number }>(`/register/${checking.id}/reconcile`, { statementDate: '2026-11-30', statementBalanceCents: 97000, entryIds: [a.id] })
    expect(off).toMatchObject({ status: 400, body: { difference: -2000 } })

    const ok = await t.post(`/register/${checking.id}/reconcile`, { statementDate: '2026-11-30', statementBalanceCents: 97000, entryIds: [a.id, b.id] })
    expect(ok.status).toBe(200)
    expect((await t.get<RegisterView>(`/register/${checking.id}`)).body.balances.reconciledCents).toBe(97000)
  })
})

it('leaves legacy budget transactions alone', async () => {
  const { t, groceries, postings } = await setup()
  await t.post('/transactions', { date: '2026-11-15', payeeId: groceries.id, amountCents: 100 })
  expect(postings()).toEqual([expect.objectContaining({ splitId: null })])
  expect(t.db.select().from(transactions).where(eq(transactions.source, 'register')).all()).toEqual([])
})

it('remembers payees with their last category for QuickFill', async () => {
  const { t, checking, groceries } = await setup()
  await t.post(`/register/${checking.id}/entries`, { date: '2026-11-01', payeeName: 'Costco', amountCents: -100 })
  await t.post(`/register/${checking.id}/entries`, {
    date: '2026-11-08',
    payeeName: 'costco',
    amountCents: -4200,
    splits: [{ amountCents: -4200, kind: 'budget', payeeId: groceries.id }],
  })
  const payees = (await t.get<{ name: string; amountCents: number; split: unknown }[]>('/register/payees')).body
  expect(payees).toEqual([{ name: 'costco', amountCents: -4200, split: { kind: 'budget', payeeId: groceries.id, incomeSourceId: null, transferAccountId: null } }])
})
