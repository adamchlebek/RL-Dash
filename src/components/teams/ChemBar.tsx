import { cn } from '@/lib/utils';

/** Green from 56, red to 44, neutral between (50 = an ordinary pairing). */
export function chemColor(score: number | null | undefined): string {
    if (score == null) return 'var(--fg-4)';
    return score >= 56 ? '#34d399' : score <= 44 ? 'var(--loss)' : 'var(--fg-2)';
}

export function EarlyTag({ className }: { className?: string }): React.ReactElement {
    return (
        <span
            className={cn('bg-ink-3 text-fg-3 rounded px-1.5 py-px text-[10.5px] font-medium', className)}
            title="Under 10 games together: this can still move a lot"
        >
            early
        </span>
    );
}

/** Chemistry 0–100 as a bar with a tick at 50, the number, and the early tag. */
export function ChemScore({
    score,
    early,
    games,
    min = 5,
    className,
    compact = false
}: {
    score: number | null;
    early: boolean;
    games: number;
    min?: number;
    className?: string;
    /** Phones: just the number (and tag). */
    compact?: boolean;
}): React.ReactElement {
    if (score == null)
        return (
            <span className={cn('text-fg-4 text-[12px]', className)} title={`Chemistry is shown from ${min} games together`}>
                {compact ? '–' : `needs ${min - games} more game${min - games === 1 ? '' : 's'}`}
            </span>
        );
    const c = chemColor(score);
    return (
        <span className={cn('flex min-w-0 items-center gap-2.5', className)}>
            {!compact && (
                <span className="bg-ink-3 relative h-1.5 min-w-12 flex-1 rounded-full">
                    <span className="bg-line-2 absolute inset-y-[-3px] left-1/2 w-px" />
                    <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${Math.max(2, score)}%`, background: c, opacity: early ? 0.55 : 1 }} />
                </span>
            )}
            <span className="num w-7 shrink-0 text-right text-[14px] font-semibold" style={{ color: c }}>
                {score}
            </span>
            {early && <EarlyTag />}
        </span>
    );
}

/** A component's shrunk z as a diverging bar around the middle (±1 fills a side). */
export function PartBar({ z, className }: { z: number; className?: string }): React.ReactElement {
    const w = Math.min(1, Math.abs(z)) * 50;
    return (
        <span className={cn('bg-ink-3 relative block h-1.5 rounded-full', className)}>
            <span className="bg-line-2 absolute inset-y-[-3px] left-1/2 w-px" />
            <span
                className="absolute inset-y-0 rounded-full"
                style={{ width: `${Math.max(1, w)}%`, left: z >= 0 ? '50%' : `${50 - w}%`, background: Math.abs(z) < 0.05 ? 'var(--fg-4)' : z > 0 ? '#34d399' : 'var(--loss)' }}
            />
        </span>
    );
}

/** Strength / friction chip. */
export function ChemChip({ text, good, className }: { text: string; good: boolean; className?: string }): React.ReactElement {
    return (
        <span
            className={cn(
                'inline-flex max-w-full items-center truncate rounded-md px-1.5 py-0.5 text-[11.5px] font-medium',
                good ? 'bg-[#34d399]/12 text-[#34d399]' : 'bg-loss/12 text-loss',
                className
            )}
            title={text}
        >
            {text}
        </span>
    );
}
