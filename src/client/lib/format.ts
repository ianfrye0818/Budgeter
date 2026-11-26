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

/** When a payee is due, in words: "Due the 15th", or "Due Mar 15" for yearly bills. */
export function dueLabel(p: { defaultMode: string; dueMonth: number | null; dueDay: number | null }) {
  if (p.defaultMode === 'yearly' && p.dueMonth) {
    const month = new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' }).format(Date.UTC(2026, p.dueMonth - 1, 1))
    return `Due ${month}${p.dueDay ? ` ${p.dueDay}` : ''}`
  }
  return p.dueDay ? `Due the ${ordinal(p.dueDay)}` : null
}
