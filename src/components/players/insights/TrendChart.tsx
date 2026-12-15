'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { TrendPoint } from '@/lib/insights';
import { Card } from '@/components/ui/card';
import { fmtSmartDate } from '@/lib/format';
import { cn } from '@/lib/utils';

/*
 * Two panels sharing one game axis (no dual y-axis): per-game score bars
 * coloured by result on top, rolling 10-game win rate below. One hover
 * column spans both panels; clicking a game opens it.
 */

const PAD_L = 36;
const PAD_R = 8;
const SCORE_H = 150;
const GAP = 22;
const WR_H = 84;
const PAD_T = 8;
const PAD_B = 4;
const HEIGHT = PAD_T + SCORE_H + GAP + WR_H + PAD_B;

function niceMax(v: number): number {
    if (v <= 0) return 100;
    const step = v > 800 ? 250 : v > 400 ? 200 : 100;
    return Math.ceil(v / step) * step;
}

/** Bar with 4px rounded top, square base on the baseline. */
function barPath(x: number, y: number, w: number, h: number): string {
    const r = Math.min(4, w / 2, h);
    const base = y + h;
    return `M${x},${base} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${base} Z`;
}

export function TrendChart({ trend }: { trend: TrendPoint[] }): React.ReactElement {
    const router = useRouter();
    const wrapRef = useRef<HTMLDivElement>(null);
    const [width, setWidth] = useState(640);
    const [hover, setHover] = useState<number | null>(null);

    useEffect(() => {
        const el = wrapRef.current;
        if (!el) return;
        const ro = new ResizeObserver(([entry]) => setWidth(Math.max(280, entry.contentRect.width)));
        ro.observe(el);
        return () => ro.disconnect();
    }, []);

    const n = trend.length;
    const plotW = width - PAD_L - PAD_R;
    const step = n > 0 ? plotW / n : plotW;
    const barW = Math.max(2, step - 2); // 2px surface gap between bars
    const scoreMax = useMemo(() => niceMax(Math.max(...trend.map((t) => t.score), 0)), [trend]);
    const scoreTicks = [0, scoreMax / 2, scoreMax];
    const wrTop = PAD_T + SCORE_H + GAP;

    const xOf = (i: number) => PAD_L + i * step;
    const yScore = (v: number) => PAD_T + SCORE_H - (v / scoreMax) * SCORE_H;
    const yWr = (v: number) => wrTop + WR_H - (v / 100) * WR_H;

    const linePath = trend
        .map((t, i) => `${i === 0 ? 'M' : 'L'}${xOf(i) + step / 2},${yWr(t.rollingWinRate)}`)
        .join(' ');

    const wins = trend.filter((t) => t.won).length;
    const hovered = hover != null ? trend[hover] : null;

    const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
        const rect = e.currentTarget.getBoundingClientRect();
        const x = ((e.clientX - rect.left) / rect.width) * width;
        const i = Math.floor((x - PAD_L) / step);
        setHover(i >= 0 && i < n ? i : null);
    };

    const tooltipLeft = hover != null ? Math.min(Math.max(xOf(hover) + step / 2, 90), width - 90) : 0;

    return (
        <Card className="p-5">
            <div className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
                <span className="text-muted flex items-center gap-1.5">
                    <span className="bg-win h-2.5 w-2.5 rounded-sm" /> Win
                </span>
                <span className="text-muted flex items-center gap-1.5">
                    <span className="bg-loss h-2.5 w-2.5 rounded-sm" /> Loss
                </span>
                <span className="text-muted flex items-center gap-1.5">
                    <span className="bg-accent h-0.5 w-4 rounded-full" /> Win rate, last 10 games
                </span>
                <span className="text-subtle tabular ml-auto">
                    {wins}W · {n - wins}L in this window
                </span>
            </div>

            <div ref={wrapRef} className="relative w-full">
                <svg
                    width={width}
                    height={HEIGHT}
                    className="block cursor-pointer select-none"
                    role="img"
                    aria-label={`Score per game and rolling win rate over the last ${n} games`}
                    onMouseMove={onMove}
                    onMouseLeave={() => setHover(null)}
                    onClick={() => hovered && router.push(`/games/${hovered.gameId}`)}
                >
                    {/* Score panel grid + axis */}
                    {scoreTicks.map((t) => (
                        <g key={t}>
                            <line
                                x1={PAD_L}
                                x2={width - PAD_R}
                                y1={yScore(t)}
                                y2={yScore(t)}
                                stroke="var(--border)"
                                strokeDasharray={t === 0 ? undefined : '2 4'}
                            />
                            <text
                                x={PAD_L - 6}
                                y={yScore(t)}
                                dy="0.32em"
                                textAnchor="end"
                                className="fill-[var(--fg-subtle)] text-[10px] tabular"
                            >
                                {t}
                            </text>
                        </g>
                    ))}
                    <text x={PAD_L} y={PAD_T + 2} dy="0.7em" className="fill-[var(--fg-muted)] text-[10px] font-medium">
                        Score
                    </text>

                    {/* Hover column across both panels */}
                    {hover != null && (
                        <rect
                            x={xOf(hover)}
                            y={PAD_T}
                            width={step}
                            height={HEIGHT - PAD_T - PAD_B}
                            fill="var(--surface-2)"
                            rx={3}
                        />
                    )}

                    {trend.map((t, i) => {
                        const y = yScore(t.score);
                        const h = Math.max(1, PAD_T + SCORE_H - y);
                        return (
                            <path
                                key={t.gameId}
                                d={barPath(xOf(i) + (step - barW) / 2, PAD_T + SCORE_H - h, barW, h)}
                                fill={t.won ? 'var(--win)' : 'var(--loss)'}
                                opacity={hover == null || hover === i ? 1 : 0.55}
                            />
                        );
                    })}

                    {/* Win-rate panel */}
                    {[0, 50, 100].map((t) => (
                        <g key={t}>
                            <line
                                x1={PAD_L}
                                x2={width - PAD_R}
                                y1={yWr(t)}
                                y2={yWr(t)}
                                stroke="var(--border)"
                                strokeDasharray={t === 50 ? '4 4' : t === 0 ? undefined : '2 4'}
                            />
                            <text
                                x={PAD_L - 6}
                                y={yWr(t)}
                                dy="0.32em"
                                textAnchor="end"
                                className="fill-[var(--fg-subtle)] text-[10px] tabular"
                            >
                                {t}%
                            </text>
                        </g>
                    ))}
                    <text x={PAD_L} y={wrTop - 14} dy="0.7em" className="fill-[var(--fg-muted)] text-[10px] font-medium">
                        Win rate (rolling 10)
                    </text>
                    <path d={linePath} fill="none" stroke="var(--accent)" strokeWidth={2} strokeLinejoin="round" />
                    {hovered && (
                        <circle
                            cx={xOf(hover!) + step / 2}
                            cy={yWr(hovered.rollingWinRate)}
                            r={4}
                            fill="var(--accent)"
                            stroke="var(--surface)"
                            strokeWidth={2}
                        />
                    )}
                </svg>

                {hovered && (
                    <div
                        className="border-border bg-surface pointer-events-none absolute top-0 z-10 w-44 -translate-x-1/2 rounded-xl border px-3 py-2 text-xs shadow-2xl"
                        style={{ left: tooltipLeft }}
                    >
                        <div className="flex items-center justify-between gap-2">
                            <span className="text-muted">{fmtSmartDate(hovered.date)}</span>
                            <span
                                className={cn(
                                    'rounded px-1.5 py-px text-[10px] font-bold',
                                    hovered.won ? 'bg-win-soft text-win' : 'bg-loss-soft text-loss'
                                )}
                            >
                                {hovered.won ? 'WIN' : 'LOSS'}
                            </span>
                        </div>
                        <div className="text-foreground tabular mt-1.5 grid grid-cols-2 gap-x-2">
                            <span className="text-muted">Score</span>
                            <span className="text-right font-semibold">{hovered.score}</span>
                            <span className="text-muted">Goals</span>
                            <span className="text-right font-semibold">{hovered.goals}</span>
                            <span className="text-muted">Win rate</span>
                            <span className="text-right font-semibold">{hovered.rollingWinRate.toFixed(0)}%</span>
                        </div>
                        <p className="text-subtle mt-1.5">Click to open game</p>
                    </div>
                )}
            </div>
        </Card>
    );
}
