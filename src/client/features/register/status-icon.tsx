import { CircleAlert, Pencil } from 'lucide-react'

import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import type { RegisterEntry } from '@shared/types'

import { STATUS_TEXT } from './format'

/**
 * Quicken's review icons: orange pencil = typed in, blue pencil = matched to
 * a download, blue dot = new download. Reviewed entries have none.
 */
export function StatusIcon({ entry, className }: { entry: Pick<RegisterEntry, 'reviewStatus' | 'bankRemoved'>; className?: string }) {
  if (entry.bankRemoved) {
    return (
      <Tip text="The bank withdrew this transaction">
        <CircleAlert className={cn('size-4 text-destructive', className)} />
      </Tip>
    )
  }
  if (entry.reviewStatus === 'reviewed') return <span className={cn('inline-block size-4', className)} />
  const icon =
    entry.reviewStatus === 'new' ? (
      <span className={cn('inline-flex size-4 items-center justify-center', className)}>
        <span className="size-2.5 rounded-full bg-sky-500" />
      </span>
    ) : (
      <Pencil className={cn('size-4', entry.reviewStatus === 'manual' ? 'text-warning' : 'text-sky-500', className)} />
    )
  return <Tip text={STATUS_TEXT[entry.reviewStatus]}>{icon}</Tip>
}

function Tip({ text, children }: { text: string; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span role="img" aria-label={text} className="inline-flex">
          {children}
        </span>
      </TooltipTrigger>
      <TooltipContent>{text}</TooltipContent>
    </Tooltip>
  )
}
