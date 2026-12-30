/**
 * Build a demo database full of made-up data, for screenshots and demos.
 *
 *   npm run demo:seed            -> data/demo/budget.db
 *   npm run demo:seed -- <path>  -> somewhere else (path must contain "demo")
 *
 * Everything goes through the real API so the data has the same shape the app
 * would produce. Random amounts use a fixed seed, so every run is identical.
 */
import fs from 'node:fs'
import path from 'node:path'

import { addDays, monthEnd, type ISODate } from '@shared/dates'
import type { MonthPlan, Payee } from '@shared/types'
import { createApp } from './app'
import { openDb } from './db'
import { MIGRATIONS_DIR, ROOT_DIR } from './paths'

const target = path.resolve(process.argv[2] ?? path.join(ROOT_DIR, 'data', 'demo', 'budget.db'))
// Never clobber a real budget by accident.
if (!/demo/i.test(target)) {
  console.error(`Refusing to write ${target}: the path must contain "demo".`)
  process.exit(1)
}
for (const suffix of ['', '-wal', '-shm', '-journal']) fs.rmSync(target + suffix, { force: true })

const { db, sqlite } = openDb({ filename: target, migrationsFolder: MIGRATIONS_DIR })
const app = createApp(db, { auth: false, migrationsFolder: MIGRATIONS_DIR })

