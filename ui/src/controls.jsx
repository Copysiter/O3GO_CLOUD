import { useId, useRef, useEffect } from 'react'
import { Check, CircleAlert, LoaderCircle, X } from './icons'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select'
import { Dialog, DialogContent, DialogTitle, DialogDescription } from './ui/dialog'
import { Switch } from './ui/switch'
import { cn } from './ui/cn'
import { dt } from './format'

const shortDate = new Intl.DateTimeFormat('ru-RU', {
  day: '2-digit',
  month: '2-digit',
  year: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
})

export function Timestamp({ value }) {
  if (!value) return '—'
  const date = new Date(value * 1000)
  const full = dt(value)
  return (
    <time className="whitespace-nowrap tabular-nums" dateTime={date.toISOString()} title={full}>
      <span className="max-[380px]:hidden">{full}</span>
      <span className="min-[380px]:hidden">{shortDate.format(date)}</span>
    </time>
  )
}

export function PhoneThumb({ active }) {
  return <span className={active ? 'list-thumb active' : 'list-thumb'} aria-hidden="true" />
}
export function PhoneStatus({ active, children }) {
  return (
    <span className={active ? 'tag online' : 'tag'}>
      <span className={active ? 'dot online' : 'dot'} aria-hidden="true" />
      {children}
    </span>
  )
}
export function IconButton({ icon: Icon, label, className, ...props }) {
  return (
    <button type="button" className={cn('square', className)} aria-label={label} title={label} {...props}>
      <Icon aria-hidden />
    </button>
  )
}
export function Segment({ value, items, label, onChange, className }) {
  return (
    <div className={cn('segment', className)} role="group" aria-label={label}>
      {items.map(([id, text, Icon]) => (
        <button
          type="button"
          key={id}
          onClick={() => onChange(id)}
          title={text}
          aria-label={text}
          aria-pressed={id === value}
        >
          {Icon ? <Icon /> : text}
        </button>
      ))}
    </div>
  )
}
export function Field({ label, className, children, id }) {
  return (
    <div className={cn('field', className)}>
      <label htmlFor={id} className="field-title">
        {label}
      </label>
      {children}
    </div>
  )
}
export function Choice({ name, label, options, value, onChange, disabled = false }) {
  const id = useId()
  return (
    <Field label={label} id={id}>
      <Select name={name} value={String(value)} onValueChange={onChange} disabled={disabled}>
        <SelectTrigger id={id} aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent position="popper" align="start" collisionPadding={10}>
          {options.map(([key, text, locked]) => (
            <SelectItem key={key} value={String(key)} disabled={locked}>
              {text}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  )
}
export function Toggle({ label, checked, onChange, disabled, name, icon: Icon }) {
  const id = useId()
  return (
    <div className={cn('option', disabled && 'opacity-55')}>
      <label className="row cursor-pointer" htmlFor={id}>
        {Icon && <Icon className="text-muted-foreground" />}
        {label}
      </label>
      <Switch id={id} name={name} checked={checked} disabled={disabled} onCheckedChange={onChange} />
    </div>
  )
}
export function Modal({
  title,
  children,
  onClose,
  busy = false,
  wide = false,
  player = false,
  head,
  description,
  style,
}) {
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v && !busy) onClose()
      }}
    >
      <DialogContent
        className={player ? 'player' : cn('form-dialog', wide && 'wide')}
        style={style}
        showCloseButton={false}
        onInteractOutside={(e) => {
          if (busy || player) e.preventDefault()
        }}
        onOpenAutoFocus={(e) => {
          if (player || matchMedia('(pointer:coarse)').matches) e.preventDefault()
        }}
      >
        <div className={cn('row justify-between', player ? 'player-top border-b' : 'form-head')}>
          <div className="row flex-1">
            {player && <span className="dot online" aria-hidden />}
            <DialogTitle className={player ? 'truncate !pr-0' : ''}>{title}</DialogTitle>
            {head}
          </div>
          <IconButton
            icon={X}
            label="Закрыть"
            onClick={onClose}
            disabled={busy}
            className={player ? 'player-close' : 'size-7 shrink-0 -mr-1'}
          />
        </div>
        <DialogDescription className="sr-only">{description || title}</DialogDescription>
        {children}
      </DialogContent>
    </Dialog>
  )
}
export function Message({ error, children }) {
  const box = useRef(null)
  useEffect(() => {
    if (error && box.current?.closest('.form-dialog')) box.current.scrollIntoView({ block: 'nearest' })
  }, [error, children])
  if (!children) return null
  return (
    <div
      ref={box}
      role={error ? 'alert' : 'status'}
      className={cn('row items-start', error ? 'alert' : 'progress')}
    >
      {error ? <CircleAlert /> : <LoaderCircle className="animate-spin" />}
      <span>{children}</span>
    </div>
  )
}
export function Toast({ notice, onClose }) {
  if (!notice) return null
  const Icon = notice.error ? CircleAlert : Check
  return (
    <div
      className="panel-notice fixed bottom-5 left-1/2 z-[100] flex w-max max-w-[94vw] -translate-x-1/2 items-center gap-2 rounded-xl border border-input bg-popover px-4 py-2.5 shadow-lg"
      role={notice.error ? 'alert' : 'status'}
    >
      <Icon className={notice.error ? 'text-destructive' : 'text-good'} />
      <span className="break-words [overflow-wrap:anywhere]">{notice.text}</span>
      <IconButton icon={X} label="Скрыть сообщение" className="size-6" onClick={onClose} />
    </div>
  )
}
