import { cn } from './cn'
export function Button({ className, variant = 'normal', icon: Icon, children, type = 'button', ...props }) {
  return (
    <button type={type} className={cn('btn', variant, className)} {...props}>
      {Icon && <Icon aria-hidden />}
      {children}
    </button>
  )
}