async function api<T = any>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await app.request(`/api${url}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`${method} ${url} -> ${res.status} ${text}`)
  return (text ? JSON.parse(text) : undefined) as T
}

// Small deterministic PRNG (mulberry32).
let seed = 20261206
function rand() {
  seed = (seed + 0x6d2b79f5) | 0
  let t = seed
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const between = (lo: number, hi: number) => lo + rand() * (hi - lo)
const pick = <T>(xs: T[]) => xs[Math.floor(rand() * xs.length)]
const dollars = (d: number) => Math.round(d * 100)

const TODAY = new Date().toISOString().slice(0, 10) as ISODate
const MONTHS = ['2026-10', '2026-11', '2026-12'] as const

async function main() {
  // Accounts
  const acct = async (name: string, type: string) => (await api('POST', '/accounts', { name, type })).id as number
  const checking = await acct('Everyday Checking', 'checking')
  await acct('High-Yield Savings', 'savings')
  const visa = await acct('Rewards Visa', 'credit')
  await acct('Home Store Card', 'credit')
  await acct('Cash', 'cash')

  // Income: two biweekly paychecks on alternating Fridays = a payday every week.
  await api('POST', '/income-sources', { name: 'Sam – Paycheck', amountCents: dollars(1640), frequency: 'biweekly', anchorDate: '2026-12-04' })
  await api('POST', '/income-sources', { name: 'Riley – Paycheck', amountCents: dollars(1620), frequency: 'biweekly', anchorDate: '2026-12-11' })

  // Payees, by the default category names.
  const cats = await api<{ id: number; name: string }[]>('GET', '/categories')
  const cat = (name: string) => cats.find((c) => c.name === name)!.id
  const payee = async (category: string, p: Record<string, unknown>) =>
    api<Payee>('POST', '/payees', { categoryId: cat(category), defaultAccountId: checking, ...p })

  const P = {
    giving: await payee('Giving', { name: 'Community Food Bank', defaultAmountCents: dollars(100), defaultMode: 'monthly', dueDay: 15 }),
    emergency: await payee('Savings', { name: 'Emergency Fund', defaultAmountCents: dollars(50), defaultMode: 'per_payday', isFund: true, fundOpeningCents: dollars(3200), fundOpeningDate: '2026-10-01' }),
    vacation: await payee('Savings', { name: 'Beach Trip 2027', defaultAmountCents: dollars(2400), defaultMode: 'goal', goalDate: '2027-07-01', fundOpeningCents: dollars(450), fundOpeningDate: '2026-10-01' }),
    christmas: await payee('Savings', { name: 'Christmas Gifts', defaultAmountCents: dollars(600), defaultMode: 'periodic', intervalMonths: 12, dueMonth: 12, dueDay: 20, billPlan: 'save', isFund: true, fundOpeningCents: dollars(480), fundOpeningDate: '2026-10-01' }),
    rent: await payee('Housing', { name: 'Maple Court Apartments', defaultAmountCents: dollars(1450), defaultMode: 'monthly', dueDay: 1 }),
    renters: await payee('Housing', { name: 'Renters Insurance', defaultAmountCents: dollars(18), defaultMode: 'monthly', dueDay: 12 }),
    electric: await payee('Utilities', { name: 'City Power & Light', defaultAmountCents: dollars(135), defaultMode: 'monthly', dueDay: 16 }),
    water: await payee('Utilities', { name: 'Water & Sewer', defaultAmountCents: dollars(62), defaultMode: 'monthly', dueDay: 21 }),
    internet: await payee('Utilities', { name: 'FiberNet Internet', defaultAmountCents: dollars(70), defaultMode: 'monthly', dueDay: 9 }),
    phone: await payee('Utilities', { name: 'Mobile Phones', defaultAmountCents: dollars(95), defaultMode: 'monthly', dueDay: 23 }),
    groceries: await payee('Food', { name: 'Groceries', defaultAmountCents: dollars(160), defaultMode: 'per_payday' }),
    dining: await payee('Food', { name: 'Restaurants', defaultAmountCents: dollars(140), defaultMode: 'monthly', defaultAccountId: visa }),
    carPayment: await payee('Transportation', { name: 'Car Loan', defaultAmountCents: dollars(315), defaultMode: 'monthly', dueDay: 18 }),
    gas: await payee('Transportation', { name: 'Gas', defaultAmountCents: dollars(55), defaultMode: 'per_payday', defaultAccountId: visa }),
    carInsurance: await payee('Transportation', { name: 'Car Insurance', defaultAmountCents: dollars(720), defaultMode: 'periodic', intervalMonths: 6, dueMonth: 3, dueDay: 5, billPlan: 'save', isFund: true, fundOpeningCents: dollars(240), fundOpeningDate: '2026-10-01' }),
    registration: await payee('Transportation', { name: 'Registration & Taxes', defaultAmountCents: dollars(240), defaultMode: 'periodic', intervalMonths: 12, dueMonth: 8, dueDay: 31, billPlan: 'save', isFund: true, fundOpeningCents: dollars(40), fundOpeningDate: '2026-10-01' }),
    clothing: await payee('Clothing', { name: 'Clothing', defaultAmountCents: dollars(60), defaultMode: 'monthly', defaultAccountId: visa }),
    medical: await payee('Medical / Health', { name: 'Medical Fund', defaultAmountCents: dollars(60), defaultMode: 'monthly', isFund: true, fundOpeningCents: dollars(310), fundOpeningDate: '2026-10-01' }),
    pharmacy: await payee('Medical / Health', { name: 'Pharmacy', defaultAmountCents: dollars(25), defaultMode: 'monthly' }),
    daycare: await payee('Personal', { name: 'Little Sprouts Daycare', defaultAmountCents: dollars(160), defaultMode: 'per_payday' }),
    care: await payee('Personal', { name: 'Personal Care', defaultAmountCents: dollars(45), defaultMode: 'monthly' }),
    fun: await payee('Personal', { name: 'Fun Money', defaultAmountCents: dollars(40), defaultMode: 'per_payday', defaultAccountId: visa }),
    streaming: await payee('Subscriptions', { name: 'Streaming Bundle', defaultAmountCents: dollars(24), defaultMode: 'monthly', dueDay: 7, defaultAccountId: visa }),
    music: await payee('Subscriptions', { name: 'Music Service', defaultAmountCents: dollars(11), defaultMode: 'monthly', dueDay: 14, defaultAccountId: visa }),
    gym: await payee('Subscriptions', { name: 'Gym Membership', defaultAmountCents: dollars(35), defaultMode: 'monthly', dueDay: 3 }),
    hobbies: await payee('Recreation', { name: 'Hobbies & Outings', defaultAmountCents: dollars(60), defaultMode: 'monthly', defaultAccountId: visa }),
    studentLoan: await payee('Credit Cards / Loans', { name: 'Student Loan', defaultAmountCents: dollars(210), defaultMode: 'monthly', dueDay: 25 }),
    visaPayment: await payee('Credit Cards / Loans', { name: 'Rewards Visa', defaultAmountCents: dollars(150), defaultMode: 'monthly', dueDay: 20 }),
    storePayment: await payee('Credit Cards / Loans', { name: 'Home Store Card', defaultAmountCents: dollars(75), defaultMode: 'monthly', dueDay: 11 }),
  }

  // Debts (payments to the linked payee pay them down).
  await api('POST', '/debts', { name: 'Home Store Card', minPaymentCents: dollars(35), aprBps: 2699, payeeId: P.storePayment.id, balanceCents: dollars(1240), balanceDate: '2026-10-01' })
  await api('POST', '/debts', { name: 'Rewards Visa', minPaymentCents: dollars(45), aprBps: 2249, payeeId: P.visaPayment.id, balanceCents: dollars(2860), balanceDate: '2026-10-01' })
  await api('POST', '/debts', { name: 'Car Loan', minPaymentCents: dollars(315), aprBps: 690, payeeId: P.carPayment.id, balanceCents: dollars(9640), balanceDate: '2026-10-01' })
  await api('POST', '/debts', { name: 'Student Loan', minPaymentCents: dollars(210), aprBps: 550, payeeId: P.studentLoan.id, balanceCents: dollars(14820), balanceDate: '2026-10-01' })

  // How each payee gets spent: exact bills, variable buckets, or saved (no spending).
  const variable: Record<number, { memos: string[]; parts: [number, number] }> = {
    [P.groceries.id]: { memos: ['Green Basket Market', 'Corner Grocer', 'Warehouse club run', 'Farmers market'], parts: [1, 3] },
    [P.dining.id]: { memos: ['Pizza night', 'Taco Tuesday', 'Brunch', 'Coffee shop', 'Takeout'], parts: [1, 2] },
    [P.gas.id]: { memos: ['Fill-up', 'Gas station'], parts: [1, 2] },
    [P.fun.id]: { memos: ['Movie tickets', 'Books', 'Board game', 'Concert'], parts: [0, 2] },
    [P.clothing.id]: { memos: ['Kids shoes', 'Work clothes', 'Winter coat'], parts: [0, 1] },
    [P.pharmacy.id]: { memos: ['Prescriptions', 'Pharmacy'], parts: [0, 1] },
    [P.care.id]: { memos: ['Toiletries', 'Shampoo & soap', 'Pharmacy run'], parts: [0, 1] },
    [P.hobbies.id]: { memos: ['Craft supplies', 'Mini golf', 'Museum'], parts: [0, 1] },
    [P.electric.id]: { memos: ['Monthly bill'], parts: [1, 1] },
    [P.water.id]: { memos: ['Quarterly reading'], parts: [1, 1] },
  }
  const saved = new Set([P.emergency.id, P.vacation.id, P.christmas.id, P.carInsurance.id, P.registration.id, P.medical.id])

  // Start every month first: a transaction can land in the month after its payday.
  for (const ym of MONTHS) await api('POST', `/months/${ym}`, { fill: 'defaults' })

  for (const ym of MONTHS) {
    let plan = await api<MonthPlan>('GET', `/months/${ym}/plan`)

    // Paydays up to today: put whatever's left into the emergency fund, so they're zeroed.
    // Later paydays keep some money left to assign.
    {
      const writes = plan.paydays.filter((d) => d.date <= TODAY).flatMap((d) => {
        const income = d.income.reduce((s, i) => s + i.expectedCents, 0)
        const mine = plan.allocations.filter((a) => a.paydayId === d.id)
        const planned = mine.reduce((s, a) => s + a.plannedCents, 0)
        const left = income - planned
        if (left <= 0) return []
        const current = mine.find((a) => a.payeeId === P.emergency.id)?.plannedCents ?? 0
        return [{ paydayId: d.id, payeeId: P.emergency.id, plannedCents: current + left }]
      })
      if (writes.length) await api('PUT', '/paydays/allocations', { writes })
      plan = await api<MonthPlan>('GET', `/months/${ym}/plan`)
    }

    const paydays = [...plan.paydays].sort((a, b) => a.date.localeCompare(b.date))
    for (const [i, d] of paydays.entries()) {
      if (d.date > TODAY) continue
      // Income came in as expected (give or take a little overtime).
      for (const inc of d.income) {
        const actual = inc.expectedCents + (rand() < 0.3 ? dollars(Math.round(between(15, 90))) : 0)
        await api('PUT', `/paydays/${d.id}/income/${inc.incomeSourceId}`, { actualCents: actual })
      }

      // Spending lands before the next payday, inside this month (the API requires it), and not in the future.
      const nextDate = paydays[i + 1]?.date ?? addDays(d.date, 7)
      const lastDay = [addDays(nextDate, -1), monthEnd(ym), TODAY].sort()[0]
      const span = Math.max(0, Math.round((Date.parse(lastDay) - Date.parse(d.date)) / 86_400_000))
      const dayIn = () => addDays(d.date, Math.floor(rand() * (span + 1)))

      for (const a of plan.allocations.filter((x) => x.paydayId === d.id && x.plannedCents > 0)) {
        if (saved.has(a.payeeId)) continue
        const v = variable[a.payeeId]
        if (!v) {
          // Fixed bill: paid in full, usually in the first couple of days.
          const date = addDays(d.date, Math.min(span, Math.floor(rand() * 3)))
          await api('POST', '/transactions', { date, payeeId: a.payeeId, amountCents: a.plannedCents, paydayId: d.id })
          continue
        }
        const n = v.parts[0] + Math.floor(rand() * (v.parts[1] - v.parts[0] + 1))
        if (!n) continue
        const total = Math.round(a.plannedCents * between(0.78, 1.12))
        let remaining = total
        for (let k = 0; k < n; k++) {
          const amount = k === n - 1 ? remaining : Math.round((total / n) * between(0.7, 1.3))
          remaining -= amount
          if (amount <= 0) continue
          await api('POST', '/transactions', { date: dayIn(), payeeId: a.payeeId, amountCents: amount, memo: pick(v.memos), paydayId: d.id })
        }
      }
    }
  }

  // A few spends out of sinking funds.
  const spend = async (date: ISODate, payeeId: number, amount: number, memo: string) => {
    if (date <= TODAY) await api('POST', '/transactions', { date, payeeId, amountCents: dollars(amount), memo })
  }
  await spend('2026-10-21', P.medical.id, 85, 'Urgent care copay')
  await spend('2026-11-28', P.christmas.id, 186.4, 'Black Friday gifts')
  await spend('2026-12-05', P.christmas.id, 64.99, 'Gifts for the kids')
  await spend('2026-11-14', P.emergency.id, 240, 'Tire replacement')

  const count = (t: string) => (sqlite.prepare(`select count(*) n from ${t}`).get() as { n: number }).n
  console.log(
    `Demo budget written to ${target}\n` +
      `  ${count('payees')} payees, ${count('paydays')} paydays, ${count('transactions')} transactions, ${count('debts')} debts`,
  )
  sqlite.close()
}

main().catch((e) => {
  console.error(e)
  sqlite.close()
  process.exit(1)
})
