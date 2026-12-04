import { count, eq, sql } from 'drizzle-orm'
import { Hono } from 'hono'
import { getCookie } from 'hono/cookie'
import { HTTPException } from 'hono/http-exception'

import { authLogin, authPasswordChange, authSetup } from '@shared/schemas'
import type { AuthStatus } from '@shared/types'
import {
  SESSION_COOKIE,
  clearSessionCookie,
  createLoginRateLimiter,
  createSession,
  deleteSession,
  deleteUserSessions,
  dummyVerifyPassword,
  getActiveSession,
  hashPassword,
  refreshSession,
  setSessionCookie,
  verifyPassword,
} from '../auth'
import type { DB } from '../db'
import { users } from '../db/schema'
import { badRequest, body, conflict, countRows } from './helpers'

/** /api/auth — single-account setup, login, logout, and password management. */
export function authRoutes(db: DB, { authEnabled }: { authEnabled: boolean }) {
  const r = new Hono()
  const limiter = createLoginRateLimiter()

  r.use('*', async (c, next) => {
    await next()
    c.header('Cache-Control', 'no-store')
  })

  r.get('/status', (c) => {
    if (!authEnabled) {
      const status: AuthStatus = {
        authEnabled: false,
        needsSetup: false,
        authenticated: true,
        user: null,
      }
      return c.json(status)
    }

    const needsSetup = countRows(db, users) === 0
    if (needsSetup) {
      const status: AuthStatus = {
        authEnabled: true,
        needsSetup: true,
        authenticated: false,
        user: null,
      }
      return c.json(status)
    }

    const token = getCookie(c, SESSION_COOKIE)
    const session = getActiveSession(db, token)
    if (session) {
      if (session.shouldRefresh && token) {
        refreshSession(db, session.sessionId)
        setSessionCookie(c, token)
      }
      const status: AuthStatus = {
        authEnabled: true,
        needsSetup: false,
        authenticated: true,
        user: session.user,
      }
      return c.json(status)
    }

    const status: AuthStatus = {
      authEnabled: true,
      needsSetup: false,
      authenticated: false,
      user: null,
    }
    return c.json(status)
  })

  /** First-time account creation. Locked once one account exists. */
  r.post('/setup', async (c) => {
    if (!authEnabled) badRequest('Authentication is disabled.')
    const { username, password } = await body(c, authSetup)
    // Hash before opening the synchronous SQLite transaction.
    const passwordHash = await hashPassword(password)

    const { user, token } = db.transaction((tx) => {
      const existing = tx.select({ n: count() }).from(users).get()?.n ?? 0
      if (existing > 0) conflict('An account has already been created.')

      const created = tx
        .insert(users)
        .values({ username, passwordHash })
        .returning({ id: users.id, username: users.username })
        .get()

      const session = createSession(tx, created.id)
      return { user: created, token: session.token }
    })

    setSessionCookie(c, token)
    return c.json({ user }, 201)
  })

  r.post('/login', async (c) => {
    if (!authEnabled) badRequest('Authentication is disabled.')
    if (limiter.isBlocked(c)) {
      throw new HTTPException(429, { message: 'Too many failed sign-in attempts. Please wait and try again.' })
    }

    const { username, password } = await body(c, authLogin)
    if (countRows(db, users) === 0) {
      badRequest('No account has been created yet. Complete first-time setup first.')
    }

    const row = db
      .select()
      .from(users)
      .where(sql`lower(${users.username}) = lower(${username})`)
      .get()

    if (!row) {
      await dummyVerifyPassword(password)
      limiter.recordFailure(c)
      throw new HTTPException(401, { message: 'Invalid username or password.' })
    }

    const ok = await verifyPassword(password, row.passwordHash)
    if (!ok) {
      limiter.recordFailure(c)
      throw new HTTPException(401, { message: 'Invalid username or password.' })
    }

    limiter.reset(c)
    const session = createSession(db, row.id)
    setSessionCookie(c, session.token)
    return c.json({ user: { id: row.id, username: row.username } })
  })

  r.post('/logout', (c) => {
    deleteSession(db, getCookie(c, SESSION_COOKIE))
    clearSessionCookie(c)
    return c.body(null, 204)
  })

  r.post('/password', async (c) => {
    if (!authEnabled) badRequest('Authentication is disabled.')
    const token = getCookie(c, SESSION_COOKIE)
    const session = getActiveSession(db, token)
    if (!session) throw new HTTPException(401, { message: 'Authentication required' })

    const { currentPassword, newPassword } = await body(c, authPasswordChange)
    const row = db.select().from(users).where(eq(users.id, session.user.id)).get()
    if (!row) throw new HTTPException(401, { message: 'Authentication required' })

    const ok = await verifyPassword(currentPassword, row.passwordHash)
    if (!ok) throw new HTTPException(401, { message: 'Current password is incorrect.' })

    const passwordHash = await hashPassword(newPassword)
    const fresh = db.transaction((tx) => {
      tx.update(users).set({ passwordHash }).where(eq(users.id, row.id)).run()
      // Rotate sessions so any other signed-in browsers are logged out.
      deleteUserSessions(tx, row.id)
      return createSession(tx, row.id)
    })

    setSessionCookie(c, fresh.token)
    return c.json({ ok: true })
  })

  return r
}
