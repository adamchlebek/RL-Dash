import type { UiTrend } from '@/lib/analysis/ai/search';
import { Card, Face } from './Card';

const COLORS = ['#8b7cff', '#f59e0b', '#38bdf8', '#34d399'];

/** A stat over nights / games / months for up to four players, as one small line chart. */
export function TrendCard({ d }: { d: UiTrend }): React.ReactElement {
    const W = 300;
    const H = 90;
    const pad = 6;
    const labels = [...new Set(d.series.flatMap((s) => s.points.map((p) => p.label)))];
    // Keep the x order the series give (they're chronological); one shared axis.
    const order = new Map(labels.map((l, i) => [l, i]));
    const vals = d.series.flatMap((s) => s.points.map((p) => p.v));
    const lo = Math.min(...vals);
    const hi = Math.max(...vals);
    const span = hi - lo || 1;
    const x = (l: string) => pad + ((order.get(l) ?? 0) / Math.max(1, labels.length - 1)) * (W - pad * 2);
    const y = (v: number) => H - pad - ((v - lo) / span) * (H - pad * 2);
    return (
        <Card kind="Trend" title={d.stat} meta={`${d.unit}, by ${d.by}`}>
            {vals.length === 0 ? (
                <p className="text-fg-3 text-[12.5px]">No games for that.</p>
            ) : (
                <>
                    <svg viewBox={`0 0 ${W} ${H}`} className="h-[90px] w-full" preserveAspectRatio="none" role="img" aria-label={`${d.stat} over time`}>
                        {[0.25, 0.5, 0.75].map((f) => (
                            <line key={f} x1={0} x2={W} y1={pad + f * (H - pad * 2)} y2={pad + f * (H - pad * 2)} stroke="currentColor" className="text-line" strokeWidth={1} vectorEffect="non-scaling-stroke" />
                        ))}
                        {d.series.map((s, i) => (
                            <g key={s.id}>
                                <polyline
                                    fill="none"
                                    stroke={COLORS[i % COLORS.length]}
                                    strokeWidth={2}
                                    vectorEffect="non-scaling-stroke"
                                    strokeLinejoin="round"
                                    points={s.points.map((p) => `${x(p.label)},${y(p.v)}`).join(' ')}
                                />
                                {s.points.map((p) => (
                                    <circle key={p.label} cx={x(p.label)} cy={y(p.v)} r={2.2} fill={COLORS[i % COLORS.length]}>
                                        <title>{`${s.name} · ${p.label}: ${p.display}`}</title>
                                    </circle>
                                ))}
                            </g>
                        ))}
                    </svg>
                    <div className="text-fg-4 num flex justify-between text-[10px]">
                        <span>{labels[0]}</span>
                        {labels.length > 1 && <span>{labels.at(-1)}</span>}
                    </div>
                    <ul className="border-line mt-2 flex flex-col gap-1 border-t pt-2">
                        {d.series.map((s, i) => (
                            <li key={s.id} className="flex items-center gap-2 text-[12px]">
                                <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: COLORS[i % COLORS.length] }} />
                                <Face who={s} size={16} />
                                <span className="text-fg-2 min-w-0 flex-1 truncate">{s.name}</span>
                                <span className="text-fg-4 num text-[10.5px]">latest {s.points.at(-1)?.display ?? '–'}</span>
                                <span className="num text-fg w-12 text-right text-[12px] font-semibold">{s.overall}</span>
                            </li>
                        ))}
                    </ul>
                </>
            )}
        </Card>
    );
}
