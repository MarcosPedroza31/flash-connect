import { forwardRef, type ButtonHTMLAttributes, type HTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react'
import { AlertTriangle, CheckCircle2, Inbox, Info, Loader2, XCircle, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

type BtnVariant = 'primary' | 'secondary' | 'ghost' | 'danger'
type BtnSize = 'sm' | 'md' | 'lg'

export const Button = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; size?: BtnSize; loading?: boolean }
>(({ className, variant = 'primary', size = 'md', loading, disabled, children, ...props }, ref) => (
  <button
    ref={ref}
    disabled={disabled || loading}
    className={cn(
      'inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition active:scale-[.98] disabled:opacity-50 disabled:pointer-events-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
      size === 'sm' && 'h-9 px-3 text-sm',
      size === 'md' && 'h-11 px-4 text-[15px]',
      size === 'lg' && 'h-14 px-6 text-base',
      variant === 'primary' && 'bg-primary text-primary-ink hover:brightness-95',
      variant === 'secondary' && 'bg-surface text-ink border border-line hover:bg-bg',
      variant === 'ghost' && 'text-ink hover:bg-ink/5',
      variant === 'danger' && 'bg-danger text-white hover:brightness-95',
      className,
    )}
    {...props}
  >
    {loading && <Loader2 className="size-4 animate-spin" aria-hidden />}
    {children}
  </button>
))
Button.displayName = 'Button'

export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('rounded-2xl bg-surface border border-line/70 shadow-[0_1px_2px_rgba(0,0,0,.04),0_4px_16px_rgba(0,0,0,.04)]', className)} {...props} />
}

export function CardHeader({ title, subtitle, action }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 px-5 pt-5">
      <div>
        <h3 className="text-[15px] font-semibold text-ink">{title}</h3>
        {subtitle && <p className="mt-0.5 text-sm text-muted">{subtitle}</p>}
      </div>
      {action}
    </div>
  )
}

type Tone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger' | 'info'
export function Badge({ tone = 'neutral', className, children }: { tone?: Tone; className?: string; children: ReactNode }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap',
        tone === 'neutral' && 'bg-ink/6 text-muted-strong',
        tone === 'primary' && 'bg-primary/12 text-primary',
        tone === 'success' && 'bg-success/12 text-success',
        tone === 'warning' && 'bg-warning/14 text-warning',
        tone === 'danger' && 'bg-danger/12 text-danger',
        tone === 'info' && 'bg-info/12 text-info',
        className,
      )}
    >
      {children}
    </span>
  )
}

/** Selo obrigatório em qualquer dado que não venha de um sistema real. */
export function DemoBadge({ className }: { className?: string }) {
  return <Badge tone="warning" className={className}>Dados de demonstração</Badge>
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('fc-skeleton rounded-lg', className)} aria-hidden />
}

export function EmptyState({ icon: Icon = Inbox, title, description, action }: { icon?: LucideIcon; title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
      <div className="mb-1 grid size-12 place-items-center rounded-2xl bg-ink/5"><Icon className="size-6 text-muted" aria-hidden /></div>
      <p className="font-semibold text-ink">{title}</p>
      {description && <p className="max-w-sm text-sm text-muted">{description}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  )
}

export function Alert({ tone = 'info', title, children }: { tone?: 'info' | 'success' | 'warning' | 'danger'; title: string; children?: ReactNode }) {
  const Icon = { info: Info, success: CheckCircle2, warning: AlertTriangle, danger: XCircle }[tone]
  return (
    <div role={tone === 'danger' ? 'alert' : 'status'} className={cn(
      'flex gap-3 rounded-2xl border p-4 text-sm',
      tone === 'info' && 'border-info/25 bg-info/6',
      tone === 'success' && 'border-success/25 bg-success/6',
      tone === 'warning' && 'border-warning/30 bg-warning/8',
      tone === 'danger' && 'border-danger/25 bg-danger/6',
    )}>
      <Icon className={cn('mt-0.5 size-5 shrink-0', { info: 'text-info', success: 'text-success', warning: 'text-warning', danger: 'text-danger' }[tone])} aria-hidden />
      <div>
        <p className="font-semibold text-ink">{title}</p>
        {children && <div className="mt-0.5 text-muted-strong">{children}</div>}
      </div>
    </div>
  )
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { label?: string; hint?: string }>(
  ({ label, hint, id, className, ...props }, ref) => (
    <label htmlFor={id} className="flex flex-col gap-1.5">
      {label && <span className="text-sm font-medium text-ink">{label}</span>}
      <input
        ref={ref}
        id={id}
        className={cn('h-11 rounded-xl border border-line bg-surface px-3.5 text-[15px] text-ink placeholder:text-muted focus:outline-2 focus:outline-primary', className)}
        {...props}
      />
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </label>
  ),
)
Input.displayName = 'Input'

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn('relative h-7 w-12 shrink-0 rounded-full transition disabled:opacity-50', checked ? 'bg-primary' : 'bg-ink/15')}
    >
      <span className={cn('absolute top-0.5 size-6 rounded-full bg-white shadow transition-all', checked ? 'left-[22px]' : 'left-0.5')} />
    </button>
  )
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-[28px] font-bold tracking-tight text-ink md:text-[32px]">{title}</h1>
        {subtitle && <p className="mt-1 text-[15px] text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  )
}

export function Stat({ label, value, hint, trend }: { label: string; value: ReactNode; hint?: ReactNode; trend?: { value: string; up: boolean } }) {
  return (
    <Card className="min-w-0 p-4 sm:p-5">
      <p className="text-sm text-muted">{label}</p>
      <p className="tabular mt-1 text-[20px] font-bold leading-tight tracking-tight text-ink sm:text-[22px] xl:text-[24px]">{value}</p>
      <div className="mt-1 flex items-center gap-2 text-xs">
        {trend && <span className={trend.up ? 'font-semibold text-success' : 'font-semibold text-danger'}>{trend.up ? '▲' : '▼'} {trend.value}</span>}
        {hint && <span className="text-muted">{hint}</span>}
      </div>
    </Card>
  )
}
