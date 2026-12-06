import { CircleArrowUp, CircleCheck, TriangleAlert } from 'lucide-react'

import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { formatDate } from '@shared/dates'
import { formatCents } from '@shared/money'
import type { FundMonthCheck } from '@shared/planning'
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

/** Hover text for a savings goal that's fully funded (or past it). */
function targetMessage(payee: Payee, c: FundMonthCheck) {
  const sum = c.carriedCents
    ? `${formatCents(c.carriedCents)} saved + ${formatCents(c.plannedCents)} planned = ${formatCents(c.carriedCents + c.plannedCents)}`
    : `${formatCents(c.plannedCents)} planned`
  const goal = `goal ${formatCents(c.fullCents)}${payee.goalDate ? ` by ${formatDate(payee.goalDate, { month: 'short', day: 'numeric', year: 'numeric' })}` : ''}`
  if (c.overCents > 0) {
    return `${payee.name} is fully funded (${goal}). ${sum}, ${formatCents(c.overCents)} past the goal. You could plan ${formatCents(c.overCents)} less and use it elsewhere.`
  }
  return `${payee.name} is fully funded (${goal}). ${sum}.`
}

/** Hover text for a sinking fund that's short of full or over it. */
function fundMessage(payee: Payee, c: FundMonthCheck, paydayCount: number) {
  if (c.kind === 'target') return targetMessage(payee, c)
  const full =
    c.kind === 'goal'
      ? `saving ${formatCents(c.expectedCents)} a month toward ${formatCents(c.fullCents)}`
      : `a full month is ${expectation(payee, c.fullCents, paydayCount)}`
  const sum = c.carriedCents
    ? `${formatCents(c.carriedCents)} ${c.kind === 'goal' ? 'saved' : c.carriedCents < 0 ? 'overspent last month' : 'carried over'} + ${formatCents(c.plannedCents)} planned = ${formatCents(c.carriedCents + c.plannedCents)}`
    : `${formatCents(c.plannedCents)} planned`
  if (c.overCents > 0) {
    const where = c.kind === 'goal' ? `past ${formatCents(c.fullCents)}` : 'over a full month'
    return `${payee.name}: ${full}. ${sum}, ${formatCents(c.overCents)} ${where}. You could plan ${formatCents(c.overCents)} less and use it elsewhere.`
  }
  return `${payee.name}: ${full}. ${sum}, ${formatCents(c.shortCents)} short${c.carriedCents ? ` (${formatCents(c.neededCents)} needed this month)` : ''}.`
}

/**
 * A sinking fund's month check (D78): amber triangle when the plan leaves it
 * short of full, an arrow when the plan pushes it past full. A savings goal
 * shows a blue check once it's fully funded (D79).
 */
export function FundWarning({ payee, check, paydayCount }: { payee: Payee; check: FundMonthCheck; paydayCount: number }) {
  const over = check.overCents > 0
  const blue = over || (check.kind === 'target' && check.funded)
  const message = fundMessage(payee, check, paydayCount)
  const Icon = over ? CircleArrowUp : blue ? CircleCheck : TriangleAlert
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={message}
          className={`inline-flex shrink-0 rounded outline-none focus-visible:ring-2 focus-visible:ring-ring/60 ${blue ? 'text-sky-600 dark:text-sky-400' : 'text-warning'}`}
        >
          <Icon className="size-3.5" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="left" className="max-w-72 text-left">
        {message}
      </TooltipContent>
    </Tooltip>
  )
}
