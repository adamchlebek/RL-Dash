import Link from 'next/link';
import { Play } from 'lucide-react';
import { RatingPill } from '@/components/overview/RatingPill';
import type { UiGameDetail } from '@/lib/analysis/ai/search';
import { cn } from '@/lib/utils';
import { Card, Face, shortDate } from './Card';
import { ReelButton } from './CompilationCard';

type P = UiGameDetail['players'][number];

function Side({ list, team }: { list: P[]; team: 0 | 1 }): React.ReactElement {
    return (
        <ul className="flex min-w-0 flex-col gap-1">
            {list.map((p) => (
                <li key={p.gp} className="flex min-w-0 items-center gap-1.5 text-[11.5px]">
                    <Face who={p} size={18} />
                    <Link href={`/players/${p.id}`} className={cn('hover:text-signal min-w-0 flex-1 truncate', team === 0 ? 'text-blue' : 'text-orange')}>
                        {p.name}
                        {p.mvp && <span className="text-gold ml-1 text-[9.5px]">MVP</span>}
                    </Link>
                    <span className="text-fg-4 num shrink-0 text-[10.5px]">
                        {p.goals}g {p.assists}a {p.saves}s
                    </span>
                    <RatingPill value={p.rating} size="sm" />
                </li>
            ))}
        </ul>
    );
}

function PlayLink({ href }: { href: string }): React.ReactElement {
    return (
        <Link href={href} className="bg-signal/12 text-signal hover:bg-signal/25 flex h-5 w-5 shrink-0 items-center justify-center rounded transition-colors" aria-label="Watch in 3D">
            <Play className="h-2.5 w-2.5 fill-current" />
        </Link>
    );
}

/** One game: score, both teams' box scores, every goal and the swing moments, each a 3D link. */
export function GameCard({ d }: { d: UiGameDetail }): React.ReactElement {
    const blue = d.players.filter((p) => p.team === 0);
    const orange = d.players.filter((p) => p.team === 1);
    const blueWon = d.blueScore > d.orangeScore;
    const good = d.moments.filter((m) => m.points > 0).slice(0, 3);
    const bad = d.moments.filter((m) => m.points < 0).slice(0, 3);
    return (
        <Card kind="Game" title={`${shortDate(d.date).replace(/^\w+, /, '')}${d.n ? ` · game ${d.n}` : ''}`} meta={[d.mode, d.map].filter(Boolean).join(' · ')} href={`/games/${d.id}`} hrefLabel="Game page">
            <div className="flex items-center justify-center gap-3 pb-2.5">
                <span className={cn('num text-[26px] leading-none font-bold', blueWon ? 'text-blue' : 'text-fg-3')}>{d.blueScore}</span>
                <span className="text-fg-4 flex flex-col items-center text-[10px] leading-tight">
                    <span>–</span>
                    {d.overtime && <span className="text-gold">OT</span>}
                    {d.comeback && <span className="text-gold">from {d.comeback} down</span>}
                </span>
                <span className={cn('num text-[26px] leading-none font-bold', !blueWon ? 'text-orange' : 'text-fg-3')}>{d.orangeScore}</span>
            </div>
            {(d.xg[0] != null || d.xg[1] != null) && (
                <div className="text-fg-4 num -mt-1 mb-2 text-center text-[10.5px]">
                    xG {d.xg[0]?.toFixed(1) ?? '–'} – {d.xg[1]?.toFixed(1) ?? '–'}
                </div>
            )}
            <div className="grid grid-cols-1 gap-2 min-[400px]:grid-cols-2">
                <Side list={blue} team={0} />
                <Side list={orange} team={1} />
            </div>
            {d.goals.length > 0 && (
                <ol className="border-line mt-2.5 flex flex-col gap-1 border-t pt-2">
                    {d.goals.map((g, i) => (
                        <li key={i} className="flex items-center gap-2 text-[11.5px]">
                            <span className="text-fg-4 num w-9 shrink-0 font-mono text-[10.5px]">{g.clock}</span>
                            <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', g.team === 0 ? 'bg-blue' : 'bg-orange')} />
                            <span className="text-fg-2 min-w-0 flex-1 truncate">
                                <span className="text-fg font-medium">{g.who?.name ?? '?'}</span> {g.label.toLowerCase()}
                                {g.mph != null && <span className="text-fg-4 num"> · {g.mph} mph</span>}
                                {g.assist && <span className="text-fg-4"> · {g.assist}</span>}
                            </span>
                            <span className="num text-fg-3 shrink-0 text-[10.5px]">{g.score}</span>
                            <PlayLink href={g.href} />
                        </li>
                    ))}
                </ol>
            )}
            {(good.length > 0 || bad.length > 0) && (
                <ul className="border-line mt-2 flex flex-col gap-1 border-t pt-2">
                    {[...good, ...bad].map((m, i) => (
                        <li key={i} className="flex items-center gap-2 text-[11.5px]">
                            <span className={cn('num w-9 shrink-0 text-[10.5px] font-semibold', m.points > 0 ? 'text-[#34d399]' : 'text-loss')}>
                                {m.points > 0 ? '+' : '−'}
                                {Math.abs(m.points).toFixed(2)}
                            </span>
                            <Face who={m.who} size={14} />
                            <span className="text-fg-2 min-w-0 flex-1 truncate">
                                {m.who.name} · <span className="text-fg-3">{m.label}</span>
                            </span>
                            <PlayLink href={m.href} />
                        </li>
                    ))}
                </ul>
            )}
            <div className="mt-2.5 flex flex-col gap-1.5">
                {d.reel && <ReelButton href={d.reel} count={d.goals.length} label={`Watch all ${d.goals.length} goals in 3D`} />}
                <Link href={d.watch} className="text-fg-3 hover:text-fg text-center text-[11.5px] transition-colors">
                    Full game in 3D
                </Link>
            </div>
        </Card>
    );
}
