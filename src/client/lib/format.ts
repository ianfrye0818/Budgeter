import { formatDate } from '@shared/dates'

/** 1 -> "1st", 22 -> "22nd". */
export function ordinal(n: number) {
  const mod100 = n % 100
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`
  const suffix = { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] ?? 'th'
  return `${n}${suffix}`
}

export function plural(n: number, word: string, pluralWord = `${word}s`) {
  return `${n} ${n === 1 ? word : pluralWord}`
}

const shortMonth = (m: number) =>
  new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' }).format(Date.UTC(2026, m - 1, 1))

type Schedule = {
  defaultMode: string
  intervalMonths: number
  dueMonth: number | null
  dueDay: number | null
  goalDate?: string | null
}

/** Suffix after an amount: "/mo", "/payday", "/yr", " every 6 mo", " goal". */
export function amountSuffix(p: Pick<Schedule, 'defaultMode' | 'intervalMonths'>) {
  if (p.defaultMode === 'goal') return ' goal'
  if (p.defaultMode === 'per_payday') return '/payday'
  if (p.defaultMode === 'periodic') return p.intervalMonths === 12 ? '/yr' : ` every ${p.intervalMonths} mo`
  return '/mo'
}

/** When a payee is due, in words: "Due the 15th", "Due Mar 15", "Due Mar, Jul, Nov 15", or "By Jun 1, 2027". */
export function dueLabel(p: Schedule, dueMonths: number[]) {
  if (p.defaultMode === 'goal') {
    return p.goalDate ? `By ${formatDate(p.goalDate, { month: 'short', day: 'numeric', year: 'numeric' })}` : 'No date'
  }
  if (p.defaultMode === 'periodic' && dueMonths.length) {
    return `Due ${dueMonths.map(shortMonth).join(', ')}${p.dueDay ? ` ${p.dueDay}` : ''}`
  }
  return p.dueDay ? `Due the ${ordinal(p.dueDay)}` : null
}
