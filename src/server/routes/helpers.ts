import { count } from 'drizzle-orm'
import type { SQLiteTable } from 'drizzle-orm/sqlite-core'
import type { Context } from 'hono'
import { HTTPException } from 'hono/http-exception'
import type { z } from 'zod'

import type { DB } from '../db'

/** Read and validate the JSON body. Throws ZodError (-> 400) if invalid. */
export async function body<S extends z.ZodType>(c: Context, schema: S): Promise<z.output<S>> {
  const json = await c.req.json().catch(() => {
    throw new HTTPException(400, { message: 'Request body must be JSON' })
  })
  return schema.parse(json)
}

/** The numeric `:id` route param. */
export function idParam(c: Context, name = 'id') {
  const id = Number(c.req.param(name))
  if (!Number.isInteger(id) || id <= 0) throw new HTTPException(400, { message: `Invalid ${name}` })
  return id
}

export function notFound(what: string): never {
  throw new HTTPException(404, { message: `${what} not found` })
}

export function conflict(message: string): never {
  throw new HTTPException(409, { message })
}

export function badRequest(message: string): never {
  throw new HTTPException(400, { message })
}

/** Row count of a table (used to append new rows at the end of sort order). */
export function countRows(db: DB, table: SQLiteTable) {
  return db.select({ n: count() }).from(table).get()?.n ?? 0
}
