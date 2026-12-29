import { Ellipsis } from 'lucide-react'
import { IconButton } from './controls'
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from './ui/dropdown'
import { cn } from './ui/cn'

// One set of cells and controls for both the table and the narrow card layout.
export function Records({ headings, columns, children }) {
  return (
    <div className="@container/records min-w-0">
      <div
        role="table"
        aria-label={headings[0]}
        className={cn(
          'grid grid-cols-1 gap-3 @min-[900px]/records:gap-0 @min-[900px]/records:overflow-hidden @min-[900px]/records:rounded-2xl @min-[900px]/records:border @min-[900px]/records:bg-card',
          columns
        )}
      >
        <div
          role="row"
          className="col-span-full hidden grid-cols-subgrid items-center bg-muted/50 py-3 text-[13px] text-muted-foreground @min-[900px]/records:grid"
        >
          {headings.map((h) => (
            <div key={h} role="columnheader" className="px-3 first:pl-4 last:pr-4 last:text-right">
              {h}
            </div>
          ))}
        </div>
        {children}
      </div>
    </div>
  )
}

export function Record({ identity, fields, actions }) {
  return (
    <div
      role="row"
      className="col-span-full grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-3 rounded-2xl border bg-card p-3.5 text-[14px] @min-[900px]/records:grid-cols-subgrid @min-[900px]/records:gap-0 @min-[900px]/records:rounded-none @min-[900px]/records:border-x-0 @min-[900px]/records:border-b-0 @min-[900px]/records:px-0 @min-[900px]/records:hover:bg-accent/40"
    >
      <div role="cell" className="min-w-0 @min-[900px]/records:pr-3 @min-[900px]/records:pl-4">
        {identity}
      </div>
      <div
        role="presentation"
        className="col-span-full grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 border-t pt-3 text-sub @min-[900px]/records:contents"
      >
        {fields}
      </div>
      <div
        role="cell"
        className="row col-start-2 row-start-1 justify-end gap-1 @min-[900px]/records:col-auto @min-[900px]/records:row-auto @min-[900px]/records:px-4"
      >
        {actions}
      </div>
    </div>
  )
}

export function Cell({ className, children }) {
  return (
    <div role="cell" className={cn('min-w-0 wrap-anywhere @min-[900px]/records:px-3', className)}>
      {children}
    </div>
  )
}

export function RecordActions({ label, items }) {
  return (
    <>
      <div className="hidden items-center @min-[900px]/records:flex">
        {items.map(({ text, icon, onSelect, danger }) => (
          <IconButton
            key={text}
            icon={icon}
            label={text}
            onClick={onSelect}
            className={danger ? 'hover:text-destructive' : ''}
          />
        ))}
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger className="square @min-[900px]/records:hidden" title={label} aria-label={label}>
          <Ellipsis />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" collisionPadding={10} sideOffset={5}>
          {items.map(({ text, short, icon: Icon, onSelect, danger }) => (
            <DropdownMenuItem key={text} onSelect={onSelect} variant={danger ? 'destructive' : 'default'}>
              <Icon />
              {short}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  )
}
