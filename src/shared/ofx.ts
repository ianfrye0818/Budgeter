/**
 * Reading OFX / QFX statement downloads (Apple Card, most banks' "Quicken
 * Web Connect" files). QFX is OFX with an Intuit sign-on block.
 *
 * Handles both OFX 1.x (SGML: leaf tags such as <NAME>Coffee are not
 * closed) and OFX 2.x (XML). Bank (STMTRS) and credit card (CCSTMTRS)
 * statements are read; a file can hold several accounts.
 *
 * TRNAMT is in the account's own sign: negative = money out / a charge.
 */
import { isValidISODate, type ISODate } from './dates'
import { dollarsToCents } from './money'

export type OfxTransaction = {
  /** FITID, or a stand-in made from the row when the bank left it out. */
  fitId: string
  date: ISODate
  amountCents: number
  name: string
  memo: string
  checkNumber: string | null
  type: string
}

export type OfxStatement = {
  /** Identifies the account across files: kind, bank id and account id. */
  key: string
  type: 'bank' | 'credit'
  /** Bank's account type (CHECKING, SAVINGS, CREDITLINE, ...), if given. */
  accountType: string | null
  /** Last 4 of the account id. */
  mask: string
  transactions: OfxTransaction[]
  ledgerBalanceCents: number | null
  ledgerBalanceDate: ISODate | null
}

export type OfxParse = { statements: OfxStatement[]; error?: string }

type OfxNode = { name: string; value: string | null; children: OfxNode[] }

/** Leaf tags that banks sometimes send empty (<MEMO>): never treat them as aggregates. */
const LEAVES = new Set(['NAME', 'MEMO', 'CHECKNUM', 'REFNUM', 'PAYEEID', 'SIC', 'FITID', 'TRNTYPE', 'TRNAMT', 'DTPOSTED', 'DTUSER', 'DTAVAIL', 'BANKID', 'BRANCHID', 'ACCTID', 'ACCTTYPE', 'BALAMT', 'DTASOF', 'CURDEF'])

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
const decode = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      return Number.isFinite(code) ? String.fromCodePoint(code) : m
    }
    return ENTITIES[e.toLowerCase()] ?? m
  })

/** Build a tree from OFX tags, closing SGML leaf elements implicitly. */
function parseTree(text: string): OfxNode | null {
  const start = text.search(/<OFX>/i)
  if (start < 0) return null
  const root: OfxNode = { name: 'ROOT', value: null, children: [] }
  const stack: OfxNode[] = [root]
  const re = /<(\/?)([A-Za-z0-9_.]+)[^>]*>([^<]*)/g
  re.lastIndex = start
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const [, closing, rawName, rawText] = m
    const name = rawName.toUpperCase()
    const value = rawText.trim()
    if (closing) {
      // Close back to the matching aggregate; a stray close tag (e.g. an XML
      // leaf's </NAME>) matches nothing open and is ignored.
      const i = stack.map((n) => n.name).lastIndexOf(name)
      if (i > 0) stack.length = i
      continue
    }
    const node: OfxNode = { name, value: value ? decode(value) : null, children: [] }
    stack.at(-1)!.children.push(node)
    if (!value && !LEAVES.has(name)) stack.push(node) // An aggregate: children follow.
  }
  return root
}

const child = (n: OfxNode | undefined, name: string) => n?.children.find((c) => c.name === name)
const text = (n: OfxNode | undefined, name: string) => child(n, name)?.value ?? ''

function findAll(n: OfxNode, names: string[], out: OfxNode[] = []) {
  for (const c of n.children) {
    if (names.includes(c.name)) out.push(c)
    else findAll(c, names, out)
  }
  return out
}

/** "20261114120000.000[-5:EST]" -> "2026-11-14". */
export function parseOfxDate(s: string): ISODate | null {
  const m = /^(\d{4})(\d{2})(\d{2})/.exec(s.trim())
  if (!m) return null
  const iso = `${m[1]}-${m[2]}-${m[3]}`
  return isValidISODate(iso) ? iso : null
}

/** "-42.50", "+1,234.56", "42,50" (comma decimal) -> cents. No arithmetic. */
export function parseOfxAmount(s: string): number | null {
  let t = s.trim().replace(/\s/g, '')
  // A lone comma with 1-2 digits after it is a decimal comma.
  if (!t.includes('.') && /,\d{1,2}$/.test(t)) t = t.replace(',', '.')
  t = t.replace(/,/g, '')
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(t)) return null
  return dollarsToCents(Number(t))
}

export function parseOfx(input: string): OfxParse {
  const tree = parseTree(input)
  if (!tree) return { statements: [], error: 'This doesn’t look like an OFX or QFX file.' }

  const statements: OfxStatement[] = []
  for (const stmt of findAll(tree, ['STMTRS', 'CCSTMTRS'])) {
    const credit = stmt.name === 'CCSTMTRS'
    const from = child(stmt, credit ? 'CCACCTFROM' : 'BANKACCTFROM')
    const acctId = text(from, 'ACCTID')
    if (!acctId) continue
    const bankId = text(from, 'BANKID')
    const accountType = text(from, 'ACCTTYPE') || null

    const seen = new Map<string, number>()
    const transactions: OfxTransaction[] = []
    for (const t of child(stmt, 'BANKTRANLIST')?.children.filter((c) => c.name === 'STMTTRN') ?? []) {
      const date = parseOfxDate(text(t, 'DTPOSTED')) ?? parseOfxDate(text(t, 'DTUSER'))
      const amountCents = parseOfxAmount(text(t, 'TRNAMT'))
      if (!date || amountCents === null) continue
      const name = text(t, 'NAME') || text(child(t, 'PAYEE'), 'NAME') || text(t, 'MEMO')
      const memo = text(t, 'MEMO')
      let fitId = text(t, 'FITID')
      if (!fitId) {
        // No bank id: identify the row by its contents, numbering repeats.
        const base = `nofitid:${date}|${amountCents}|${name.toLowerCase()}`
        const n = (seen.get(base) ?? 0) + 1
        seen.set(base, n)
        fitId = `${base}#${n}`
      }
      transactions.push({
        fitId,
        date,
        amountCents,
        name,
        memo: memo === name ? '' : memo,
        checkNumber: text(t, 'CHECKNUM') || null,
        type: text(t, 'TRNTYPE'),
      })
    }

    const ledger = child(stmt, 'LEDGERBAL')
    statements.push({
      key: `${credit ? 'cc' : 'bank'}:${bankId}:${acctId}`,
      type: credit ? 'credit' : 'bank',
      accountType,
      mask: acctId.slice(-4),
      transactions,
      ledgerBalanceCents: ledger ? parseOfxAmount(text(ledger, 'BALAMT')) : null,
      ledgerBalanceDate: ledger ? parseOfxDate(text(ledger, 'DTASOF')) : null,
    })
  }
  if (!statements.length) return { statements, error: 'No bank or credit card statements were found in this file.' }
  return { statements }
}
