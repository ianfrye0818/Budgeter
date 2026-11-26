import type { ReactNode } from 'react'

import { Card, CardContent } from '@/components/ui/card'
import { cn } from '@/lib/utils'

/** Label · value · supporting line. Values use proportional figures (they don't align in a column). */
export function StatTile({
  label,
  value,
  sub,
  valueClassName,
  className,
}: {
  label: string
  value: ReactNode
  sub?: ReactNode
  valueClassName?: string
  className?: string
}) {
  return (
    <Card className={cn('py-4', className)}>
      <CardContent className="space-y-0.5 px-4">
        <div className="text-xs text-muted-foreground">{label}</div>
        <div className={cn('text-xl font-semibold tracking-tight', valueClassName)}>{value}</div>
        {sub && <div className="text-xs text-muted-foreground">{sub}</div>}
      </CardContent>
    </Card>
  )
}
