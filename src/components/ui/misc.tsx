import * as React from 'react';
import { cn } from '@/lib/utils';

export function Skeleton({ className }: { className?: string }): React.ReactElement {
    return <div className={cn('skeleton rounded-md', className)} />;
}

export function PageHeader({
    eyebrow,
    title,
    description,
    actions,
    className
}: {
    eyebrow?: React.ReactNode;
    title: React.ReactNode;
    description?: React.ReactNode;
    actions?: React.ReactNode;
    className?: string;
}): React.ReactElement {
    return (
        <div
            className={cn(
                'animate-fade-in flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between',
                className
            )}
        >
            <div className="min-w-0">
                {eyebrow && (
                    <div className="text-muted mb-2 text-xs font-medium tracking-wider uppercase">
                        {eyebrow}
                    </div>
                )}
                <h1 className="text-foreground text-3xl font-semibold tracking-tight sm:text-4xl">
                    {title}
                </h1>
                {description && <p className="text-muted mt-2 max-w-2xl text-sm">{description}</p>}
            </div>
            {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </div>
    );
}

export function SectionTitle({
    title,
    description,
    icon,
    action,
    className
}: {
    title: React.ReactNode;
    description?: React.ReactNode;
    icon?: React.ReactNode;
    action?: React.ReactNode;
    className?: string;
}): React.ReactElement {
    return (
        <div className={cn('mb-4 flex items-end justify-between gap-4', className)}>
            <div className="flex items-center gap-2.5">
                {icon && <span className="text-muted [&>svg]:h-4 [&>svg]:w-4">{icon}</span>}
                <div>
                    <h2 className="text-foreground text-base font-semibold tracking-tight">
                        {title}
                    </h2>
                    {description && <p className="text-muted text-xs">{description}</p>}
                </div>
            </div>
            {action}
        </div>
    );
}

export function EmptyState({
    icon,
    title,
    description,
    action,
    className
}: {
    icon?: React.ReactNode;
    title: React.ReactNode;
    description?: React.ReactNode;
    action?: React.ReactNode;
    className?: string;
}): React.ReactElement {
    return (
        <div
            className={cn(
                'flex flex-col items-center justify-center px-6 py-14 text-center',
                className
            )}
        >
            {icon && (
                <div className="bg-surface-2 text-muted mb-4 flex h-12 w-12 items-center justify-center rounded-2xl [&>svg]:h-5 [&>svg]:w-5">
                    {icon}
                </div>
            )}
            <p className="text-foreground text-sm font-medium">{title}</p>
            {description && <p className="text-muted mt-1 max-w-sm text-sm">{description}</p>}
            {action && <div className="mt-5">{action}</div>}
        </div>
    );
}

/** Two-to-four option toggle. */
export function Segmented<T extends string | number>({
    value,
    onChange,
    options,
    className,
    size = 'md'
}: {
    value: T;
    onChange: (v: T) => void;
    options: { value: T; label: React.ReactNode }[];
    className?: string;
    size?: 'sm' | 'md';
}): React.ReactElement {
    return (
        <div
            role="tablist"
            className={cn(
                'border-border bg-surface-2 inline-flex items-center gap-0.5 rounded-xl border p-0.5',
                className
            )}
        >
            {options.map((o) => {
                const active = o.value === value;
                return (
                    <button
                        key={String(o.value)}
                        role="tab"
                        type="button"
                        aria-selected={active}
                        onClick={() => onChange(o.value)}
                        className={cn(
                            'inline-flex cursor-pointer items-center gap-1.5 rounded-[10px] font-medium whitespace-nowrap transition-all [&>svg]:h-3.5 [&>svg]:w-3.5',
                            size === 'sm' ? 'h-7 px-2.5 text-xs' : 'h-8 px-3.5 text-sm',
                            active
                                ? 'bg-surface text-foreground shadow-card'
                                : 'text-muted hover:text-foreground'
                        )}
                    >
                        {o.label}
                    </button>
                );
            })}
        </div>
    );
}

const AVATAR_HUES = [210, 25, 265, 155, 340, 190, 45, 290];

function hueFor(name: string): number {
    let h = 0;
    for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
    return AVATAR_HUES[h % AVATAR_HUES.length];
}

export function Avatar({
    name,
    src,
    size = 32,
    className
}: {
    name: string;
    src?: string | null;
    size?: number;
    className?: string;
}): React.ReactElement {
    const initials = name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((s) => s[0]?.toUpperCase())
        .join('');
    const hue = hueFor(name);
    if (src) {
        return (
            // eslint-disable-next-line @next/next/no-img-element
            <img
                src={src}
                alt={name}
                width={size}
                height={size}
                className={cn('shrink-0 rounded-full object-cover', className)}
                style={{ width: size, height: size }}
            />
        );
    }
    return (
        <div
            aria-hidden
            className={cn(
                'flex shrink-0 items-center justify-center rounded-full font-semibold',
                className
            )}
            style={{
                width: size,
                height: size,
                fontSize: Math.max(10, size * 0.38),
                background: `hsl(${hue} 80% 55% / 0.16)`,
                color: `hsl(${hue} 85% 60%)`
            }}
        >
            {initials || '?'}
        </div>
    );
}

/** Thin horizontal meter. value in 0..100 */
export function Meter({
    value,
    tone = 'accent',
    className
}: {
    value: number;
    tone?: 'accent' | 'blue' | 'orange' | 'win' | 'loss' | 'gold';
    className?: string;
}): React.ReactElement {
    const color = {
        accent: 'bg-accent',
        blue: 'bg-blue-team',
        orange: 'bg-orange-team',
        win: 'bg-win',
        loss: 'bg-loss',
        gold: 'bg-gold'
    }[tone];
    return (
        <div className={cn('bg-surface-3 h-1.5 w-full overflow-hidden rounded-full', className)}>
            <div
                className={cn('h-full rounded-full transition-[width] duration-700', color)}
                style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
            />
        </div>
    );
}

/** Circular progress ring. value in 0..100 */
export function Ring({
    value,
    size = 56,
    stroke = 5,
    tone = 'win',
    children
}: {
    value: number;
    size?: number;
    stroke?: number;
    tone?: 'win' | 'loss' | 'accent' | 'blue' | 'orange' | 'gold';
    children?: React.ReactNode;
}): React.ReactElement {
    const r = (size - stroke) / 2;
    const c = 2 * Math.PI * r;
    const v = Math.max(0, Math.min(100, value));
    return (
        <div className="relative shrink-0" style={{ width: size, height: size }}>
            <svg width={size} height={size} className="-rotate-90">
                <circle
                    cx={size / 2}
                    cy={size / 2}
                    r={r}
                    fill="none"
                    stroke="var(--surface-3)"
                    strokeWidth={stroke}
                />
                <circle
                    cx={size / 2}
                    cy={size / 2}
                    r={r}
                    fill="none"
                    stroke={`var(--${tone})`}
                    strokeWidth={stroke}
                    strokeLinecap="round"
                    strokeDasharray={c}
                    strokeDashoffset={c - (v / 100) * c}
                    style={{ transition: 'stroke-dashoffset 0.8s cubic-bezier(0.16,1,0.3,1)' }}
                />
            </svg>
            <div className="absolute inset-0 flex items-center justify-center">{children}</div>
        </div>
    );
}

/** Row of W/L pills, most recent first. */
export function FormGuide({
    results,
    className
}: {
    results: ('W' | 'L')[];
    className?: string;
}): React.ReactElement {
    return (
        <div className={cn('flex items-center gap-1', className)}>
            {results.map((r, i) => (
                <span
                    key={i}
                    title={r === 'W' ? 'Win' : 'Loss'}
                    className={cn(
                        'flex h-5 w-5 items-center justify-center rounded-md text-[10px] font-bold',
                        r === 'W' ? 'bg-win-soft text-win' : 'bg-loss-soft text-loss'
                    )}
                >
                    {r}
                </span>
            ))}
        </div>
    );
}

export function Input({
    className,
    icon,
    ...props
}: React.InputHTMLAttributes<HTMLInputElement> & { icon?: React.ReactNode }): React.ReactElement {
    return (
        <div className={cn('relative', className)}>
            {icon && (
                <span className="text-subtle pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 [&>svg]:h-4 [&>svg]:w-4">
                    {icon}
                </span>
            )}
            <input
                className={cn(
                    'border-border bg-surface text-foreground placeholder:text-subtle focus:border-accent focus:ring-accent/20 h-9 w-full rounded-lg border px-3 text-sm transition-colors outline-none focus:ring-4',
                    icon && 'pl-9'
                )}
                {...props}
            />
        </div>
    );
}
