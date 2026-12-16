import Link from 'next/link';
import { ratingColor } from '@/lib/rating';
import { RatingPill } from '@/components/overview/RatingPill';
import { cn } from '@/lib/utils';
import type { UiKeyStat } from '@/lib/analysis/ai/tools';
import { Card, Face } from './Card';
import type { ToolUi } from './types';

const FORM: Record<string, { label: string; cls: string }> = {
    hot: { label: 'On fire', cls: 'text-orange' },
    cold: { label: 'In a slump', cls: 'text-blue' },
    steady: { label: 'Steady', cls: 'text-fg-3' },
    new: { label: 'New', cls: 'text-fg-3' }
};

/** Player value vs the group average on one track. */
function Compare({ s }: { s: UiKeyStat }): React.ReactElement {
    const hi = Math.max(s.v, s.g) * 1.15 || 1;
    const lo = Math.min(0, s.v, s.g);
    const pos = (x: number) => `${((x - lo) / (hi - lo)) * 100}%`;
    return (
        <div className="bg-ink-3 relative mt-1.5 h-1 rounded-full">
            <span className={cn('absolute inset-y-0 left-0 rounded-full', s.good ? 'bg-[#34d399]' : 'bg-loss')} style={{ width: pos(s.v) }} />
            <span className="bg-fg-2 absolute -top-[3px] h-[10px] w-[2px] -translate-x-1/2 rounded-full" style={{ left: pos(s.g) }} title={`Group average ${s.group}`} />
        </div>
    );
}

export function PlayerCard({ p }: { p: ToolUi<'playerReport'> }): React.ReactElement {
    const losses = p.games - p.wins;
    const form = p.form ? FORM[p.form.status] : null;
    return (
        <Card kind="Player" href={`/players/${p.id}`} hrefLabel="Profile">
            <div className="flex items-center gap-3">
                <Face who={p} size={42} />
                <div className="min-w-0 flex-1">
                    <Link href={`/players/${p.id}`} className="hover:text-signal block truncate text-[16px] leading-tight font-semibold tracking-tight">
                        {p.name}
                    </Link>
                    <div className="text-fg-3 truncate text-[12px]">{p.archetype ?? 'No playstyle yet'}</div>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                    <RatingPill value={p.rating} size="md" />
                    {p.ratingRank ? (
                        <span className="text-fg-4 num text-[10.5px]">
                            #{p.ratingRank} of {p.ratedPlayers}
                        </span>
                    ) : null}
                </div>
            </div>

            <dl className="border-line mt-3 grid grid-cols-3 border-y py-2 text-center">
                <div>
                    <dt className="text-fg-4 text-[10.5px]">Games</dt>
                    <dd className="num text-[14px] font-semibold">{p.games}</dd>
                </div>
                <div className="border-line border-x">
                    <dt className="text-fg-4 text-[10.5px]">W–L</dt>
                    <dd className="num text-[14px] font-semibold">
                        {p.wins}–{losses}
                    </dd>
                </div>
                <div>
                    <dt className="text-fg-4 text-[10.5px]">Win rate</dt>
                    <dd className="num text-[14px] font-semibold">{p.games ? Math.round((p.wins / p.games) * 100) : 0}%</dd>
                </div>
            </dl>

            {p.form && form && p.form.last.length > 0 && (
                <div className="mt-2.5 flex items-center gap-2">
                    <span className="text-fg-4 text-[11px]">Form</span>
                    <span className="flex items-end gap-[3px]" aria-label={`Last ${p.form.last.length} ratings`}>
                        {p.form.last.map((r, i) => (
                            <span key={i} className="w-[7px] rounded-[2px]" style={{ height: `${6 + Math.max(0, Math.min(1, (r - 4) / 5)) * 12}px`, background: ratingColor(r) }} title={r.toFixed(1)} />
                        ))}
                    </span>
                    <span className={cn('ml-auto text-[11.5px] font-medium', form.cls)}>{form.label}</span>
                </div>
            )}

            {p.keyStats.length > 0 && (
                <>
                    <div className="text-fg-4 mt-3 mb-1.5 text-[10.5px]">Stands out on · group average marked</div>
                    <div className="grid grid-cols-2 gap-x-4 gap-y-2.5">
                        {p.keyStats.map((s) => {
                            const body = (
                                <>
                                    <div className="flex items-baseline justify-between gap-2">
                                        <span className="text-fg-3 truncate text-[11.5px]">{s.label}</span>
                                        <span className="text-fg-4 num shrink-0 text-[10px]">
                                            #{s.rank}/{s.of}
                                        </span>
                                    </div>
                                    <div className="flex items-baseline gap-1.5">
                                        <span className="num text-[15px] font-semibold">{s.value}</span>
                                        <span className="text-fg-4 num text-[10.5px]">vs {s.group}</span>
                                    </div>
                                    <Compare s={s} />
                                </>
                            );
                            return s.slug ? (
                                <Link key={s.label} href={`/stats/${s.slug}?player=${p.id}#p-${p.id}`} className="hover:bg-ink-2 -m-1 block min-w-0 rounded-md p-1 transition-colors">
                                    {body}
                                </Link>
                            ) : (
                                <div key={s.label} className="min-w-0">
                                    {body}
                                </div>
                            );
                        })}
                    </div>
                </>
            )}
        </Card>
    );
}
