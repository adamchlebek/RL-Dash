import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { Metadata } from 'next';
import { GAMES_PAGE_SIZE, gamesHref, getGamesList, parseGameFilters } from '@/lib/leaderQueries';
import { GameFiltersBar } from '@/components/games-list/Filters';
import { getModeOptions } from '@/lib/modeQueries';
import { GameListRow } from '@/components/games-list/GameListRow';
import { Avatar } from '@/components/ui/primitives';
import { fmtClock, plural } from '@/lib/format';
import { cn } from '@/lib/utils';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Games' };

export default async function GamesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }): Promise<React.ReactElement> {
    const filters = parseGameFilters(await searchParams);
    const [data, modes] = await Promise.all([getGamesList(filters), getModeOptions()]);
    // Drop unknown player ids from the URL rather than showing an empty "Player" record.
    const known = filters.players.filter((id) => data.players.some((p) => p.id === id));
    if (known.length !== filters.players.length) redirect(gamesHref(filters, { players: known, result: known.length ? filters.result : null }));
    const names = new Map(data.players.map((p) => [p.id, p]));
    const page = Math.min(filters.page, data.pages);
    const from = data.total ? (page - 1) * GAMES_PAGE_SIZE + 1 : 0;
    const to = Math.min(data.total, page * GAMES_PAGE_SIZE);

    const kpis: { label: string; value: string }[] = [
        { label: 'Games', value: data.total.toLocaleString() },
        { label: 'Goals / game', value: data.total ? data.goalsPerGame.toFixed(1) : '–' },
        { label: 'Average length', value: data.total ? fmtClock(data.avgDuration) : '–' },
        { label: 'Overtimes', value: data.overtimes ? `${data.overtimes} · ${((data.overtimes / data.total) * 100).toFixed(0)}%` : data.total ? '0' : '–' }
    ];

    return (
        <div className="flex flex-col gap-6 pt-4">
            <header>
                <h1 className="text-[40px] leading-tight font-bold tracking-tight">Games</h1>
                <p className="text-fg-3">Every private match, newest first</p>
            </header>

            <GameFiltersBar filters={filters} players={data.players} maps={data.maps} modes={modes} />

            <div className="flex flex-wrap gap-px overflow-hidden rounded-[14px] border border-line bg-line">
                {kpis.map((k) => (
                    <div key={k.label} className="min-w-[8rem] flex-1 bg-ink-1 px-4 py-3">
                        <div className="text-[12px] text-fg-3">{k.label}</div>
                        <div className="num text-[22px] font-semibold tracking-tight">{k.value}</div>
                    </div>
                ))}
                {data.record.map((r) => {
                    const p = names.get(r.id);
                    const g = r.wins + r.losses;
                    return (
                        <div key={r.id} className="min-w-[10rem] flex-1 bg-ink-1 px-4 py-3">
                            <div className="flex items-center gap-1.5 text-[12px] text-fg-3">
                                {p && <Avatar name={p.name} src={p.img} size={14} className="!rounded-full" />}
                                <span className="truncate">{p?.name ?? 'Player'} W–L</span>
                            </div>
                            <div className="flex items-baseline gap-2">
                                <span className="num text-[22px] font-semibold tracking-tight">
                                    <span className={r.wins ? 'text-[#34d399]' : 'text-fg-3'}>{r.wins}</span>
                                    <span className="text-fg-4">–</span>
                                    <span className={r.losses ? 'text-loss' : 'text-fg-3'}>{r.losses}</span>
                                </span>
                                {g > 0 && <span className="num text-[13px] text-fg-3">{((r.wins / g) * 100).toFixed(0)}%</span>}
                            </div>
                        </div>
                    );
                })}
            </div>

            {data.total === 0 ? (
                <div className="panel px-6 py-20 text-center text-fg-3">
                    No games match these filters.{' '}
                    <Link href="/games" className="text-signal hover:underline">
                        Clear filters
                    </Link>
                </div>
            ) : (
                <>
                    <div className="panel overflow-hidden">
                        {data.games.map((g) => (
                            <GameListRow key={g.id} game={g} focus={filters.players} />
                        ))}
                    </div>

                    <nav className="flex items-center justify-between text-[13px] text-fg-3">
                        <span className="num">
                            {from.toLocaleString()}–{to.toLocaleString()} of {plural(data.total, 'game')}
                        </span>
                        {data.pages > 1 && (
                            <div className="flex items-center gap-2">
                                <PageLink href={gamesHref(filters, { page: page - 1 })} disabled={page <= 1}>
                                    <ChevronLeft className="h-4 w-4" /> Newer
                                </PageLink>
                                <span className="num px-1">
                                    Page {page} of {data.pages}
                                </span>
                                <PageLink href={gamesHref(filters, { page: page + 1 })} disabled={page >= data.pages}>
                                    Older <ChevronRight className="h-4 w-4" />
                                </PageLink>
                            </div>
                        )}
                    </nav>
                </>
            )}
        </div>
    );
}

function PageLink({ href, disabled, children }: { href: string; disabled: boolean; children: React.ReactNode }): React.ReactElement {
    if (disabled) return <span className="flex items-center gap-1 rounded-lg border border-line px-3 py-1.5 text-fg-4">{children}</span>;
    return (
        <Link href={href} className={cn('flex items-center gap-1 rounded-lg border border-line bg-ink-1 px-3 py-1.5 text-fg-2 transition-colors hover:border-line-2 hover:text-fg')}>
            {children}
        </Link>
    );
}
