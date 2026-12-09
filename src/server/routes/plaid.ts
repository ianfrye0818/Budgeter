import { Hono } from 'hono'

import { plaidExchangeRequest, plaidLinkTokenRequest, plaidMapRequest, plaidSyncRequest } from '@shared/schemas'
import type { DB } from '../db'
import {
  createLinkToken,
  exchangePublicToken,
  mapPlaidAccount,
  plaidStatus,
  removePlaidItem,
  requirePlaid,
  syncPlaid,
  type PlaidSetup,
} from '../services/plaid'
import { body, idParam } from './helpers'

/**
 * /api/plaid — bank connections. Access tokens never leave the server;
 * the browser only sees Link tokens and the one-time public token.
 */
export function plaidRoutes(db: DB, setup: PlaidSetup | undefined) {
  const r = new Hono()

  r.get('/status', (c) => c.json(plaidStatus(db, setup)))

  r.post('/link-token', async (c) => {
    const { itemId } = await body(c, plaidLinkTokenRequest)
    return c.json({ linkToken: await createLinkToken(db, requirePlaid(setup), itemId) })
  })

  r.post('/exchange', async (c) => {
    const input = await body(c, plaidExchangeRequest)
    return c.json(await exchangePublicToken(db, requirePlaid(setup), input), 201)
  })

  r.post('/items/:id/map', async (c) => {
    requirePlaid(setup)
    const input = await body(c, plaidMapRequest)
    return c.json({ account: mapPlaidAccount(db, idParam(c), input) })
  })

  r.post('/sync', async (c) => {
    const { itemId } = await body(c, plaidSyncRequest)
    return c.json(await syncPlaid(db, requirePlaid(setup), itemId))
  })

  r.delete('/items/:id', async (c) => {
    await removePlaidItem(db, requirePlaid(setup), idParam(c))
    return c.body(null, 204)
  })

  return r
}
