import { CHEM_SOLID_GAMES } from '@/lib/chemistry';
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
            title={`Under ${CHEM_SOLID_GAMES} games together: this can still move a lot`}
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

/** A half-circle dial 0–100 (50 at the top) with the number, the ± and the early tag. */
export function ChemDial({
    label,
    score,
    pm,
    early,
    info,
    games,
    min
}: {
    label: string;
    score: number | null;
    pm: number | null;
    early: boolean;
    info?: React.ReactNode;
    games: number;
    min: number;
}): React.ReactElement {
    const c = chemColor(score);
    const R = 38;
    const arc = Math.PI * R;
    const f = score == null ? 0 : Math.max(0, Math.min(100, score)) / 100;
    const lo = score != null && pm != null ? Math.max(0, score - pm) / 100 : null;
    const hi = score != null && pm != null ? Math.min(100, score + pm) / 100 : null;
    return (
        <div className="bg-ink-2/60 flex min-w-0 flex-1 flex-col items-center gap-1 rounded-xl px-3 pt-3 pb-2.5">
            <div className="text-fg-3 flex items-center gap-1 text-[12px]">
                {label}
                {info}
            </div>
            <svg viewBox="0 0 100 58" className="w-full max-w-[9.5rem]" role="img" aria-label={`${label} ${score ?? 'not rated'}`}>
                <path d={`M 12 50 A ${R} ${R} 0 0 1 88 50`} fill="none" stroke="var(--ink-3)" strokeWidth="8" strokeLinecap="round" />
                {lo != null && hi != null && (
                    <path
                        d={`M 12 50 A ${R} ${R} 0 0 1 88 50`}
                        fill="none"
                        stroke={c}
                        strokeOpacity="0.22"
                        strokeWidth="8"
                        strokeDasharray={`0 ${lo * arc} ${(hi - lo) * arc} ${arc}`}
                    />
                )}
                {score != null && (
                    <path
                        d={`M 12 50 A ${R} ${R} 0 0 1 88 50`}
                        fill="none"
                        stroke={c}
                        strokeOpacity={early ? 0.6 : 1}
                        strokeWidth="8"
                        strokeLinecap="round"
                        strokeDasharray={`${Math.max(0.5, f * arc)} ${arc}`}
                    />
                )}
                <line x1="50" y1="6" x2="50" y2="16" stroke="var(--line-2)" strokeWidth="1.5" />
                <text x="50" y="49" textAnchor="middle" className="num" fontSize="20" fontWeight="600" fill={score == null ? 'var(--fg-4)' : c}>
                    {score ?? '–'}
                </text>
            </svg>
            <div className="text-fg-4 num flex items-center gap-1.5 text-[11.5px]">
                {score == null ? `from ${min} games (${games} so far)` : pm != null ? `± ${pm}` : ''}
                {early && <EarlyTag />}
            </div>
        </div>
    );
}

/** A tiny line of values (oldest first) with the 50 line. */
export function Sparkline({ values, className }: { values: number[]; className?: string }): React.ReactElement | null {
    if (values.length < 2) return null;
    const lo = Math.min(40, ...values);
    const hi = Math.max(60, ...values);
    const x = (i: number) => (i / (values.length - 1)) * 100;
    const y = (v: number) => 28 - ((v - lo) / (hi - lo)) * 26;
    return (
        <svg viewBox="0 0 100 30" preserveAspectRatio="none" className={cn('h-8 w-full', className)} aria-hidden>
            <line x1="0" x2="100" y1={y(50)} y2={y(50)} stroke="var(--line-2)" strokeDasharray="2 2" strokeWidth="0.8" vectorEffect="non-scaling-stroke" />
            <polyline points={values.map((v, i) => `${x(i)},${y(v)}`).join(' ')} fill="none" stroke={chemColor(values.at(-1))} strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
            <circle cx={x(values.length - 1)} cy={y(values.at(-1)!)} r="1.8" fill={chemColor(values.at(-1))} />
        </svg>
    );
}
