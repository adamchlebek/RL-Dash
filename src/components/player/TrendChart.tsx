import Link from 'next/link';
import { scaleBand, scaleLinear } from 'd3-scale';
import { curveMonotoneX, line } from 'd3-shape';
import { RATING_TYPICAL, ratingBand } from '@/lib/rating';

export interface TrendPoint {
    gameId: string;
    at: string;
    score: number;
    goals: number;
    assists: number;
    saves: number;
    won: boolean;
}

const W = 600;
const H = 180;
const M = { top: 12, right: 8, bottom: 18, left: 30 };

function rolling(vals: number[], n: number): number[] {
    return vals.map((_, i) => {
        const s = vals.slice(Math.max(0, i - n + 1), i + 1);
        return s.reduce((a, b) => a + b, 0) / s.length;
    });
}

function Grid({ y, ticks }: { y: (v: number) => number; ticks: number[] }): React.ReactElement {
    return (
        <g>
            {ticks.map((t) => (
                <g key={t}>
                    <line x1={M.left} x2={W - M.right} y1={y(t)} y2={y(t)} stroke="var(--line)" />
                    <text x={M.left - 6} y={y(t) + 3.5} textAnchor="end" fontSize={10} className="num fill-fg-4">
                        {t}
                    </text>
                </g>
            ))}
        </g>
    );
}

/** Score per game with a 5-game rolling average; dots coloured by result. */
export function ScoreTrend({ points }: { points: TrendPoint[] }): React.ReactElement {
    const max = Math.max(100, ...points.map((p) => p.score));
    const x = scaleLinear()
        .domain([0, Math.max(1, points.length - 1)])
        .range(points.length === 1 ? [(W + M.left) / 2, (W + M.left) / 2] : [M.left + 8, W - M.right - 8]);
    const y = scaleLinear().domain([0, max]).nice(4).range([H - M.bottom, M.top]);
    const avg = rolling(
        points.map((p) => p.score),
        5
    );
    const raw = line<number>()
        .x((_, i) => x(i))
        .y((v) => y(v))
        .curve(curveMonotoneX)(points.map((p) => p.score));
    const smooth = line<number>()
        .x((_, i) => x(i))
        .y((v) => y(v))
        .curve(curveMonotoneX)(avg);
    return (
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Score per game">
            <Grid y={y} ticks={y.ticks(4)} />
            {points.length > 1 && <path d={raw ?? ''} fill="none" stroke="var(--fg-4)" strokeWidth={1.25} />}
            {points.length > 2 && <path d={smooth ?? ''} fill="none" stroke="var(--signal)" strokeWidth={2.25} />}
            {points.map((p, i) => (
                <Link key={p.gameId} href={`/games/${p.gameId}`}>
                    <circle cx={x(i)} cy={y(p.score)} r={4} fill={p.won ? '#34d399' : 'var(--loss)'} stroke="var(--ink-1)" strokeWidth={1.5}>
                        <title>{`${p.score} points · ${p.won ? 'win' : 'loss'}`}</title>
                    </circle>
                </Link>
            ))}
            <text x={M.left} y={H - 3} fontSize={10} className="fill-fg-4">
                Older
            </text>
            <text x={W - M.right} y={H - 3} fontSize={10} textAnchor="end" className="fill-fg-4">
                Latest
            </text>
        </svg>
    );
}

/** Goals + assists + saves per game as stacked bars. */
export function ContribTrend({ points }: { points: TrendPoint[] }): React.ReactElement {
    const max = Math.max(3, ...points.map((p) => p.goals + p.assists + p.saves));
    const x = scaleBand<number>()
        .domain(points.map((_, i) => i))
        .range([M.left, W - M.right])
        .paddingInner(0.3)
        .paddingOuter(0.2);
    const bw = Math.min(x.bandwidth(), 28);
    const y = scaleLinear().domain([0, max]).nice(4).range([H - M.bottom, M.top]);
    const parts = [
        { k: 'goals' as const, color: 'var(--orange)' },
        { k: 'assists' as const, color: 'var(--blue)' },
        { k: 'saves' as const, color: '#22d3ee' }
    ];
    return (
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Goals, assists and saves per game">
            <Grid y={y} ticks={y.ticks(4).filter((t) => Number.isInteger(t))} />
            {points.map((p, i) => {
                let base = 0;
                const cx = (x(i) ?? 0) + x.bandwidth() / 2 - bw / 2;
                return (
                    <Link key={p.gameId} href={`/games/${p.gameId}`}>
                        <title>{`${p.goals} G · ${p.assists} A · ${p.saves} S`}</title>
                        {parts.map(({ k, color }) => {
                            const v = p[k];
                            if (!v) return null;
                            const y0 = y(base);
                            base += v;
                            return <rect key={k} x={cx} y={y(base) + 1} width={bw} height={Math.max(0, y0 - y(base) - 1)} rx={2} fill={color} />;
                        })}
                        <rect x={cx} y={H - M.bottom + 4} width={bw} height={2.5} rx={1} fill={p.won ? '#34d399' : 'var(--loss)'} />
                    </Link>
                );
            })}
        </svg>
    );
}

