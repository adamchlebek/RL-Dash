import Link from 'next/link';
import { BOOST_PADS } from '@/lib/field';
import { watchHref } from './watch';
import { HeatLayer, Pitch, toScreen } from '@/components/field/Pitch';
import type { FieldPoint } from '@/lib/playerQueries';

/** Every field view here is normalised so the player always attacks to the right. */
function Direction(): React.ReactElement {
    return (
        <div className="mt-1.5 flex items-center justify-between text-[11.5px] text-fg-4">
            <span>Own goal</span>
            <span>Attacking →</span>
        </div>
    );
}

function Legend({ items }: { items: { label: string; color: string; shape?: 'dot' | 'ring' | 'diamond' }[] }): React.ReactElement {
    return (
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
            {items.map((i) => (
                <span key={i.label} className="flex items-center gap-1.5 text-[12px] text-fg-3">
                    <svg width="10" height="10" viewBox="-5 -5 10 10">
                        {i.shape === 'ring' ? (
                            <circle r={3.5} fill="none" stroke={i.color} strokeWidth={1.6} />
                        ) : i.shape === 'diamond' ? (
                            <rect x={-3} y={-3} width={6} height={6} fill={i.color} transform="rotate(45)" />
                        ) : (
                            <circle r={3.5} fill={i.color} />
                        )}
                    </svg>
                    {i.label}
                </span>
            ))}
        </div>
    );
}

export function AggHeatmap({ grid }: { grid: number[] }): React.ReactElement {
    const has = grid.some((v) => v > 0);
    return (
        <div>
            <Pitch className="w-full" overlay={has ? <HeatLayer grid={Array.from(grid, (v) => v ?? 0)} color="var(--signal)" gamma={1.8} /> : undefined} />
            <Direction />
        </div>
    );
}


function shotMark(e: FieldPoint, i: number): React.ReactElement {
    const s = toScreen(e.x, e.y);
    if (e.kind === 'goal')
        return <rect key={i} x={s.sx - 160} y={s.sy - 160} width={320} height={320} fill="#34d399" transform={`rotate(45 ${s.sx} ${s.sy})`} stroke="var(--ink-0)" strokeWidth={40} />;
    if (e.kind === 'save')
        return (
            <g key={i} stroke="var(--blue)" strokeWidth={55} opacity={0.85}>
                <line x1={s.sx - 140} y1={s.sy - 140} x2={s.sx + 140} y2={s.sy + 140} />
                <line x1={s.sx - 140} y1={s.sy + 140} x2={s.sx + 140} y2={s.sy - 140} />
            </g>
        );
    return <circle key={i} cx={s.sx} cy={s.sy} r={140} fill="none" stroke="var(--orange)" strokeWidth={50} opacity={0.9} />;
}

export function ShotMapAgg({ shots }: { shots: FieldPoint[] }): React.ReactElement {
    const order = { shot: 0, save: 1, goal: 2 } as Record<string, number>;
    const sorted = [...shots].sort((a, b) => (order[a.kind] ?? 0) - (order[b.kind] ?? 0));
    return (
        <div>
            <Pitch className="w-full">
                {sorted.map((e, i) => {
                    const mark = shotMark(e, i);
                    if (!e.gameId) return mark;
                    const what = e.kind === 'goal' ? 'Goal' : e.kind === 'save' ? 'Save' : 'Shot';
                    return (
                        <Link key={i} href={watchHref(e.gameId, { t: e.time, player: e.gp })} className="cursor-pointer [&>*]:transition-opacity hover:[&>*]:opacity-60">
                            <title>{`${what} · watch in 3D`}</title>
                            {mark}
                        </Link>
                    );
                })}
            </Pitch>
            <Direction />
            <Legend
                items={[
                    { label: `Goals ${shots.filter((s) => s.kind === 'goal').length}`, color: '#34d399', shape: 'diamond' },
                    { label: `Shots ${shots.filter((s) => s.kind === 'shot').length}`, color: 'var(--orange)', shape: 'ring' },
                    { label: `Saves ${shots.filter((s) => s.kind === 'save').length}`, color: 'var(--blue)' }
                ]}
            />
        </div>
    );
}

const TOUCH = { hard: 'var(--orange)', control: '#22d3ee', other: '#80808b' } as Record<string, string>;

export function TouchMap({ touches }: { touches: FieldPoint[] }): React.ReactElement {
    const count = (k: string) => touches.filter((t) => t.kind === k).length;
    return (
        <div>
            <Pitch className="w-full">
                {/* One group per kind (fill-opacity is per circle, so overlaps still build up), whole-unit coordinates: a few hundred dots stay small. */}
                {(['other', 'control', 'hard'] as const).map((kind) => (
                    <g key={kind} fill={TOUCH[kind]} fillOpacity={kind === 'other' ? 0.45 : 0.75}>
                        {touches.map((t, i) => {
                            if (t.kind !== kind && !(kind === 'other' && !(t.kind in TOUCH))) return null;
                            const s = toScreen(t.x, t.y);
                            return <circle key={i} cx={Math.round(s.sx)} cy={Math.round(s.sy)} r={kind === 'hard' ? 95 : 80} />;
                        })}
                    </g>
                ))}
            </Pitch>
            <Direction />
            <Legend
                items={[
                    { label: `Hard hits ${count('hard')}`, color: TOUCH.hard },
                    { label: `Controlled ${count('control')}`, color: TOUCH.control },
                    { label: `Other ${count('other')}`, color: TOUCH.other }
                ]}
            />
        </div>
    );
}

export function PadFavourites({ pads }: { pads: number[] }): React.ReactElement {
    const max = Math.max(1, ...pads);
    return (
        <div>
            <Pitch className="w-full">
                {BOOST_PADS.map((pad, i) => {
                    const n = pads[i] ?? 0;
                    const s = toScreen(pad.x, pad.y);
                    const t = n / max;
                    const r = (pad.big ? 230 : 120) + Math.sqrt(t) * (pad.big ? 280 : 230);
                    return (
                        <g key={i}>
                            <circle cx={s.sx} cy={s.sy} r={r} fill={n ? 'var(--gold)' : 'rgb(255 255 255 / 0.1)'} opacity={n ? 0.25 + t * 0.75 : 1} stroke="var(--ink-0)" strokeWidth={30} />
                            {pad.big && n > 0 && (
                                <text x={s.sx} y={s.sy + 90} textAnchor="middle" fontSize={250} className="fill-ink-0 font-mono font-semibold">
                                    {n}
                                </text>
                            )}
                        </g>
                    );
                })}
            </Pitch>
            <Direction />
        </div>
    );
}
