import { TriangleAlert } from 'lucide-react'

import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { formatCents } from '@shared/money'
import type { Payee } from '@shared/types'

/** Why we expected this amount, in the payee's own terms. */
function expectation(payee: Payee, expected: number, paydayCount: number) {
  if (payee.defaultMode === 'per_payday') {
    return `${formatCents(payee.defaultAmountCents)} each payday × ${paydayCount} = ${formatCents(expected)}`
  }
  if (payee.defaultMode === 'periodic') {
    return payee.billPlan === 'save'
      ? `${formatCents(expected)} a month toward ${formatCents(payee.defaultAmountCents)}`
      : `${formatCents(expected)} is due this month`
  }
  return `usually ${formatCents(expected)} a month`
}

/**
 * Amber triangle shown when a payee's plan for the month is less than its
 * setup expects. The text is a tooltip (on hover or keyboard focus) and the
 * button's accessible name, so it doesn't rely on color.
 */
export function ShortfallWarning({
  payee,
  planned,
  expected,
  paydayCount,
}: {
  payee: Payee
  planned: number
  expected: number
  paydayCount: number
}) {
  const message = planned
    ? `${payee.name}: ${expectation(payee, expected, paydayCount)}, but only ${formatCents(planned)} is planned (${formatCents(expected - planned)} short).`
    : `${payee.name}: ${expectation(payee, expected, paydayCount)}, but nothing is planned this month.`
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={message}
          className="inline-flex shrink-0 rounded text-warning outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
        >
          <TriangleAlert className="size-3.5" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="left" className="max-w-64 text-left">
        {message}
      </TooltipContent>
    </Tooltip>
  )
}
