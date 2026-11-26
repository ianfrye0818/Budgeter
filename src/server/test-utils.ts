/** Helpers for API tests: a fresh in-memory database per test. */
import { createApp } from './app'
import { openDb } from './db'
import { MIGRATIONS_DIR } from './paths'

export function createTestApp({ seed = false } = {}) {
  const { db, sqlite } = openDb({ filename: ':memory:', migrationsFolder: MIGRATIONS_DIR, seed })
  const app = createApp(db)

  async function call<T = unknown>(method: string, path: string, body?: unknown) {
    const res = await app.request(`/api${path}`, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const text = await res.text()
    return { status: res.status, body: (text ? JSON.parse(text) : undefined) as T }
  }

  return {
    app,
    db,
    sqlite,
    get: <T = unknown>(path: string) => call<T>('GET', path),
    post: <T = unknown>(path: string, body: unknown = {}) => call<T>('POST', path, body),
    put: <T = unknown>(path: string, body: unknown) => call<T>('PUT', path, body),
    patch: <T = unknown>(path: string, body: unknown) => call<T>('PATCH', path, body),
    delete: <T = unknown>(path: string) => call<T>('DELETE', path),
  }
}
