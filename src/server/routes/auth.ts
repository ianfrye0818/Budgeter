import { asc, count, eq, sql } from 'drizzle-orm'
import { Hono, type Context } from 'hono'
import { getCookie } from 'hono/cookie'
import { HTTPException } from 'hono/http-exception'

import { authLogin, authPasswordChange, authSetup, authUserCreate } from '@shared/schemas'
import type { AuthStatus, HouseholdUser } from '@shared/types'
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
import { badRequest, body, conflict, countRows, idParam, notFound } from './helpers'

/** /api/auth — first-time setup, login, logout, passwords, and the household's logins. */
export function authRoutes(db: DB, { authEnabled }: { authEnabled: boolean }) {
  const r = new Hono()
  const limiter = createLoginRateLimiter()

  /** /auth/* sits outside `requireAuth`, so routes for signed-in people check here. */
  function requireSession(c: Context) {
    if (!authEnabled) badRequest('Authentication is disabled.')
    const session = getActiveSession(db, getCookie(c, SESSION_COOKIE))
    if (!session) throw new HTTPException(401, { message: 'Authentication required' })
    return session
  }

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

  /** First-time account creation. Locked once one account exists; add more with POST /users. */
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
    const session = requireSession(c)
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

  // ---- Household logins: everyone shares the budget, and anyone can add or remove others. ----

  const publicUser = { id: users.id, username: users.username, createdAt: users.createdAt }

  r.get('/users', (c) => {
    requireSession(c)
    const list: HouseholdUser[] = db.select(publicUser).from(users).orderBy(asc(users.id)).all()
    return c.json(list)
  })

  /** Add a person. The caller stays signed in as themselves. */
  r.post('/users', async (c) => {
    requireSession(c)
    const { username, password } = await body(c, authUserCreate)
    const passwordHash = await hashPassword(password)

    const created: HouseholdUser = db.transaction((tx) => {
      // Login ignores case, so "Ian" and "ian" can't both exist.
      const taken = tx
        .select({ id: users.id })
        .from(users)
        .where(sql`lower(${users.username}) = lower(${username})`)
        .get()
      if (taken) conflict('That username is already taken.')
      return tx.insert(users).values({ username, passwordHash }).returning(publicUser).get()
    })
    return c.json(created, 201)
  })

  /** Remove someone else's login (their sessions cascade). Budget data is untouched. */
  r.delete('/users/:id', (c) => {
    const session = requireSession(c)
    const id = idParam(c)
    // Also guarantees at least one login always remains.
    if (id === session.user.id) badRequest("You can't remove your own login.")
    const removed = db.delete(users).where(eq(users.id, id)).run()
    if (removed.changes === 0) notFound('Login')
    return c.body(null, 204)
  })

  return r
}
