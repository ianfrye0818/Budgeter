import { ChevronLeft, ChevronRight } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { addMonths, currentMonth, formatMonth, type YearMonth } from '@shared/dates'

import { useMonths } from './api'

/** ← Month → navigation with a dropdown of months you've budgeted. */
export function MonthSwitcher({ month, onChange }: { month: YearMonth; onChange: (ym: YearMonth) => void }) {
  const { data: months = [] } = useMonths()
  const today = currentMonth()
  // Always offer the current month, the one shown, and next month alongside existing ones.
  const options = [...new Set([...months.map((m) => m.id), month, today, addMonths(today, 1)])].sort().reverse()

  return (
    <div className="flex items-center gap-1">
      <Button variant="outline" size="icon" aria-label="Previous month" onClick={() => onChange(addMonths(month, -1))}>
        <ChevronLeft />
      </Button>
      <Select value={month} onValueChange={onChange}>
        <SelectTrigger className="w-44 font-medium" aria-label="Month">
          <SelectValue>{formatMonth(month)}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {options.map((ym) => (
            <SelectItem key={ym} value={ym}>
              {formatMonth(ym)}
              {!months.some((m) => m.id === ym) && <span className="text-xs text-muted-foreground">not started</span>}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button variant="outline" size="icon" aria-label="Next month" onClick={() => onChange(addMonths(month, 1))}>
        <ChevronRight />
      </Button>
      {month !== today && (
        <Button variant="ghost" onClick={() => onChange(today)}>
          This month
        </Button>
      )}
    </div>
  )
}
