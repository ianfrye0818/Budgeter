/**
 * Reading a Quicken transaction export (CSV).
 *
 * The recommended custom report columns are:
 *   Date, Account, Payee, Category, Memo, Amount   (spending negative)
 * but the reader also copes with Quicken's usual report extras: title lines
 * above the header, totals/blank lines below, "$1,234.56" or "(12.00)"
 * amounts, M/D/YY dates and common column-name synonyms.
 */
import { parseCsv } from './csv'
import { isValidISODate, toISO, type ISODate } from './dates'
import { parseMoney } from './money'

export const STANDARD_COLUMNS = ['Date', 'Account', 'Payee', 'Category', 'Memo', 'Amount'] as const

export const STANDARD_EXAMPLE = [
  STANDARD_COLUMNS.join(','),
  '11/14/2026,Citi Costco,Costco,Food:Groceries,,-187.42',
  '11/14/2026,Acme Bank,City Power,Bills:Utilities,November bill,-98.76',
  '11/13/2026,Acme Bank,Jamie Paycheck,Income:Salary,,900.00',
  '11/15/2026,Acme Bank,Transfer to Savings,[Savings],,-50.00',
].join('\n')

type Field = 'date' | 'account' | 'payee' | 'category' | 'memo' | 'amount'

const SYNONYMS: Record<Field, string[]> = {
  date: ['date', 'transaction date', 'posted date'],
  account: ['account', 'account name'],
  payee: ['payee', 'description', 'name', 'merchant'],
  category: ['category', 'category name'],
  memo: ['memo', 'notes', 'note', 'memo/notes'],
  amount: ['amount', 'amt'],
}

export type QuickenRow = {
  /** 1-based line number in the file, for messages. */
  line: number
  date: ISODate
  account: string
  payee: string
  category: string
  memo: string
  /** As Quicken has it: negative = money out, positive = money in. */
  amountCents: number
}

export type QuickenParse = {
  rows: QuickenRow[]
  columns: Partial<Record<Field, string>>
  /** Lines that looked like data but couldn't be read. */
  skipped: { line: number; reason: string }[]
  error?: string
}

/** "11/6/26", "11/06/2026", "2026-11-06" -> "2026-11-06". */
export function parseQuickenDate(s: string): ISODate | null {
  const t = s.trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return isValidISODate(t) ? t : null
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(t)
  if (!m) return null
  const year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])
  const iso = toISO(year, Number(m[1]), Number(m[2]))
  return isValidISODate(iso) ? iso : null
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ')

export function parseQuicken(text: string): QuickenParse {
  const table = parseCsv(text)

  // The header is the first row that names a date and an amount column.
  const headerIndex = table.findIndex((r) => {
    const cells = r.map(norm)
    return SYNONYMS.date.some((s) => cells.includes(s)) && SYNONYMS.amount.some((s) => cells.includes(s))
  })
  if (headerIndex < 0) {
    return { rows: [], columns: {}, skipped: [], error: 'Couldn’t find a header row with Date and Amount columns.' }
  }
  const header = table[headerIndex].map(norm)
  const index: Partial<Record<Field, number>> = {}
  const columns: Partial<Record<Field, string>> = {}
  for (const field of Object.keys(SYNONYMS) as Field[]) {
    const i = header.findIndex((h) => SYNONYMS[field].includes(h))
    if (i >= 0) {
      index[field] = i
      columns[field] = table[headerIndex][i].trim()
    }
  }
  if (index.category === undefined) {
    return { rows: [], columns, skipped: [], error: 'The file needs a Category column to map from.' }
  }

  const rows: QuickenRow[] = []
  const skipped: QuickenParse['skipped'] = []
  const cell = (r: string[], f: Field) => (index[f] === undefined ? '' : (r[index[f]!] ?? '').trim())
  // Reports grouped by payee (or category/account) name the group once, on a
  // line of its own ("Hulu",,,,,,), and leave that column blank on the rows
  // under it. Carry the group name down to those rows.
  const GROUPABLE: Field[] = ['payee', 'category', 'account']
  const group: Partial<Record<Field, string>> = {}

  table.slice(headerIndex + 1).forEach((r, i) => {
    const line = headerIndex + 2 + i
    const filled = r.flatMap((c, col) => (c.trim() ? [col] : []))
    if (!filled.length) return
    if (filled.length === 1) {
      const field = GROUPABLE.find((f) => index[f] === filled[0])
      if (field) group[field] = r[filled[0]].trim()
      return
    }
    const rawDate = cell(r, 'date')
    // Totals, subtotals and section labels in reports have no date
    // (or a label like "Grand Total" where the date would be).
    if (!/\d/.test(rawDate)) return
    const date = parseQuickenDate(rawDate)
    if (!date) return skipped.push({ line, reason: `unreadable date "${rawDate}"` })
    const amount = parseMoney(cell(r, 'amount'))
    if (amount === null) return skipped.push({ line, reason: `unreadable amount "${cell(r, 'amount')}"` })
    if (amount === 0) return
    rows.push({
      line,
      date,
      account: cell(r, 'account') || (group.account ?? ''),
      payee: cell(r, 'payee') || (group.payee ?? ''),
      category: cell(r, 'category') || (group.category ?? ''),
      memo: cell(r, 'memo'),
      amountCents: amount,
    })
  })

  return { rows, columns, skipped }
}

/**
 * Stable identity for a row, so importing the same export twice doesn't
 * duplicate it. Identical rows (two $5 coffees the same day) are told apart
 * by how many times they've appeared so far in the file.
 */
export function fingerprints(rows: QuickenRow[]): string[] {
  const seen = new Map<string, number>()
  return rows.map((r) => {
    const base = [r.date, r.amountCents, r.account, r.payee, r.category, r.memo].map((v) => String(v).toLowerCase()).join('|')
    const n = (seen.get(base) ?? 0) + 1
    seen.set(base, n)
    return `${base}#${n}`
  })
}

/** Quicken marks transfers between accounts as [Account Name]. */
export const isTransferCategory = (category: string) => /^\[.*\]$/.test(category.trim())
