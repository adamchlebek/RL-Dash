import { Avatar } from '@/components/ui/primitives';
import { watchHref as sharedWatchHref, type MomentType } from '@/components/viewer/links';
import { cn } from '@/lib/utils';

/** Small rounded pill (sentence case, no mono). */
export function Pill({
    children,
    tone = 'neutral',
    className
}: {
    children: React.ReactNode;
    tone?: 'neutral' | 'blue' | 'orange' | 'violet' | 'gold' | 'red' | 'green';
    className?: string;
}): React.ReactElement {
    return (
        <span
            className={cn(
                'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] font-medium whitespace-nowrap',
                tone === 'neutral' && 'bg-white/[0.06] text-fg-2',
                tone === 'blue' && 'bg-blue/12 text-blue',
                tone === 'orange' && 'bg-orange/12 text-orange',
                tone === 'violet' && 'bg-[#8b7cff]/14 text-[#a99dff]',
                tone === 'gold' && 'bg-gold/12 text-gold',
                tone === 'red' && 'bg-loss/12 text-loss',
                tone === 'green' && 'bg-[#34d399]/12 text-[#34d399]',
                className
            )}
        >
            {children}
        </span>
    );
}

/**
 * A pill that explains itself on hover / focus. The tooltip anchors to the
 * nearest positioned ancestor (`relative` on the row) so it stays inside
 * cards with overflow hidden; `center` anchors it to the pill itself.
 */
export function TipPill({
    tip,
    name,
    align = 'row',
    ...pill
}: React.ComponentProps<typeof Pill> & {
    tip: string;
    /** Bold lead-in for the tooltip; defaults to the pill's own text. */
    name?: string;
    align?: 'row' | 'center';
}): React.ReactElement {
    return (
        <span
            tabIndex={0}
            className={cn('group/tip inline-flex cursor-help rounded-full outline-none', align === 'center' && 'relative')}
        >
            <Pill {...pill} className={cn('transition-colors group-hover/tip:brightness-125 group-focus/tip:brightness-125', pill.className)} />
            <span
                role="tooltip"
                className={cn(
                    'border-line-2 bg-ink-2 text-fg-2 pointer-events-none absolute z-30 rounded-lg border px-3 py-2 text-[12px] leading-snug font-normal opacity-0 shadow-xl shadow-black/40 transition-opacity group-hover/tip:opacity-100 group-focus/tip:opacity-100',
                    align === 'row' ? 'inset-x-3 top-full mt-1' : 'top-full left-1/2 mt-2 w-60 -translate-x-1/2 text-left'
                )}
            >
                <span className="text-fg font-medium">{name ?? pill.children}</span>
                <span className="text-fg-4"> · </span>
                {tip}
            </span>
        </span>
    );
}

/** Round player avatar used throughout the game page. */
export function Face({ name, src, size = 22 }: { name: string; src?: string | null; size?: number }): React.ReactElement {
    return <Avatar name={name} src={src} size={size} className="!rounded-full" />;
}

/** Blue vs orange comparison row: values at the ends, label in the middle, split bar beneath. */
export function TeamBar({
    label,
    blue,
    orange,
    format = (v: number) => Math.round(v).toLocaleString()
}: {
    label: string;
    blue: number;
    orange: number;
    format?: (v: number) => string;
}): React.ReactElement {
    const total = blue + orange;
    const b = total > 0 ? (blue / total) * 100 : 50;
    const lead = blue === orange ? null : blue > orange ? 0 : 1;
    return (
        <div className="py-2">
            <div className="mb-1.5 flex items-baseline justify-between gap-3 text-[13px]">
                <span className={cn('num w-16 font-semibold', lead === 0 ? 'text-blue' : 'text-fg-2')}>{format(blue)}</span>
                <span className="truncate text-center text-fg-3">{label}</span>
                <span className={cn('num w-16 text-right font-semibold', lead === 1 ? 'text-orange' : 'text-fg-2')}>{format(orange)}</span>
            </div>
            <div className="flex h-1.5 gap-[3px]">
                <div className="h-full rounded-full bg-blue" style={{ flexGrow: Math.max(b, 0.5), opacity: lead === 1 ? 0.4 : 1 }} />
                <div className="h-full rounded-full bg-orange" style={{ flexGrow: Math.max(100 - b, 0.5), opacity: lead === 0 ? 0.4 : 1 }} />
            </div>
        </div>
    );
}

/** Legend swatch + text. */
export function Key({ color, children, shape = 'dot' }: { color: string; children: React.ReactNode; shape?: 'dot' | 'ring' | 'diamond' | 'cross' }): React.ReactElement {
    return (
        <span className="inline-flex items-center gap-1.5 text-[12px] text-fg-3">
            <svg width="10" height="10" viewBox="-5 -5 10 10" style={{ color }}>
                {shape === 'dot' && <circle r={4} fill="currentColor" />}
                {shape === 'ring' && <circle r={3.5} fill="none" stroke="currentColor" strokeWidth={1.5} />}
                {shape === 'diamond' && <rect x={-3} y={-3} width={6} height={6} fill="currentColor" transform="rotate(45)" />}
                {shape === 'cross' && <path d="M-3.5 -3.5 L3.5 3.5 M-3.5 3.5 L3.5 -3.5" stroke="currentColor" strokeWidth={1.5} />}
            </svg>
            {children}
        </span>
    );
}

export function Empty({ children }: { children: React.ReactNode }): React.ReactElement {
    return <p className="px-4 py-10 text-center text-[13px] text-fg-4">{children}</p>;
}

/** Deep link into the 3D viewer at a moment / for a player. */
/** Deep link into the 3D viewer; see components/viewer/links.ts. Pass exact event times — the viewer adds the lead-in. */
export function watchHref(gameId: string, o: { t?: number; player?: string | null; moments?: string } = {}): string {
    return sharedWatchHref(gameId, { t: o.t, player: o.player ?? undefined, moments: o.moments as MomentType | undefined });
}
