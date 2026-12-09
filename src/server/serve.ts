/**
 * Production server: the API plus the built client, on one local port.
 * Used by the Electron app and by `npm run serve`.
 */
import fs from 'node:fs'
import path from 'node:path'
import { serve } from '@hono/node-server'

import { createApp } from './app'
import { openDb } from './db'
import { startPlaidScheduler } from './scheduler'
import type { PlaidSetup } from './services/plaid'

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
}

export type ServerOptions = {
  filename: string
  migrationsFolder: string
  /** Folder with the built client (vite build output). */
  clientDir: string
  /** 0 = pick a free port. */
  port?: number
  /** Interface to listen on. Default 127.0.0.1 (local only); Docker uses 0.0.0.0. */
  hostname?: string
  /** Require login for API routes. Default true; Electron passes false for the local desktop app. */
  auth?: boolean
  /** Bank connections (Docker server). Omitted = off. */
  plaid?: PlaidSetup
  /** Download from banks in the background every N hours (needs working `plaid`). */
  plaidSyncHours?: number
}

export function startServer({
  filename,
  migrationsFolder,
  clientDir,
  port = 0,
  hostname = '127.0.0.1',
  auth = true,
  plaid,
  plaidSyncHours,
}: ServerOptions) {
  const { db, sqlite } = openDb({ filename, migrationsFolder })
  const app = createApp(db, { auth, migrationsFolder, plaid })
  const stopScheduler = plaid && 'gateway' in plaid && plaidSyncHours ? startPlaidScheduler(db, plaid, plaidSyncHours) : () => {}
  const root = path.resolve(clientDir)
  const indexHtml = path.join(root, 'index.html')

  // Static files, falling back to index.html so client-side routes work on reload.
  app.get('*', (c) => {
    const urlPath = decodeURIComponent(new URL(c.req.url).pathname)
    const file = path.resolve(root, `.${urlPath}`)
    const inside = file.startsWith(root + path.sep)
    const target = inside && fs.existsSync(file) && fs.statSync(file).isFile() ? file : indexHtml
    const type = MIME[path.extname(target)] ?? 'application/octet-stream'
    // Hashed assets can be cached forever; index.html must not be.
    const cache = target.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache'
    return c.body(fs.readFileSync(target), 200, { 'Content-Type': type, 'Cache-Control': cache })
  })

  return new Promise<{ port: number; close: () => void; sqlite: typeof sqlite }>((resolve) => {
    const server = serve({ fetch: app.fetch, hostname, port }, (info) => {
      resolve({
        port: info.port,
        sqlite,
        close: () => {
          stopScheduler()
          server.close()
          sqlite.close()
        },
      })
    })
  })
}
