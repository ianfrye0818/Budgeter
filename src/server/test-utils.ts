/** Helpers for API tests: a fresh in-memory database per test. */
import { createApp } from './app'
import { openDb } from './db'
import { MIGRATIONS_DIR } from './paths'

export function createTestApp({ seed = false, auth = false } = {}) {
  const { db, sqlite } = openDb({ filename: ':memory:', migrationsFolder: MIGRATIONS_DIR, seed })
  const app = createApp(db, { auth, migrationsFolder: MIGRATIONS_DIR })
  let cookie: string | undefined
  let lastResHeaders: Headers | undefined

  async function call<T = unknown>(
    method: string,
    path: string,
    body?: unknown,
    extraHeaders?: Record<string, string>,
  ) {
    const headers: Record<string, string> = { ...extraHeaders }
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    if (cookie && !headers.Cookie) headers.Cookie = cookie

    const res = await app.request(`/api${path}`, {
      method,
      headers: Object.keys(headers).length ? headers : undefined,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    lastResHeaders = res.headers

    const setCookieHeader = res.headers.get('set-cookie')
    if (setCookieHeader) {
      const pair = setCookieHeader.split(';')[0]
      const [, val = ''] = pair.split('=')
      cookie = val ? pair : undefined
    }

    const text = await res.text()
    return { status: res.status, body: (text ? JSON.parse(text) : undefined) as T }
  }

  return {
    app,
    db,
    sqlite,
    getCookie: () => cookie,
    setCookie: (next: string | undefined) => {
      cookie = next
    },
    lastHeaders: () => lastResHeaders,
    get: <T = unknown>(path: string, headers?: Record<string, string>) => call<T>('GET', path, undefined, headers),
    post: <T = unknown>(path: string, body: unknown = {}, headers?: Record<string, string>) =>
      call<T>('POST', path, body, headers),
    put: <T = unknown>(path: string, body: unknown, headers?: Record<string, string>) =>
      call<T>('PUT', path, body, headers),
    patch: <T = unknown>(path: string, body: unknown, headers?: Record<string, string>) =>
      call<T>('PATCH', path, body, headers),
    delete: <T = unknown>(path: string, headers?: Record<string, string>) =>
      call<T>('DELETE', path, undefined, headers),
  }
}
