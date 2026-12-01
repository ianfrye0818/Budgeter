import { ChevronsUpDown, Plus } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'

export type SearchOption = { value: string; label: string }
export type SearchGroup = { label?: string; options: SearchOption[] }

/** Plain substring match on the option and its group name ("util" finds every Utilities payee). */
function matches(_value: string, search: string, keywords?: string[]) {
  const q = search.trim().toLowerCase()
  return !q || (keywords ?? []).some((k) => k.toLowerCase().includes(q)) ? 1 : 0
}

/**
 * A dropdown you can type into: a button that opens a searchable list. Use it
 * instead of Select when the list can get long (payees, import targets).
 */
export function SearchSelect({
  value,
  onChange,
  groups,
  placeholder = 'Choose…',
  searchPlaceholder = 'Search…',
  emptyText = 'Nothing matches.',
  id,
  ariaLabel,
  className,
  onCreate,
  createLabel = 'New',
}: {
  value: string
  onChange: (value: string) => void
  groups: SearchGroup[]
  placeholder?: string
  searchPlaceholder?: string
  emptyText?: string
  id?: string
  ariaLabel?: string
  className?: string
  /** Adds a "New…" entry at the bottom; called with whatever was typed. */
  onCreate?: (search: string) => void
  createLabel?: string
}) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const typed = search.trim()
  const selected = groups.flatMap((g) => g.options).find((o) => o.value === value)

  return (
    // Modal so the list scrolls with the wheel even inside a dialog.
    <Popover
      open={open}
      onOpenChange={(o) => {
        // Start each opening with an empty search (clearing on close would flash the full list).
        if (o) setSearch('')
        setOpen(o)
      }}
      modal
    >
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-label={ariaLabel}
          className={cn('w-full justify-between px-2.5 font-normal', !selected && 'text-muted-foreground', className)}
        >
          <span className="truncate">{selected?.label ?? placeholder}</span>
          <ChevronsUpDown className="opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-(--radix-popover-trigger-width) min-w-60 p-0">
        <Command filter={matches}>
          <CommandInput placeholder={searchPlaceholder} value={search} onValueChange={setSearch} />
          <CommandList>
            <CommandEmpty>{emptyText}</CommandEmpty>
            {groups.map((g, i) =>
              g.options.length ? (
                <div key={g.label ?? i}>
                  {i > 0 && <CommandSeparator />}
                  <CommandGroup heading={g.label}>
                    {g.options.map((o) => (
                      <CommandItem
                        key={o.value}
                        value={o.value}
                        keywords={[o.label, g.label ?? '']}
                        data-checked={o.value === value}
                        onSelect={() => {
                          onChange(o.value)
                          setOpen(false)
                        }}
                      >
                        <span className="truncate">{o.label}</span>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                </div>
              ) : null,
            )}
            {onCreate && (
              <>
                <CommandSeparator alwaysRender />
                <CommandGroup forceMount>
                  <CommandItem
                    forceMount
                    value="__create"
                    onSelect={() => {
                      setOpen(false)
                      onCreate(typed)
                    }}
                  >
                    <Plus />
                    <span className="truncate">{typed ? `${createLabel} “${typed}”…` : `${createLabel}…`}</span>
                  </CommandItem>
                </CommandGroup>
              </>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
