import { asc } from 'drizzle-orm'
import { Hono } from 'hono'

import { summarizeActuals } from '@shared/planning'
import type { MonthTrend } from '@shared/types'
import type { DB } from '../db'
import { months } from '../db/schema'
import { loadPlan } from '../services/plan'

/** /api/trends — one row per budgeted month, oldest first (last 12 by default). */
export function trendRoutes(db: DB) {
  const r = new Hono()

  r.get('/', (c) => {
    const limit = Math.min(Math.max(Number(c.req.query('limit') ?? 12) || 12, 1), 60)
    const ids = db.select({ id: months.id }).from(months).orderBy(asc(months.id)).all().map((m) => m.id).slice(-limit)
    const rows: MonthTrend[] = ids.map((id) => {
      const plan = loadPlan(db, id)!
      const { month, payeeActual, paydays } = summarizeActuals(plan)
      return {
        month: id,
        expectedIncomeCents: month.expectedIncomeCents,
        receivedCents: month.receivedCents,
        plannedCents: month.plannedCents,
        spentCents: month.spentCents,
        netCents: month.netCents,
        hasActuals: payeeActual.size > 0 || [...paydays.values()].some((p) => p.receivedCents !== null),
      }
    })
    return c.json(rows)
  })

  return r
}