export interface RatingPoint {
    gameId: string;
    rating: number;
    won: boolean;
}

/** Rating out of 10 per game with a 7.0 "ordinary game" line and a 5-game rolling average; dots coloured by rating band. */
export function RatingTrend({ points }: { points: RatingPoint[] }): React.ReactElement {
    const vals = points.map((p) => p.rating);
    // Whole numbers that always show 5–9 and stretch to fit outliers, within 1–10.
    const lo = Math.max(1, Math.floor(Math.min(5, ...vals)));
    const hi = Math.min(10, Math.ceil(Math.max(9, ...vals)));
    const x = scaleLinear()
        .domain([0, Math.max(1, points.length - 1)])
        .range(points.length === 1 ? [(W + M.left) / 2, (W + M.left) / 2] : [M.left + 8, W - M.right - 8]);
    const y = scaleLinear().domain([lo, hi]).range([H - M.bottom, M.top]);
    const avg = rolling(vals, 5);
    const smooth = line<number>()
        .x((_, i) => x(i))
        .y((v) => y(v))
        .curve(curveMonotoneX)(avg);
    const raw = line<number>()
        .x((_, i) => x(i))
        .y((v) => y(v))
        .curve(curveMonotoneX)(vals);
    const step = hi - lo > 6 ? 2 : 1;
    const ticks = Array.from({ length: Math.floor((hi - lo) / step) + 1 }, (_, i) => lo + i * step);
    return (
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Rating out of 10 per game">
            <g>
                {ticks.map((t) => (
                    <g key={t}>
                        <line x1={M.left} x2={W - M.right} y1={y(t)} y2={y(t)} stroke="var(--line)" />
                        <text x={M.left - 6} y={y(t) + 3.5} textAnchor="end" fontSize={10} className="num fill-fg-4">
                            {t.toFixed(1)}
                        </text>
                    </g>
                ))}
            </g>
            <line x1={M.left} x2={W - M.right} y1={y(RATING_TYPICAL)} y2={y(RATING_TYPICAL)} stroke="var(--fg-3)" strokeDasharray="4 4" />
            <text x={W - M.right} y={y(RATING_TYPICAL) - 4} textAnchor="end" fontSize={10} className="fill-fg-3">
                Ordinary game {RATING_TYPICAL.toFixed(1)}
            </text>
            {points.length > 1 && <path d={raw ?? ''} fill="none" stroke="var(--fg-4)" strokeWidth={1.25} />}
            {points.length > 2 && <path d={smooth ?? ''} fill="none" stroke="var(--signal)" strokeWidth={2.25} />}
            {points.map((p, i) => (
                <Link key={p.gameId} href={`/games/${p.gameId}`}>
                    <circle cx={x(i)} cy={y(p.rating)} r={4} fill={ratingBand(p.rating).color} stroke="var(--ink-1)" strokeWidth={1.5}>
                        <title>{`Rating ${p.rating.toFixed(1)} (${ratingBand(p.rating).label}) · ${p.won ? 'win' : 'loss'}`}</title>
                    </circle>
                </Link>
            ))}
            <text x={M.left} y={H - 3} fontSize={10} className="fill-fg-4">
                Older
            </text>
            <text x={W - M.right} y={H - 3} fontSize={10} textAnchor="end" className="fill-fg-4">
                Latest
            </text>
        </svg>
    );
}
