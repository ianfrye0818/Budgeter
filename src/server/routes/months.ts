import { and, eq, or } from 'drizzle-orm'
import type { Context } from 'hono'
import { Hono } from 'hono'

import { monthOf, YEAR_MONTH_RE, type YearMonth } from '@shared/dates'
import { payDatesInMonth } from '@shared/paydays'
import { monthCreate, monthUpdate, paydayCreate } from '@shared/schemas'
import type { DB } from '../db'
import { incomeSources, months, paydayIncome, paydays } from '../db/schema'
import {
  copyPreviousMonth,
  createMonth,
  fillMonthFromDefaults,
  listMonths,
  loadPlan,
  monthExists,
  previousMonthId,
} from '../services/plan'
import { resyncMonth } from '../services/register'
import { badRequest, body, conflict, notFound } from './helpers'

function monthParam(c: Context): YearMonth {
  const ym = c.req.param('ym') ?? ''
  if (!YEAR_MONTH_RE.test(ym)) badRequest('Month must look like 2026-11')
  return ym
}

/** /api/months — budgeted months, their paydays and plan. */
export function monthRoutes(db: DB) {
  const r = new Hono()

  r.get('/', (c) => c.json(listMonths(db)))

  // The full plan for the grid. `null` means the month hasn't been started yet.
  r.get('/:ym/plan', (c) => c.json(loadPlan(db, monthParam(c))))

  // Start a month: paydays come from the active pay schedules.
  r.post('/:ym', async (c) => {
    const ym = monthParam(c)
    const { fill } = await body(c, monthCreate)
    if (monthExists(db, ym)) conflict('That month already exists')
    createMonth(db, ym, fill)
    // Register entries already in this month now have paydays to post to.
    db.transaction((tx) => resyncMonth(tx, ym))
    return c.json(loadPlan(db, ym), 201)
  })

  r.patch('/:ym', async (c) => {
    const ym = monthParam(c)
    const input = await body(c, monthUpdate)
    const row = db.update(months).set(input).where(eq(months.id, ym)).returning().get()
    return row ? c.json(row) : notFound('Month')
  })

  // Deletes the month with all its paydays, plan and transactions.
  r.delete('/:ym', (c) => {
    const row = db.delete(months).where(eq(months.id, monthParam(c))).returning().get()
    return row ? c.body(null, 204) : notFound('Month')
  })

  // Add a payday by hand (e.g. a bonus or an off-schedule check).
  r.post('/:ym/paydays', async (c) => {
    const ym = monthParam(c)
    const { date } = await body(c, paydayCreate)
    if (!monthExists(db, ym)) notFound('Month')
    if (monthOf(date) !== ym) badRequest('That date is not in this month')
    const taken = db.select({ id: paydays.id }).from(paydays).where(eq(paydays.date, date)).get()
    if (taken) conflict('There is already a payday on that date')

    const row = db.transaction((tx) => {
      const payday = tx.insert(paydays).values({ monthId: ym, date }).returning().get()
      // Any active source scheduled that day gets its usual amount.
      for (const s of tx.select().from(incomeSources).where(eq(incomeSources.active, true)).all()) {
        if (payDatesInMonth(s, ym).includes(date)) {
          tx.insert(paydayIncome).values({ paydayId: payday.id, incomeSourceId: s.id, expectedCents: s.amountCents }).run()
        }
      }
      resyncMonth(tx, ym)
      return payday
    })
    return c.json(row, 201)
  })

  /**
   * Bring paydays in line with the current pay schedules: adds missing
   * scheduled paydays and fills in income for sources that have none yet.
   * Never removes paydays or overwrites amounts you've edited.
   */
  r.post('/:ym/sync-income', (c) => {
    const ym = monthParam(c)
    if (!monthExists(db, ym)) notFound('Month')
    let added = 0
    db.transaction((tx) => {
      for (const s of tx.select().from(incomeSources).where(eq(incomeSources.active, true)).all()) {
        for (const date of payDatesInMonth(s, ym)) {
          // A payday moved for a holiday still counts as this scheduled date.
          let payday = tx
            .select()
            .from(paydays)
            .where(or(eq(paydays.date, date), eq(paydays.scheduledDate, date)))
            .get()
          if (!payday) {
            payday = tx.insert(paydays).values({ monthId: ym, date }).returning().get()
            added++
          }
          const existing = tx
            .select({ id: paydayIncome.id })
            .from(paydayIncome)
            .where(and(eq(paydayIncome.paydayId, payday.id), eq(paydayIncome.incomeSourceId, s.id)))
            .get()
          if (!existing) {
            tx.insert(paydayIncome).values({ paydayId: payday.id, incomeSourceId: s.id, expectedCents: s.amountCents }).run()
            added++
          }
        }
      }
      if (added) resyncMonth(tx, ym)
    })
    return c.json({ changed: added })
  })

  r.post('/:ym/fill-defaults', (c) => {
    const ym = monthParam(c)
    if (!monthExists(db, ym)) notFound('Month')
    return c.json({ changed: db.transaction((tx) => fillMonthFromDefaults(tx, ym)) })
  })

  r.post('/:ym/copy-previous', (c) => {
    const ym = monthParam(c)
    if (!monthExists(db, ym)) notFound('Month')
    const from = previousMonthId(db, ym)
    if (!from) badRequest('There is no earlier month to copy')
    return c.json({ changed: db.transaction((tx) => copyPreviousMonth(tx, ym, from)), from })
  })

  return r
}
