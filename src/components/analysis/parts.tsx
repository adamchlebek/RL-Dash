import Link from 'next/link';
import { ratingColor } from '@/lib/rating';
import { EVIDENCE_LABEL, type Evidence } from '@/lib/analysis/stats';
import { Avatar } from '@/components/ui/primitives';
import { InfoTip } from '@/components/overview/InfoTip';
import { cn } from '@/lib/utils';

export const EVIDENCE_INFO =
    'How likely a pattern is real rather than luck, from a significance test. Strong and Likely real are solid; Tentative could easily flip; Could be noise is no better than chance.';

const EV_CLASS: Record<Evidence, string> = {
    strong: 'border-[#34d399]/40 bg-[#34d399]/10 text-[#34d399]',
    likely: 'border-blue/40 bg-blue/10 text-blue',
    hint: 'border-gold/35 bg-gold/10 text-gold',
    noise: 'border-line-2 text-fg-4'
};

export function EvidenceBadge({ e, className }: { e: Evidence; className?: string }): React.ReactElement {
    return (
        <span className={cn('inline-flex shrink-0 items-center rounded-md border px-1.5 py-px text-[11px] font-medium whitespace-nowrap', EV_CLASS[e], className)}>
            {EVIDENCE_LABEL[e]}
        </span>
    );
}

export function Who({ id, name, img, size = 22, className }: { id: string; name: string; img: string | null; size?: number; className?: string }): React.ReactElement {
    return (
        <Link href={`/players/${id}`} className={cn('group inline-flex min-w-0 items-center gap-2', className)}>
            <Avatar name={name} src={img} size={size} className="!rounded-full" />
            <span className="text-fg group-hover:text-signal truncate font-medium">{name}</span>
        </Link>
    );
}

/** Heading for an analysis section: title, one-line description, the gist behind an ⓘ (the method behind its "More"). */
export function Head({
    id,
    title,
    sub,
    info,
    more,
    aside
}: {
    id: string;
    title: string;
    sub: string;
    info: string;
    more?: React.ReactNode;
    aside?: React.ReactNode;
}): React.ReactElement {
    return (
        <div className="mb-4 flex flex-wrap items-end gap-x-4 gap-y-1">
            <div className="min-w-0">
                <h2 id={`${id}-title`} className="flex items-center gap-1.5 text-[18px] font-semibold tracking-tight">
                    {title}
                    <InfoTip text={info} more={more} />
                </h2>
                <p className="text-fg-3 text-[13px]">{sub}</p>
            </div>
            {aside && <div className="ml-auto">{aside}</div>}
        </div>
    );
}

export function Empty({ children }: { children: React.ReactNode }): React.ReactElement {
    return <div className="panel text-fg-3 px-5 py-8 text-center text-[13px]">{children}</div>;
}

/** A centred bar for signed values (−max … +max). */
export function Diverging({ value, max, className }: { value: number; max: number; className?: string }): React.ReactElement {
    const w = max > 0 ? Math.min(1, Math.abs(value) / max) * 50 : 0;
    return (
        <div className={cn('bg-ink-3 relative h-1.5 w-full overflow-hidden rounded-full', className)}>
            <div className="bg-line-2 absolute inset-y-0 left-1/2 w-px" />
            <div
                className={cn('absolute inset-y-0 rounded-full', value >= 0 ? 'bg-[#34d399]' : 'bg-loss')}
                style={value >= 0 ? { left: '50%', width: `${w}%` } : { right: '50%', width: `${w}%` }}
            />
        </div>
    );
}

/** A share bar 0–100 with an optional interval. */
export function PctBar({ pct, lo, hi, tone = 'bg-signal' }: { pct: number; lo?: number; hi?: number; tone?: string }): React.ReactElement {
    return (
        <div className="bg-ink-3 relative h-1.5 w-full rounded-full">
            {lo != null && hi != null && <div className="bg-fg-4/30 absolute inset-y-0 rounded-full" style={{ left: `${lo}%`, width: `${Math.max(0, hi - lo)}%` }} />}
            <div className={cn('absolute inset-y-0 left-0 rounded-full', tone)} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
        </div>
    );
}

/** Ratings as a line, oldest → newest; the last `highlight` points are emphasised. */
export function Sparkline({ values, highlight = 0, width = 160, height = 36 }: { values: number[]; highlight?: number; width?: number; height?: number }): React.ReactElement {
    if (values.length < 2) return <div style={{ width, height }} />;
    const lo = Math.min(...values, 5);
    const hi = Math.max(...values, 9);
    const x = (i: number) => (i / (values.length - 1)) * (width - 6) + 3;
    const y = (v: number) => height - 3 - ((v - lo) / (hi - lo || 1)) * (height - 6);
    const pts = values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`);
    const split = Math.max(0, values.length - highlight);
    return (
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="block max-w-full" aria-hidden>
            <line x1={0} x2={width} y1={y(7)} y2={y(7)} stroke="var(--line-2)" strokeDasharray="2 3" />
            <polyline points={pts.slice(0, split + 1).join(' ')} fill="none" stroke="var(--fg-4)" strokeWidth={1.5} />
            {highlight > 0 && <polyline points={pts.slice(Math.max(0, split - 1)).join(' ')} fill="none" stroke="var(--fg)" strokeWidth={1.75} />}
            {values.map((v, i) => (i >= split ? <circle key={i} cx={x(i)} cy={y(v)} r={2.4} fill={ratingColor(v)} /> : null))}
        </svg>
    );
}

/** Every game's rating as a dot on a 3–10 scale, with the 10th–90th percentile band and the mean. */
export function RatingStrip({ ratings, mean, floor, ceiling }: { ratings: number[]; mean: number; floor: number; ceiling: number }): React.ReactElement {
    const LO = 3;
    const HI = 10;
    const pos = (v: number) => `${((Math.max(LO, Math.min(HI, v)) - LO) / (HI - LO)) * 100}%`;
    return (
        <div className="relative h-6 w-full">
            <div className="bg-ink-3 absolute inset-x-0 top-1/2 h-px" />
            {[4, 5, 6, 7, 8, 9].map((t) => (
                <div key={t} className={cn('absolute top-1/2 h-2 w-px -translate-y-1/2', t === 7 ? 'bg-fg-4' : 'bg-line-2')} style={{ left: pos(t) }} />
            ))}
            <div className="bg-signal/15 absolute top-1/2 h-4 -translate-y-1/2 rounded-sm" style={{ left: pos(floor), width: `calc(${pos(ceiling)} - ${pos(floor)})` }} />
            {ratings.map((r, i) => (
                <span key={i} className="absolute top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full opacity-80 ring-1 ring-black/40" style={{ left: pos(r), background: ratingColor(r) }} />
            ))}
            <div className="bg-fg absolute top-1/2 h-5 w-[2px] -translate-y-1/2 rounded-full" style={{ left: pos(mean) }} />
        </div>
    );
}

export const fmtPct = (v: number | null | undefined, digits = 0): string => (v == null || !Number.isFinite(v) ? '–' : `${v.toFixed(digits)}%`);
export const signed = (v: number, digits = 1): string => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(v).toFixed(digits)}`;
