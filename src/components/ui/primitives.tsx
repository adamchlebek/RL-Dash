import Link from 'next/link';
import { cn } from '@/lib/utils';

export const TEAM = {
    0: { name: 'Blue', color: 'var(--blue)', dim: 'var(--blue-dim)', text: 'text-blue', bg: 'bg-blue' },
    1: { name: 'Orange', color: 'var(--orange)', dim: 'var(--orange-dim)', text: 'text-orange', bg: 'bg-orange' }
} as const;

export function teamOf(t: number) {
    return TEAM[(t === 1 ? 1 : 0) as 0 | 1];
}

/** Section heading: "01 · Momentum" with a ruled line. */
export function Section({
    index,
    title,
    aside,
    children,
    className
}: {
    index?: string;
    title: string;
    aside?: React.ReactNode;
    children: React.ReactNode;
    className?: string;
}): React.ReactElement {
    return (
        <section className={cn('animate-rise', className)}>
            <div className="mb-3 flex items-end gap-3">
                {index && <span className="label !text-signal">{index}</span>}
                <h2 className="display text-[22px] text-fg">{title}</h2>
                <div className="mb-[7px] h-px flex-1 bg-line" />
                {aside && <div className="mb-[3px] shrink-0">{aside}</div>}
            </div>
            {children}
        </section>
    );
}

export function Label({ children, className }: { children: React.ReactNode; className?: string }): React.ReactElement {
    return <span className={cn('label', className)}>{children}</span>;
}

export function Panel({
    children,
    className,
    as: As = 'div'
}: {
    children: React.ReactNode;
    className?: string;
    as?: 'div' | 'section' | 'article';
}): React.ReactElement {
    return <As className={cn('panel', className)}>{children}</As>;
}

/** Player avatar: Steam picture when we have one, otherwise a monogram in team colour. */
export function Avatar({
    name,
    src,
    team,
    size = 28,
    className
}: {
    name: string;
    src?: string | null;
    team?: number;
    size?: number;
    className?: string;
}): React.ReactElement {
    const ring = team === undefined ? 'var(--line-2)' : teamOf(team).color;
    const initials = name
        .replace(/[^\p{L}\p{N} ]/gu, '')
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((w) => w[0]!.toUpperCase())
        .join('') || '?';
    return (
        <span
            className={cn('relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-[3px] bg-ink-3', className)}
            style={{ width: size, height: size, boxShadow: `inset 0 0 0 1px ${ring}` }}
        >
            {src ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={src} alt="" width={size} height={size} className="h-full w-full object-cover" loading="lazy" />
            ) : (
                <span className="font-mono font-semibold text-fg-2" style={{ fontSize: Math.max(9, size * 0.36) }}>
                    {initials}
                </span>
            )}
        </span>
    );
}

export function PlayerLink({
    id,
    name,
    team,
    src,
    size = 22,
    className
}: {
    id: string;
    name: string;
    team?: number;
    src?: string | null;
    size?: number;
    className?: string;
}): React.ReactElement {
    return (
        <Link href={`/players/${id}`} className={cn('group inline-flex min-w-0 items-center gap-2', className)}>
            <Avatar name={name} src={src} team={team} size={size} />
            <span className="truncate font-medium text-fg group-hover:text-signal">{name}</span>
        </Link>
    );
}

/** Big telemetry number with a label underneath. */
export function Stat({
    label,
    value,
    sub,
    tone,
    className
}: {
    label: string;
    value: React.ReactNode;
    sub?: React.ReactNode;
    tone?: 'blue' | 'orange' | 'signal';
    className?: string;
}): React.ReactElement {
    return (
        <div className={cn('flex flex-col gap-1', className)}>
            <span className="label">{label}</span>
            <span
                className={cn(
                    'display num text-[34px]',
                    tone === 'blue' && 'text-blue',
                    tone === 'orange' && 'text-orange',
                    tone === 'signal' && 'text-signal'
                )}
            >
                {value}
            </span>
            {sub && <span className="text-[12px] text-fg-3">{sub}</span>}
        </div>
    );
}

export function Tag({
    children,
    tone = 'neutral',
    className
}: {
    children: React.ReactNode;
    tone?: 'neutral' | 'blue' | 'orange' | 'signal' | 'loss' | 'gold';
    className?: string;
}): React.ReactElement {
    return (
        <span
            className={cn(
                'inline-flex items-center gap-1 rounded-[3px] border px-1.5 py-px font-mono text-[10px] tracking-[0.08em] uppercase',
                tone === 'neutral' && 'border-line-2 text-fg-2',
                tone === 'blue' && 'border-blue/40 bg-blue/10 text-blue',
                tone === 'orange' && 'border-orange/40 bg-orange/10 text-orange',
                tone === 'signal' && 'border-signal/40 bg-signal/10 text-signal',
                tone === 'loss' && 'border-loss/40 bg-loss/10 text-loss',
                tone === 'gold' && 'border-gold/40 bg-gold/10 text-gold',
                className
            )}
        >
            {children}
        </span>
    );
}

/** Blue-vs-orange tug bar: proportion of a shared quantity. */
export function TugBar({
    blue,
    orange,
    label,
    format = (v: number) => v.toFixed(0)
}: {
    blue: number;
    orange: number;
    label: string;
    format?: (v: number) => string;
}): React.ReactElement {
    const total = blue + orange;
    const b = total > 0 ? (blue / total) * 100 : 50;
    const lead = blue === orange ? null : blue > orange ? 0 : 1;
    return (
        <div className="grid grid-cols-[4.5rem_1fr_4.5rem] items-center gap-3 py-[7px]">
            <span className={cn('num text-right font-mono text-[13px]', lead === 0 ? 'text-blue' : 'text-fg-2')}>
                {format(blue)}
            </span>
            <div className="flex flex-col gap-1">
                <span className="label text-center !text-[9.5px]">{label}</span>
                <div className="flex h-[5px] gap-[2px]">
                    <div className="h-full rounded-l-[1px] bg-blue transition-[flex-grow] duration-700" style={{ flexGrow: b, opacity: lead === 1 ? 0.45 : 1 }} />
                    <div className="h-full rounded-r-[1px] bg-orange transition-[flex-grow] duration-700" style={{ flexGrow: 100 - b, opacity: lead === 0 ? 0.45 : 1 }} />
                </div>
            </div>
            <span className={cn('num font-mono text-[13px]', lead === 1 ? 'text-orange' : 'text-fg-2')}>{format(orange)}</span>
        </div>
    );
}
