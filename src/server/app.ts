/**
 * The HTTP API.
 *
 * Hono quick reference (it reads a lot like Express):
 *   app.get('/path', (c) => c.json(data))   // c = request/response context
 *   c.req.param('id')                        // route params
 *   await c.req.json()                       // request body
 *   app.route('/prefix', subApp)             // mount a group of routes
 */
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { ZodError } from 'zod'

import type { DB } from './db'

export function createApp(db: DB) {
  const api = new Hono()

  api.get('/health', (c) => c.json({ ok: true }))

  // Mount route groups here as they're built, e.g. api.route('/accounts', accountRoutes(db))
  void db

  const app = new Hono()
  app.route('/api', api)

  // Turn thrown errors into JSON the client can show.
  app.onError((err, c) => {
    if (err instanceof ZodError) {
      return c.json({ error: 'Invalid request', issues: err.issues }, 400)
    }
    if (err instanceof HTTPException) {
      return c.json({ error: err.message }, err.status)
    }
    if (err instanceof Error && /UNIQUE constraint failed/.test(err.message)) {
      return c.json({ error: 'That name is already in use.' }, 409)
    }
    console.error(err)
    return c.json({ error: 'Something went wrong' }, 500)
  })

  return app
}
