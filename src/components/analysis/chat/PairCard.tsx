import Link from 'next/link';
import { cn } from '@/lib/utils';
import { Card, Face } from './Card';
import type { ToolUi } from './types';

const sign = (v: number, d = 1) => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(v).toFixed(d)}`;

function Side({ p, align }: { p: ToolUi<'pair'>['a']; align: 'left' | 'right' }): React.ReactElement {
    return (
        <Link href={`/players/${p.id}`} className={cn('group flex min-w-0 items-center gap-2', align === 'right' && 'flex-row-reverse text-right')}>
            <Face who={p} size={30} />
            <span className="min-w-0">
                <span className="group-hover:text-signal block truncate text-[13.5px] font-semibold">{p.name}</span>
                {p.delta != null && (
                    <span className={cn('num block text-[10.5px]', p.delta >= 0.05 ? 'text-[#34d399]' : p.delta <= -0.05 ? 'text-loss' : 'text-fg-4')}>{sign(p.delta, 2)} rating together</span>
                )}
            </span>
        </Link>
    );
}

export function PairCard({ d }: { d: ToolUi<'pair'> }): React.ReactElement {
    const t = d.together;
    const v = d.vs;
    const aShare = v && v.games ? v.aWins / v.games : 0.5;
    return (
        <Card kind="Duo" title={`${d.a.name} & ${d.b.name}`}>
            <div className="flex items-center justify-between gap-3">
                <Side p={d.a} align="left" />
                <span className="text-fg-4 font-mono text-[11px]">&</span>
                <Side p={d.b} align="right" />
            </div>

            <div className="border-line mt-3 grid grid-cols-2 border-t">
                <div className="border-line border-r pt-2.5 pr-3">
                    <div className="text-fg-4 text-[10.5px]">As teammates</div>
                    {t ? (
                        <>
                            <div className="num mt-0.5 text-[22px] leading-none font-semibold tracking-tight">
                                {t.wins}–{t.games - t.wins}
                            </div>
                            <div className="text-fg-3 num mt-1 text-[11px]">
                                {Math.round((t.wins / t.games) * 100)}% · goals {t.goalsFor}–{t.goalsAgainst}
                            </div>
                        </>
                    ) : (
                        <div className="text-fg-3 mt-1 text-[12.5px]">Never teamed up</div>
                    )}
                </div>
                <div className="pt-2.5 pl-3">
                    <div className="text-fg-4 text-[10.5px]">Head to head</div>
                    {v && v.games ? (
                        <>
                            <div className="num mt-0.5 text-[22px] leading-none font-semibold tracking-tight">
                                <span className="text-blue">{v.aWins}</span>
                                <span className="text-fg-4">–</span>
                                <span className="text-orange">{v.bWins}</span>
                            </div>
                            <div className="mt-2 flex h-1 gap-[2px]">
                                <span className="bg-blue rounded-l-full" style={{ flexGrow: Math.max(0.02, aShare) }} />
                                <span className="bg-orange rounded-r-full" style={{ flexGrow: Math.max(0.02, 1 - aShare) }} />
                            </div>
                            <div className="text-fg-4 mt-1 flex justify-between gap-2 text-[10px]">
                                <span className="truncate">{d.a.name}</span>
                                <span className="truncate">{d.b.name}</span>
                            </div>
                        </>
                    ) : (
                        <div className="text-fg-3 mt-1 text-[12.5px]">Never played each other</div>
                    )}
                </div>
            </div>

            {t && t.chemistry != null && (
                <div className="bg-ink-2/70 mt-3 flex items-center gap-2.5 rounded-lg px-2.5 py-2">
                    <span className={cn('num text-[15px] font-semibold', t.chemistry >= 55 ? 'text-[#34d399]' : t.chemistry <= 45 ? 'text-loss' : 'text-fg-2')}>
                        {t.chemistry}
                        <span className="text-fg-4 text-[11px] font-medium">/100</span>
                    </span>
                    <span className="text-fg-3 min-w-0 flex-1 text-[11.5px] leading-snug">
                        chemistry{t.vsExpected != null ? ` · ${sign(t.vsExpected, 1)} goals a game vs expected` : ''}
                        {t.strength ? ` · ${t.strength}` : ''}
                        {t.friction ? ` · ${t.friction}` : ''}
                    </span>
                    {t.early && <span className="bg-ink-3 text-fg-3 rounded px-1.5 py-px text-[10px] font-medium">early</span>}
                </div>
            )}
        </Card>
    );
}
