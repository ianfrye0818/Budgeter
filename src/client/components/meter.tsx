import { cn } from '@/lib/utils'

/**
 * Actual against a planned limit. Track is a lighter step of the fill's hue;
 * going over switches the fill to the destructive color. Callers pair "over"
 * with a text label so it never relies on color alone.
 */
export function Meter({
  value,
  max,
  over: overProp,
  className,
}: {
  value: number
  max: number
  /** Force the "over" style (e.g. over plan so far even though the month isn't used up). */
  over?: boolean
  className?: string
}) {
  const over = overProp ?? value > max
  const ratio = max > 0 ? Math.min(value / max, 1) : value > 0 ? 1 : 0
  return (
    <div
      className={cn('h-2 w-full overflow-hidden rounded-full', over ? 'bg-destructive/20' : 'bg-chart-1/15', className)}
      role="meter"
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
    >
      <div
        className={cn('h-full rounded-full transition-[width]', over ? 'bg-destructive' : 'bg-chart-1')}
        style={{ width: `${ratio * 100}%` }}
      />
    </div>
  )
}
