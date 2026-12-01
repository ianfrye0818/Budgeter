/** Loose key for matching names across sources: lowercase alphanumerics only. "Food*" / "food" / "F-o-o-d" all match. */
export function nameKey(s: string) {
  return s
    .replace(/[’‘]/g, "'")
    .replace(/\*+$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
}
