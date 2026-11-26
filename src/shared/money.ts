/**
 * Money helpers. All amounts are integer cents.
 */

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const usdWhole = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
})

/** 123456 -> "$1,234.56". `whole` drops cents: "$1,235". */
export function formatCents(cents: number, opts: { whole?: boolean; signed?: boolean } = {}) {
  const fmt = opts.whole ? usdWhole : usd
  const text = fmt.format(cents / 100)
  return opts.signed && cents > 0 ? `+${text}` : text
}

const plain = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** 123456 -> "1,234.56" (no currency sign), for dense grids. */
export function formatPlain(cents: number) {
  return plain.format(cents / 100)
}

/** 123456 -> "1234.56", for putting a value into an edit field. 0 -> "". */
export function centsToInput(cents: number | null | undefined) {
  if (!cents) return ''
  const sign = cents < 0 ? '-' : ''
  const abs = Math.abs(cents)
  const dollars = Math.floor(abs / 100)
  const rem = abs % 100
  return rem === 0 ? `${sign}${dollars}` : `${sign}${dollars}.${String(rem).padStart(2, '0')}`
}

/** Dollars (possibly fractional) -> cents, rounding half away from zero. */
export function dollarsToCents(dollars: number) {
  // toFixed(6) strips float noise first, so 1.005 -> 100.5 -> 101 (not 100.4999 -> 100).
  return Math.sign(dollars) * Math.round(Number((Math.abs(dollars) * 100).toFixed(6)))
}

/**
 * Parse what a user typed into a money field.
 *
 * Accepts "$1,234.56", "-12", "(12)" (accounting negative) and simple math
 * like "700+420", "1200/2" or "45*4" so it feels like a spreadsheet.
 * Returns cents, or null if the input is blank or not understandable.
 */
export function parseMoney(input: string): number | null {
  let s = input.trim()
  if (s === '') return null
  let negate = false
  if (/^\(.*\)$/.test(s)) {
    negate = true
    s = s.slice(1, -1)
  }
  s = s.replace(/[$,\s]/g, '')
  if (s === '') return null

  const value = evaluate(s)
  if (value === null || !Number.isFinite(value)) return null
  const cents = dollarsToCents(value)
  return negate ? -cents : cents
}

/** Tiny recursive-descent parser for + - * / and parentheses. No eval(). */
function evaluate(expr: string): number | null {
  let pos = 0
  const peek = () => expr[pos]

  function number(): number | null {
    const m = /^\d+\.?\d*|^\.\d+/.exec(expr.slice(pos))
    if (!m) return null
    pos += m[0].length
    return Number(m[0])
  }

  function factor(): number | null {
    if (peek() === '-') {
      pos++
      const v = factor()
      return v === null ? null : -v
    }
    if (peek() === '+') {
      pos++
      return factor()
    }
    if (peek() === '(') {
      pos++
      const v = sum()
      if (peek() !== ')') return null
      pos++
      return v
    }
    return number()
  }

  function product(): number | null {
    let v = factor()
    while (v !== null && (peek() === '*' || peek() === '/')) {
      const op = expr[pos++]
      const rhs = factor()
      if (rhs === null) return null
      if (op === '/' && rhs === 0) return null
      v = op === '*' ? v * rhs : v / rhs
    }
    return v
  }

  function sum(): number | null {
    let v = product()
    while (v !== null && (peek() === '+' || peek() === '-')) {
      const op = expr[pos++]
      const rhs = product()
      if (rhs === null) return null
      v = op === '+' ? v + rhs : v - rhs
    }
    return v
  }

  const result = sum()
  return pos === expr.length ? result : null
}

/**
 * Split an amount into `parts` pieces that add back up exactly.
 * Leftover cents go to the first pieces: splitEvenly(1001, 2) -> [501, 500].
 */
export function splitEvenly(totalCents: number, parts: number): number[] {
  if (parts <= 0) return []
  const sign = totalCents < 0 ? -1 : 1
  const abs = Math.abs(totalCents)
  const base = Math.floor(abs / parts)
  const extra = abs % parts
  return Array.from({ length: parts }, (_, i) => sign * (base + (i < extra ? 1 : 0)))
}

export function sumCents(values: Iterable<number | null | undefined>) {
  let total = 0
  for (const v of values) total += v ?? 0
  return total
}
