import { and, eq } from 'drizzle-orm'
import { Hono } from 'hono'

import { isValidISODate } from '@shared/dates'
import { bankRule, entryCreate, entryIds, entryUpdate, matchRequest, reconcileRequest } from '@shared/schemas'
import type { DB } from '../db'
import { importRules } from '../db/schema'
import { listBankRules, matchCandidates, matchEntry, saveBankRule, unmatchEntry } from '../services/ingest'
import {
  acceptEntries,
  createEntry,
  deleteEntry,
  getEntry,
  memorizedPayees,
  reconcileAccount,
  registerView,
  reviewList,
  updateEntry,
} from '../services/register'
import { badRequest, body, idParam, notFound } from './helpers'

/** /api/register — account registers, review and reconcile. */
export function registerRoutes(db: DB) {
  const r = new Hono()

  // Payee names used before, for autocomplete and QuickFill.
  r.get('/payees', (c) => c.json(memorizedPayees(db)))

  // Everything waiting for review, across accounts.
  r.get('/review', (c) => c.json(reviewList(db)))

  // Remembered "categorize this bank payee as ..." rules.
  r.get('/rules', (c) => c.json(listBankRules(db)))
  r.post('/rules', async (c) => {
    const input = await body(c, bankRule)
    const apply = c.req.query('apply') === '1'
    return c.json(db.transaction((tx) => saveBankRule(tx, input, apply)), 201)
  })
  r.delete('/rules/:id', (c) => {
    const row = db
      .delete(importRules)
      .where(and(eq(importRules.id, idParam(c)), eq(importRules.source, 'bank')))
      .returning()
      .get()
    return row ? c.body(null, 204) : notFound('Rule')
  })

  r.post('/accept', async (c) => {
    const { ids } = await body(c, entryIds)
    return c.json({ accepted: db.transaction((tx) => acceptEntries(tx, ids)) })
  })

  r.patch('/entries/:id', async (c) => {
    const id = idParam(c)
    const input = await body(c, entryUpdate)
    db.transaction((tx) => updateEntry(tx, id, input))
    return c.json(getEntry(db, id))
  })

  r.delete('/entries/:id', (c) => {
    const id = idParam(c)
    db.transaction((tx) => deleteEntry(tx, id))
    return c.body(null, 204)
  })

  r.post('/entries/:id/accept', (c) => {
    const id = idParam(c)
    if (!getEntry(db, id)) notFound('Entry')
    acceptEntries(db, [id])
    return c.json(getEntry(db, id))
  })

  r.post('/entries/:id/unmatch', (c) => c.json(unmatchEntry(db, idParam(c))))

  r.get('/entries/:id/candidates', (c) => c.json(matchCandidates(db, idParam(c))))

  r.post('/entries/:id/match', async (c) => {
    const { targetEntryId } = await body(c, matchRequest)
    const id = matchEntry(db, idParam(c), targetEntryId)
    return c.json(getEntry(db, id))
  })

  // One account's register: ?from=2026-11-01&to=2026-11-30 limits the rows shown.
  r.get('/:accountId', (c) => {
    const { from, to } = c.req.query()
    if ((from && !isValidISODate(from)) || (to && !isValidISODate(to))) badRequest('from/to must look like 2026-11-30')
    return c.json(registerView(db, idParam(c, 'accountId'), { from, to }))
  })

  r.post('/:accountId/entries', async (c) => {
    const accountId = idParam(c, 'accountId')
    const input = await body(c, entryCreate)
    const id = db.transaction((tx) => createEntry(tx, accountId, input))
    return c.json(getEntry(db, id), 201)
  })

  r.post('/:accountId/reconcile', async (c) => {
    const accountId = idParam(c, 'accountId')
    const input = await body(c, reconcileRequest)
    const result = db.transaction((tx) => reconcileAccount(tx, accountId, input))
    return c.json(result, result.difference === 0 ? 200 : 400)
  })

  return r
}
