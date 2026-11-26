/**
 * Parser for the original "Monthly Zero Budget.xlsx".
 *
 * Month tabs ("November 2026"):
 *   row 4      payday dates (whichever columns hold dates)
 *   row 5      income for each payday column
 *   column A   category headers and payee names; a payee row has the running
 *              "remaining" formula in the column right after the first payday
 *   payday col planned amount for that payee on that payday
 *   "Bill" panel (Bill / Amount / Account [/ Due]) maps payees to accounts
 *
 * "Debt Snowball" tab: dated blocks of Item / Total Payoff / Minimum Payment.
 *
 * Layout differs between tabs (October uses 2-column payday groups and a
 * shifted panel), so nothing here relies on fixed columns.
 */
import ExcelJS from 'exceljs'

import { dollarsToCents } from '@shared/money'

export type ParsedAllocation = { payee: string; cents: number }
export type ParsedPayday = { date: string; incomeCents: number; allocations: ParsedAllocation[] }
export type ParsedMonth = { id: string; sheet: string; paydays: ParsedPayday[] }
export type ParsedPayee = {
  name: string
  category: string
  account: string | null
  dueDay: number | null
  isFund: boolean
  defaultAmountCents: number
  defaultMode: 'monthly' | 'per_payday'
  /** Position in the most recent sheet it appears in. */
  order: number
}
export type ParsedDebt = { name: string; minPaymentCents: number; snapshots: { date: string; balanceCents: number }[] }
export type ParsedWorkbook = {
  months: ParsedMonth[]
  categories: string[]
  payees: ParsedPayee[]
  accounts: string[]
  debts: ParsedDebt[]
  warnings: string[]
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
const LEADING_CATEGORY = 'Giving'

/** Template rows nobody filled in. Kept only if they have amounts somewhere. */
const PLACEHOLDER = /^(misc\s*\d*|other\s*_*|_+)$/i

type Cell = ExcelJS.CellValue

/** The displayed value of a cell: formula results, rich text joined, errors as null. */
function value(cell: Cell): string | number | Date | null {
  if (cell === null || cell === undefined) return null
  if (cell instanceof Date || typeof cell === 'number' || typeof cell === 'string') return cell
  if (typeof cell === 'boolean') return null
  if ('richText' in cell) return cell.richText.map((t) => t.text).join('')
  if ('error' in cell) return null
  if ('formula' in cell || 'sharedFormula' in cell) {
    const result = (cell as { result?: unknown }).result
    if (result instanceof Date || typeof result === 'number' || typeof result === 'string') return result
    return null
  }
  if ('text' in cell) return String(cell.text)
  return null
}

function formula(cell: Cell): string | null {
  if (cell && typeof cell === 'object' && 'formula' in cell && typeof cell.formula === 'string') return cell.formula
  if (cell && typeof cell === 'object' && 'sharedFormula' in cell) return String(cell.sharedFormula)
  return null
}

const text = (cell: Cell) => {
  const v = value(cell)
  return typeof v === 'string' ? v.trim() : v === null ? '' : String(v)
}

const num = (cell: Cell) => {
  const v = value(cell)
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

/** Excel dates have no time zone; exceljs gives them as UTC midnight. */
function isoDate(d: Date) {
  return d.toISOString().slice(0, 10)
}

/** "Food*" -> "Food", "Jamie’s Car" -> "Jamie's Car". */
export function cleanName(s: string) {
  return s.replace(/[’‘]/g, "'").replace(/\*+$/, '').replace(/\s+/g, ' ').trim()
}

/** Loose key for matching names across sheets and the database. */
export function nameKey(s: string) {
  return cleanName(s).toLowerCase().replace(/[^a-z0-9]/g, '')
}

function monthIdFromSheet(name: string): string | null {
  const m = /^([A-Za-z]+)\s+(\d{4})$/.exec(name.trim())
  if (!m) return null
  const i = MONTHS.indexOf(m[1].toLowerCase())
  return i < 0 ? null : `${m[2]}-${String(i + 1).padStart(2, '0')}`
}

/** "1st", "14th" -> 1, 14. Anything fancier ("8th (iCloud) | 15th …") -> null. */
function parseDueDay(s: string) {
  const m = /^(\d{1,2})(st|nd|rd|th)?$/i.exec(s.trim())
  const n = m ? Number(m[1]) : NaN
  return n >= 1 && n <= 31 ? n : null
}

type SheetRow = { row: number; name: string; category: string; amounts: Map<string, number> }

type SheetParse = {
  month: ParsedMonth
  rows: SheetRow[]
  /** payee name -> account names (first is the default) */
  accounts: Map<string, string[]>
  dueDays: Map<string, number>
}

function parseMonthSheet(ws: ExcelJS.Worksheet, id: string, warnings: string[]): SheetParse | null {
  // Payday columns = columns in row 4 that hold dates.
  const paydayCols: { col: number; date: string }[] = []
  ws.getRow(4).eachCell({ includeEmpty: false }, (cell, col) => {
    // Date headers are merged across their column group; exceljs repeats the
    // value in every merged cell, so only take the top-left one.
    if (cell.isMerged && cell.master.address !== cell.address) return
    const v = value(cell.value)
    if (v instanceof Date) paydayCols.push({ col, date: isoDate(v) })
  })
  if (!paydayCols.length) {
    warnings.push(`${ws.name}: no payday dates found in row 4, skipped`)
    return null
  }
  const wrongMonth = paydayCols.filter((p) => !p.date.startsWith(id))
  if (wrongMonth.length) {
    warnings.push(`${ws.name}: ${wrongMonth.map((p) => p.date).join(', ')} not in ${id}, ignored`)
  }
  const cols = paydayCols.filter((p) => p.date.startsWith(id))
  const remainderCol = cols[0].col + 1

  // Category headers and payee rows in column A.
  const rows: SheetRow[] = []
  let category = LEADING_CATEGORY
  const lastRow = Math.min(ws.rowCount, 200)
  for (let r = 6; r <= lastRow; r++) {
    const label = cleanName(text(ws.getCell(r, 1).value))
    if (!label || /^notes?$/i.test(label)) continue
    const isPayee = formula(ws.getCell(r, remainderCol).value) !== null
    if (!isPayee) {
      category = label
      continue
    }
    const amounts = new Map<string, number>()
    for (const p of cols) {
      const n = num(ws.getCell(r, p.col).value)
      if (n) amounts.set(p.date, dollarsToCents(n))
    }
    rows.push({ row: r, name: label, category, amounts })
  }

  const paydays: ParsedPayday[] = cols.map((p) => ({
    date: p.date,
    incomeCents: dollarsToCents(num(ws.getCell(5, p.col).value) ?? 0),
    allocations: rows.flatMap((r) => (r.amounts.has(p.date) ? [{ payee: r.name, cents: r.amounts.get(p.date)! }] : [])),
  }))
  const noIncome = paydays.filter((p) => !p.incomeCents).length
  if (noIncome) warnings.push(`${ws.name}: ${noIncome} payday${noIncome > 1 ? 's have' : ' has'} no income entered`)

  // The Bill / Amount / Account panel.
  const accounts = new Map<string, string[]>()
  const dueDays = new Map<string, number>()
  let panel: { row: number; bill: number; account: number; due: number | null } | null = null
  for (let r = 3; r <= 6 && !panel; r++) {
    ws.getRow(r).eachCell({ includeEmpty: false }, (cell, col) => {
      if (panel || text(cell.value).toLowerCase() !== 'bill') return
      let account = col + 2
      let due: number | null = null
      for (let c = col + 1; c <= col + 5; c++) {
        for (const hr of [r, r - 1]) {
          const h = text(ws.getCell(hr, c).value).toLowerCase()
          if (h === 'account') account = c
          if (h === 'due') due = c
        }
      }
      panel = { row: r, bill: col, account, due }
    })
  }
  if (panel) {
    const { row, bill, account, due } = panel
    const byRow = new Map(rows.map((r) => [r.row, r.name]))
    for (let r = row + 1; r <= row + 60; r++) {
      const billCell = ws.getCell(r, bill).value
      const label = text(billCell).toLowerCase()
      if (label.startsWith('total')) break
      const f = formula(billCell)
      let payee: string | undefined
      if (f) {
        const ref = /^=?\$?A\$?(\d+)$/i.exec(f.trim())
        payee = ref ? byRow.get(Number(ref[1])) : undefined // #REF! and other formulas are skipped
      } else if (label) {
        payee = rows.find((x) => nameKey(x.name) === nameKey(label))?.name
      }
      if (!payee) continue
      const names = text(ws.getCell(r, account).value)
        .split('/')
        .map((s) => cleanName(s))
        .filter((s) => s && !/^(all|none|n\/a)$/i.test(s))
      if (names.length) accounts.set(payee, names)
      if (due) {
        const d = parseDueDay(text(ws.getCell(r, due).value))
        if (d) dueDays.set(payee, d)
      }
    }
  }

  return { month: { id, sheet: ws.name, paydays }, rows, accounts, dueDays }
}

function parseDebts(ws: ExcelJS.Worksheet): ParsedDebt[] {
  const debts = new Map<string, ParsedDebt>()
  const blocks: { date: string; row: number; col: number }[] = []
  ws.eachRow((row, r) => {
    row.eachCell({ includeEmpty: false }, (cell, col) => {
      if (text(cell.value).toLowerCase() !== 'date') return
      const d = value(ws.getCell(r, col + 1).value)
      if (d instanceof Date) blocks.push({ date: isoDate(d), row: r, col })
    })
  })
  blocks.sort((a, b) => a.date.localeCompare(b.date))
  const latest = blocks.at(-1)?.date

  for (const b of blocks) {
    for (let r = b.row + 2; r <= b.row + 25; r++) {
      const name = cleanName(text(ws.getCell(r, b.col).value))
      if (!name) continue
      if (/^total/i.test(name)) break
      const balance = num(ws.getCell(r, b.col + 1).value)
      const min = num(ws.getCell(r, b.col + 2).value) ?? 0
      if (balance === null) continue
      const key = nameKey(name)
      const debt = debts.get(key) ?? { name, minPaymentCents: 0, snapshots: [] }
      if (!debt.snapshots.some((s) => s.date === b.date)) {
        debt.snapshots.push({ date: b.date, balanceCents: dollarsToCents(balance) })
      }
      if (b.date === latest) debt.minPaymentCents = dollarsToCents(min)
      debts.set(key, debt)
    }
  }

  // Active debts = owed something in the latest block. Older history is kept as snapshots.
  return [...debts.values()]
    .map((d) => ({ ...d, snapshots: d.snapshots.sort((a, b) => a.date.localeCompare(b.date)) }))
    .filter((d) => {
      const last = d.snapshots.at(-1)
      return last && last.date === latest && last.balanceCents > 0
    })
}

export async function parseWorkbook(data: ArrayBuffer | Buffer): Promise<ParsedWorkbook> {
  const wb = new ExcelJS.Workbook()
  // exceljs' load() accepts a Node Buffer or ArrayBuffer at runtime; its type says Buffer.
  await wb.xlsx.load(data as unknown as Parameters<typeof wb.xlsx.load>[0])
  const warnings: string[] = []

  const sheets: SheetParse[] = []
  let debts: ParsedDebt[] = []
  for (const ws of wb.worksheets) {
    const id = monthIdFromSheet(ws.name)
    if (id) {
      const parsed = parseMonthSheet(ws, id, warnings)
      if (parsed) sheets.push(parsed)
    } else if (/debt/i.test(ws.name)) {
      debts = parseDebts(ws)
    }
  }
  sheets.sort((a, b) => a.month.id.localeCompare(b.month.id))

  // Payees: keep placeholders only if they were ever used. Later sheets win
  // for category, account, due day and typical amount.
  const used = new Set(sheets.flatMap((s) => s.rows.filter((r) => r.amounts.size).map((r) => nameKey(r.name))))
  const payees = new Map<string, ParsedPayee>()
  for (const s of sheets) {
    for (const [i, r] of s.rows.entries()) {
      const key = nameKey(r.name)
      if (PLACEHOLDER.test(r.name) && !used.has(key)) continue
      const prev = payees.get(key)
      const amounts = [...r.amounts.values()]
      const perPayday = amounts.length === s.month.paydays.length && amounts.length > 1 && amounts.every((a) => a === amounts[0])
      payees.set(key, {
        name: r.name,
        category: r.category,
        account: s.accounts.get(r.name)?.[0] ?? prev?.account ?? null,
        dueDay: s.dueDays.get(r.name) ?? prev?.dueDay ?? null,
        isFund: /\bfund\b/i.test(r.name),
        defaultAmountCents: amounts.length ? (perPayday ? amounts[0] : amounts.reduce((a, b) => a + b, 0)) : (prev?.defaultAmountCents ?? 0),
        defaultMode: amounts.length ? (perPayday ? 'per_payday' : 'monthly') : (prev?.defaultMode ?? 'monthly'),
        order: i,
      })
    }
  }

  // Placeholder names used in more than one category ("Misc 1") get the category appended.
  const months = sheets.map((s) => s.month)
  for (const s of sheets) {
    const seen = new Map<string, Set<string>>()
    for (const r of s.rows.filter((x) => x.amounts.size)) {
      seen.set(nameKey(r.name), (seen.get(nameKey(r.name)) ?? new Set()).add(r.category))
    }
    for (const [key, cats] of seen) {
      if (cats.size > 1 && payees.has(key)) {
        warnings.push(`${s.month.id}: "${payees.get(key)!.name}" appears in several categories; amounts are combined`)
      }
    }
  }

  const accountNames = new Map<string, string>()
  for (const s of sheets) for (const list of s.accounts.values()) for (const a of list) accountNames.set(nameKey(a), a)

  const categoryNames = new Map<string, string>()
  for (const p of payees.values()) categoryNames.set(nameKey(p.category), p.category)

  // Drop allocations for payees we skipped.
  for (const m of months) {
    for (const p of m.paydays) p.allocations = p.allocations.filter((a) => payees.has(nameKey(a.payee)))
  }

  return {
    months,
    categories: [...categoryNames.values()],
    payees: [...payees.values()],
    accounts: [...accountNames.values()],
    debts,
    warnings,
  }
}
