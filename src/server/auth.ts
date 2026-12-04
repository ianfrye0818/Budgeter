/**
 * Password hashing, session storage, cookies, and auth middleware.
 * Uses only Node's built-in `node:crypto` (scrypt + SHA-256) so no extra runtime
 * dependencies are needed in the Docker image.
 */
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { getConnInfo } from '@hono/node-server/conninfo'
import { eq, lte, ne, and } from 'drizzle-orm'
import type { Context, MiddlewareHandler } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { HTTPException } from 'hono/http-exception'

import type { AuthUser } from '@shared/types'
import type { DB } from './db'
import { sessions, users } from './db/schema'

type DbOrTx = Pick<DB, 'select' | 'insert' | 'update' | 'delete'>

export const SESSION_COOKIE = 'budgeter_session'
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000 // 30 days
const SESSION_REFRESH_THRESHOLD_MS = 15 * 24 * 60 * 60 * 1000 // refresh once halfway through

const SCRYPT_N = 16384
const SCRYPT_R = 8
const SCRYPT_P = 1
const SCRYPT_KEYLEN = 64
const DUMMY_SALT = randomBytes(16)

function scryptAsync(
  password: string,
  salt: Buffer,
  keylen: number,
  options: { N: number; r: number; p: number },
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keylen, options, (err, derived) => {
      if (err) reject(err)
      else resolve(derived)
    })
  })
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  const derived = await scryptAsync(password, salt, SCRYPT_KEYLEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
  })
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('hex')}$${derived.toString('hex')}`
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$')
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false
  const N = Number(parts[1])
  const r = Number(parts[2])
  const p = Number(parts[3])
  if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p)) return false
  const salt = Buffer.from(parts[4], 'hex')
  const expected = Buffer.from(parts[5], 'hex')
  if (salt.length === 0 || expected.length === 0) return false
  const derived = await scryptAsync(password, salt, expected.length, { N, r, p })
  return derived.length === expected.length && timingSafeEqual(derived, expected)
}

/** Burn equivalent scrypt work when a login username doesn't exist, to avoid timing leaks. */
export async function dummyVerifyPassword(password: string): Promise<void> {
  await scryptAsync(password, DUMMY_SALT, SCRYPT_KEYLEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
  })
}

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

export function createSession(db: DbOrTx, userId: number, now = Date.now()) {
  const token = randomBytes(32).toString('base64url')
  const id = hashSessionToken(token)
  const expiresAt = now + SESSION_TTL_MS
  db.delete(sessions).where(lte(sessions.expiresAt, now)).run()
  db.insert(sessions).values({ id, userId, expiresAt }).run()
  return { id, token, expiresAt }
}

export type ActiveSession = {
  sessionId: string
  user: AuthUser
  expiresAt: number
  shouldRefresh: boolean
}

export function getActiveSession(db: DB, token: string | undefined, now = Date.now()): ActiveSession | null {
  if (!token) return null
  const sessionId = hashSessionToken(token)
  const row = db
    .select({
      sessionId: sessions.id,
      expiresAt: sessions.expiresAt,
      userId: users.id,
      username: users.username,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(eq(sessions.id, sessionId))
    .get()

  if (!row) return null
  if (row.expiresAt <= now) {
    db.delete(sessions).where(eq(sessions.id, sessionId)).run()
    return null
  }
  return {
    sessionId: row.sessionId,
    user: { id: row.userId, username: row.username },
    expiresAt: row.expiresAt,
    shouldRefresh: row.expiresAt - now < SESSION_REFRESH_THRESHOLD_MS,
  }
}

export function refreshSession(db: DB, sessionId: string, now = Date.now()) {
  const expiresAt = now + SESSION_TTL_MS
  db.update(sessions).set({ expiresAt }).where(eq(sessions.id, sessionId)).run()
  return expiresAt
}

export function deleteSession(db: DB, token: string | undefined) {
  if (!token) return
  db.delete(sessions).where(eq(sessions.id, hashSessionToken(token))).run()
}

export function deleteUserSessions(db: DbOrTx, userId: number, exceptSessionId?: string) {
  if (exceptSessionId) {
    db.delete(sessions)
      .where(and(eq(sessions.userId, userId), ne(sessions.id, exceptSessionId)))
      .run()
  } else {
    db.delete(sessions).where(eq(sessions.userId, userId)).run()
  }
}

function isSecureRequest(c: Context): boolean {
  if (process.env.COOKIE_SECURE === 'true') return true
  if (process.env.COOKIE_SECURE === 'false') return false
  const forwarded = c.req.header('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase()
  if (forwarded === 'https') return true
  try {
    return new URL(c.req.url).protocol === 'https:'
  } catch {
    return false
  }
}

export function setSessionCookie(c: Context, token: string) {
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'Lax',
    secure: isSecureRequest(c),
    path: '/',
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  })
}

export function clearSessionCookie(c: Context) {
  deleteCookie(c, SESSION_COOKIE, {
    httpOnly: true,
    sameSite: 'Lax',
    secure: isSecureRequest(c),
    path: '/',
  })
}

/** Reject unauthenticated requests to protected API routes and extend aging sessions. */
export function requireAuth(db: DB): MiddlewareHandler {
  return async (c, next) => {
    const token = getCookie(c, SESSION_COOKIE)
    const session = getActiveSession(db, token)
    if (!session) {
      throw new HTTPException(401, { message: 'Authentication required' })
    }
    if (session.shouldRefresh && token) {
      refreshSession(db, session.sessionId)
      setSessionCookie(c, token)
    }
    await next()
  }
}

/** Simple sliding-window failed-login throttle (in-memory per server instance). */
export function createLoginRateLimiter({
  maxAttempts = 10,
  windowMs = 15 * 60 * 1000,
}: { maxAttempts?: number; windowMs?: number } = {}) {
  const attempts = new Map<string, number[]>()

  // Key on the socket address, not X-Forwarded-For: any client can set that
  // header and rotate it to dodge the limit. Behind a reverse proxy every
  // request shares the proxy's address, so the limit becomes global, which
  // still suits a single-account app.
  function clientKey(c: Context) {
    try {
      return getConnInfo(c).remote.address ?? 'local'
    } catch {
      // No socket (e.g. app.request in tests).
      return 'local'
    }
  }

  function prune(list: number[], now: number) {
    return list.filter((t) => now - t < windowMs)
  }

  return {
    isBlocked(c: Context, now = Date.now()) {
      const key = clientKey(c)
      const recent = prune(attempts.get(key) ?? [], now)
      if (recent.length === 0) attempts.delete(key)
      else attempts.set(key, recent)
      return recent.length >= maxAttempts
    },
    recordFailure(c: Context, now = Date.now()) {
      const key = clientKey(c)
      const recent = prune(attempts.get(key) ?? [], now)
      recent.push(now)
      attempts.set(key, recent)
    },
    reset(c: Context) {
      attempts.delete(clientKey(c))
    },
  }
}
