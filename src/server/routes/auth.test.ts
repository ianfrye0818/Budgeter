import { describe, expect, it } from 'vitest'

import type { AuthStatus, AuthUser } from '@shared/types'
import { createApp } from '../app'
import { openDb } from '../db'
import { MIGRATIONS_DIR } from '../paths'
import { createTestApp } from '../test-utils'

describe('/api/auth', () => {
  it('enables auth by default on createApp', async () => {
    const { db } = openDb({ filename: ':memory:', migrationsFolder: MIGRATIONS_DIR, seed: false })
    const app = createApp(db)

    expect((await app.request('/api/health')).status).toBe(200)
    expect((await app.request('/api/accounts')).status).toBe(401)
    expect((await app.request('/api/settings')).status).toBe(401)
  })

  it('prompts for setup on a fresh database and blocks protected routes', async () => {
    const t = createTestApp({ auth: true })

    expect(await t.get<AuthStatus>('/auth/status')).toEqual({
      status: 200,
      body: { authEnabled: true, needsSetup: true, authenticated: false, user: null },
    })
    expect((await t.get('/accounts')).status).toBe(401)
    expect((await t.get('/months')).status).toBe(401)
    expect((await t.post('/auth/login', { username: 'admin', password: 'password123' })).status).toBe(400)
  })

  it('creates one account on first-time setup, hashes credentials, and blocks creating a second account', async () => {
    const t = createTestApp({ auth: true })

    // Short password rejected
    expect((await t.post('/auth/setup', { username: 'ian', password: 'short' })).status).toBe(400)

    // First-time setup succeeds and signs the user in
    const setup = await t.post<{ user: AuthUser }>('/auth/setup', {
      username: 'Ian',
      password: 'correct-horse-battery',
    })
    expect(setup.status).toBe(201)
    expect(setup.body.user).toEqual({ id: 1, username: 'Ian' })

    const setCookie = t.lastHeaders()?.get('set-cookie') ?? ''
    expect(setCookie).toContain('budgeter_session=')
    expect(setCookie).toContain('HttpOnly')
    expect(setCookie).toContain('SameSite=Lax')

    // Password is stored hashed (never plaintext) and session token is stored hashed
    const userRow = t.sqlite.prepare('select password_hash from users where id = 1').get() as {
      password_hash: string
    }
    expect(userRow.password_hash).toMatch(/^scrypt\$/)
    expect(userRow.password_hash).not.toContain('correct-horse-battery')

    const rawToken = t.getCookie()?.split('=')[1]
    const sessionRow = t.sqlite.prepare('select id from sessions').get() as { id: string }
    expect(sessionRow.id).not.toBe(rawToken)

    // Now authenticated for status and protected routes
    expect(await t.get<AuthStatus>('/auth/status')).toEqual({
      status: 200,
      body: { authEnabled: true, needsSetup: false, authenticated: true, user: { id: 1, username: 'Ian' } },
    })
    expect((await t.get('/accounts')).status).toBe(200)

    // Second account creation is blocked (single-account only)
    const second = await t.post<{ error: string }>('/auth/setup', {
      username: 'other',
      password: 'another-password',
    })
    expect(second.status).toBe(409)
    expect(second.body.error).toMatch(/already been created/i)
  })

  it('handles logout, session revocation, case-insensitive login, and invalid credentials', async () => {
    const t = createTestApp({ auth: true })
    await t.post('/auth/setup', { username: 'Ian', password: 'correct-horse-battery' })
    const oldCookie = t.getCookie()!

    // Logout clears cookie and revokes session server-side
    expect((await t.post('/auth/logout')).status).toBe(204)
    expect((await t.get('/accounts')).status).toBe(401)
    // Replaying the old cookie must also fail
    expect((await t.get('/accounts', { Cookie: oldCookie })).status).toBe(401)

    expect(await t.get<AuthStatus>('/auth/status')).toEqual({
      status: 200,
      body: { authEnabled: true, needsSetup: false, authenticated: false, user: null },
    })

    // Wrong credentials rejected
    expect((await t.post('/auth/login', { username: 'Ian', password: 'wrong-password' })).status).toBe(401)
    expect((await t.post('/auth/login', { username: 'nobody', password: 'correct-horse-battery' })).status).toBe(401)

    // Case-insensitive username login succeeds
    const login = await t.post<{ user: AuthUser }>('/auth/login', {
      username: 'ian',
      password: 'correct-horse-battery',
    })
    expect(login.status).toBe(200)
    expect(login.body.user).toEqual({ id: 1, username: 'Ian' })
    expect((await t.get('/accounts')).status).toBe(200)
  })

  it('rejects expired sessions and cleans them up', async () => {
    const t = createTestApp({ auth: true })
    await t.post('/auth/setup', { username: 'ian', password: 'correct-horse-battery' })

    // Force session expiration in DB
    t.sqlite.prepare('update sessions set expires_at = ?').run(Date.now() - 1000)

    expect((await t.get('/accounts')).status).toBe(401)
    expect(await t.get<AuthStatus>('/auth/status')).toEqual({
      status: 200,
      body: { authEnabled: true, needsSetup: false, authenticated: false, user: null },
    })
    const remaining = t.sqlite.prepare('select count(*) as n from sessions').get() as { n: number }
    expect(remaining.n).toBe(0)
  })

  it('changes password and invalidates other active sessions', async () => {
    const t = createTestApp({ auth: true })
    await t.post('/auth/setup', { username: 'ian', password: 'initial-password' })
    const firstBrowserCookie = t.getCookie()!

    // Sign in from a second browser
    t.setCookie(undefined)
    await t.post('/auth/login', { username: 'ian', password: 'initial-password' })

    // Wrong current password rejected
    expect(
      (await t.post('/auth/password', { currentPassword: 'wrong', newPassword: 'updated-password' })).status,
    ).toBe(401)

    // Valid password change keeps current browser signed in and revokes first browser
    const changed = await t.post('/auth/password', {
      currentPassword: 'initial-password',
      newPassword: 'updated-password',
    })
    expect(changed.status).toBe(200)
    expect((await t.get('/accounts')).status).toBe(200)
    expect((await t.get('/accounts', { Cookie: firstBrowserCookie })).status).toBe(401)

    // Old password no longer works, new password does
    await t.post('/auth/logout')
    expect((await t.post('/auth/login', { username: 'ian', password: 'initial-password' })).status).toBe(401)
    expect((await t.post('/auth/login', { username: 'ian', password: 'updated-password' })).status).toBe(200)
  })

  it('rate limits repeated failed logins', async () => {
    const t = createTestApp({ auth: true })
    await t.post('/auth/setup', { username: 'ian', password: 'correct-horse-battery' })
    await t.post('/auth/logout')

    for (let i = 0; i < 10; i++) {
      const res = await t.post('/auth/login', { username: 'ian', password: 'wrong-password' })
      expect(res.status).toBe(401)
    }

    const blocked = await t.post('/auth/login', { username: 'ian', password: 'correct-horse-battery' })
    expect(blocked.status).toBe(429)
  })

  it('reports authEnabled=false and allows API access when auth is disabled', async () => {
    const t = createTestApp({ auth: false })
    expect(await t.get<AuthStatus>('/auth/status')).toEqual({
      status: 200,
      body: { authEnabled: false, needsSetup: false, authenticated: true, user: null },
    })
    expect((await t.get('/accounts')).status).toBe(200)
  })
})
