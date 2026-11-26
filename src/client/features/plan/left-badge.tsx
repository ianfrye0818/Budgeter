import { CircleCheck, CircleAlert, CircleMinus } from 'lucide-react'

import { cn } from '@/lib/utils'
import { formatCents } from '@shared/money'

/** "Left to assign" status: zeroed (green), money left (amber), over (red). */
export function LeftBadge({ cents, className }: { cents: number; className?: string }) {
  const state = cents === 0 ? 'zero' : cents > 0 ? 'left' : 'over'
  const Icon = { zero: CircleCheck, left: CircleMinus, over: CircleAlert }[state]
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap tabular-nums',
        state === 'zero' && 'bg-success/15 text-success',
        state === 'left' && 'bg-warning/15 text-warning',
        state === 'over' && 'bg-destructive/15 text-destructive',
        className,
      )}
      title={
        state === 'zero'
          ? 'Every dollar has a job'
          : state === 'left'
            ? 'Still to assign'
            : 'Assigned more than this payday brings in'
      }
    >
      <Icon className="size-3.5" />
      {state === 'zero' ? 'Zeroed' : state === 'left' ? `${formatCents(cents)} left` : `${formatCents(-cents)} over`}
    </span>
  )
}
