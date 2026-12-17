import { RatingRange } from '@/components/overview/RatingRange';
import { minGamesFor } from '@/lib/minGames';
import { RatingPopover } from '@/components/game/RatingPopover';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { ArrowLeft, ArrowUpRight, Play } from 'lucide-react';
import { STATS, statBySlug } from '@/lib/statCatalog';
import { fmtStat, getStatDetail } from '@/lib/statQueries';
import { Avatar } from '@/components/ui/primitives';
import { InfoTip } from '@/components/overview/InfoTip';
import { SectionNav } from '@/components/ui/SectionNav';
import { MOMENT_TYPES, watchHref, type MomentType } from '@/components/viewer/links';
import { cn } from '@/lib/utils';
import { RatingChecks } from '@/components/stats/RatingChecks';
import { getLastTuneup } from '@/lib/ratingTuneup';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
    const stat = statBySlug((await params).slug);
    return { title: stat?.label ?? 'Stat' };
}

/** Why the watchable moments can be fewer than the total. */
const MOMENT_NOTE: Record<string, string> = {
    'flip-resets': 'The total counts every reset gained (the game’s own counter); these are the ones used on the ball.',
    'wall-aerials': 'Only wall aerials that ended in a shot are marked as moments.'
};

const date = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

/** Everything about one stat: who leads it, the best games, every time it happened. */
export default async function StatPage({
    params,
    searchParams
}: {
    params: Promise<{ slug: string }>;
    searchParams: Promise<{ player?: string }>;
}): Promise<React.ReactElement> {
    const stat = statBySlug((await params).slug);
    const focus = (await searchParams).player;
    if (!stat) notFound();
    const isRating = stat.slug === 'rating';
    const [d, tuneup] = await Promise.all([getStatDetail(stat), isRating ? getLastTuneup() : null]);
    const minGames = minGamesFor(d.players.map((p) => p.games));
    const ranked = d.players.filter((p) => p.games >= minGames);
    const others = d.players.filter((p) => p.games < minGames);
    const shown = (v: number) => fmtStat(stat, v, true);
    // Shared ranks (1, 1, 3) when the shown numbers match.
    const ranks: number[] = [];
    ranked.forEach((p, i) => ranks.push(i > 0 && shown(p.value) === shown(ranked[i - 1].value) ? ranks[i - 1] : i + 1));
    const tied = (r: number) => ranks.filter((x) => x === r).length > 1;
    const top = Math.max(...ranked.map((p) => Math.abs(p.value)), 0) || 1;
    const isCount = stat.kind === 'count';
    // Best-game links open the viewer with that player's moments of this kind as chapters, when the viewer supports it.
    const momentType = (MOMENT_TYPES as readonly string[]).includes(stat.event ?? '') ? (stat.event as MomentType) : undefined;
    const related = STATS.filter((s) => s.section === stat.section && s.slug !== stat.slug).slice(0, 8);

    const nav = [
        { id: 'leaderboard', label: 'Leaderboard' },
        { id: 'best-games', label: 'Best games' },
        ...(d.moments.length ? [{ id: 'moments', label: `Every ${stat.label.toLowerCase().replace(/s$/, '')}` }] : []),
        ...(isRating ? [{ id: 'checks', label: 'How we check it' }] : [])
    ];

    return (
        <div className="flex flex-col gap-8 pt-4">
            <header className="flex flex-col gap-3">
                <Link href="/stats" className="text-fg-3 hover:text-fg inline-flex w-fit items-center gap-1.5 text-[13px]">
                    <ArrowLeft className="h-3.5 w-3.5" />
                    All stats
                </Link>
                <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
                    <h1 className="text-[36px] leading-tight font-bold tracking-tight">{stat.label}</h1>
                    {stat.section && (
                        <Link
                            href={`/#${stat.section}`}
                            className="text-fg-3 hover:text-fg mb-2 inline-flex items-center gap-1 text-[13px]"
                        >
                            On the overview <ArrowUpRight className="h-3.5 w-3.5" />
                        </Link>
                    )}
                </div>
                <p className="text-fg-2 max-w-2xl text-[15px]">{stat.info}</p>
                <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {isCount && <Kpi label="All-time total" value={Math.round(d.totals.all).toLocaleString()} />}
                    {isCount && (
                        <Kpi
                            label="Games with one"
                            value={`${d.totals.gamesWith} of ${d.totals.games}`}
                            sub={d.totals.games ? `${Math.round((d.totals.gamesWith / d.totals.games) * 100)}% of games` : undefined}
                        />
                    )}
                    {ranked[0] && (
                        <Kpi
                            label={tied(1) ? 'Tied for first' : 'Leader'}
                            value={ranked.filter((_, i) => ranks[i] === 1).map((p) => p.name).join(' & ')}
                            sub={`${shown(ranked[0].value)}${isCount || stat.kind === 'seconds' || stat.kind === 'distance' ? ' per game' : ''}`}
                        />
                    )}
                    {d.games[0] && <Kpi label="Single-game record" value={fmtStat(stat, d.games[0].value, false)} sub={`${d.games[0].name} · ${date(d.games[0].playedAt)}`} />}
                </div>
            </header>

            <SectionNav items={nav} />

            <section id="leaderboard" className="scroll-mt-28">
                <SectionHead
                    title="Leaderboard"
                    sub={`${isCount ? 'Per game' : stat.kind === 'max-speed' ? 'Best ever' : 'Average'} · at least ${minGames} games to rank${stat.asc ? ' · lowest first' : ''}`}
                    info={stat.info}
                />
                <div className="panel overflow-hidden">
                    {[...ranked, ...others].map((p, i) => {
                        const isRanked = i < ranked.length;
                        const rank = ranks[i];
                        return (
                            <Link
                                key={p.id}
                                id={`p-${p.id}`}
                                href={`/players/${p.id}`}
                                aria-current={p.id === focus ? 'true' : undefined}
                                className={cn(
                                    'group border-line grid scroll-mt-32 grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-3 border-t px-4 py-2.5 first:border-t-0 hover:bg-white/[0.02]',
                                    !isRanked && 'opacity-50',
                                    p.id === focus && 'bg-signal/10 ring-signal/50 ring-1 ring-inset'
                                )}
                            >
                                <span className={cn('num text-right text-[13px]', rank === 1 ? 'text-gold font-semibold' : 'text-fg-3')}>
                                    {isRanked ? (tied(rank) ? `T${rank}` : rank) : '–'}
                                </span>
                                <div className="flex min-w-0 flex-col gap-1.5">
                                    <div className="flex min-w-0 items-center gap-2.5">
                                        <Avatar name={p.name} src={p.img} size={26} className="!rounded-full" />
                                        <span className="group-hover:text-signal truncate font-medium">{p.name}</span>
                                        <span className="text-fg-3 shrink-0 text-[12px]">
                                            {p.games} games
                                            {isCount && ` · ${Math.round(p.total).toLocaleString()} total · in ${p.gamesWith}`}
                                        </span>
                                    </div>
                                    <div className="bg-ink-3 h-1.5 overflow-hidden rounded-full">
                                        <div
                                            className={cn('h-full rounded-full', stat.asc ? 'bg-loss/80' : 'bg-signal')}
                                            style={{ width: `${Math.max(2, (Math.abs(p.value) / top) * 100)}%` }}
                                        />
                                    </div>
                                </div>
                                {p.rating ? (
                                    <RatingRange rating={p.rating} playerId={p.id} name={p.name} size="md" />
                                ) : (
                                    <span className="num text-[17px] font-semibold tracking-tight">{shown(p.value)}</span>
                                )}
                            </Link>
                        );
                    })}
                    {d.players.length === 0 && <p className="text-fg-3 px-4 py-8 text-center text-[13px]">No data yet</p>}
                </div>
            </section>

            <section id="best-games" className="scroll-mt-28">
                <SectionHead title="Best games" sub={stat.asc ? 'The most in a single game (not a good thing)' : 'The most in a single game'} />
                {d.games.length ? (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
                        {d.games.map((g, i) => (
                            <div key={g.gpId} className="panel flex items-center gap-3 px-3.5 py-2.5">
                                <span className="num text-fg-3 w-5 text-right text-[12px]">{i + 1}</span>
                                <Avatar name={g.name} src={g.img} size={28} className="!rounded-full" />
                                <div className="min-w-0 flex-1">
                                    <div className="truncate text-[14px] font-medium">{g.name}</div>
                                    <Link href={`/games/${g.gameId}`} className="text-fg-3 hover:text-fg text-[12px]">
                                        {date(g.playedAt)} · {g.score} · <span className={g.won ? 'text-[#34d399]' : 'text-loss'}>{g.won ? 'W' : 'L'}</span>
                                    </Link>
                                </div>
                                {stat.column === 'rating' ? (
                                    <RatingPopover value={g.value} size="md" name={g.name} gameId={g.gameId} playerId={g.playerId} />
                                ) : (
                                    <span className="num text-[16px] font-semibold">{fmtStat(stat, g.value, false)}</span>
                                )}
                                <Link
                                    href={watchHref(g.gameId, { player: g.gpId, moments: momentType })}
                                    className="bg-ink-3 text-fg-2 hover:bg-ink-4 hover:text-fg rounded-md p-1.5 transition-colors"
                                    aria-label="Watch in 3D"
                                >
                                    <Play className="h-3 w-3 fill-current" />
                                </Link>
                            </div>
                        ))}
                    </div>
                ) : (
                    <p className="panel text-fg-3 px-4 py-8 text-center text-[13px]">Nobody has one yet</p>
                )}
            </section>

            {d.moments.length > 0 && (
                <section id="moments" className="scroll-mt-28">
                    <SectionHead
                        title={`Every ${stat.label.toLowerCase().replace(/s$/, '')}`}
                        sub={
                            isCount && d.moments.length < d.totals.all
                                ? `The ${d.moments.length} the replay can pinpoint, newest first · click to watch in 3D. ${MOMENT_NOTE[stat.slug] ?? 'Not every one can be placed at an exact moment.'}`
                                : `${d.moments.length}${d.moments.length === 300 ? '+' : ''} moments, newest first · click to watch it in 3D`
                        }
                    />
                    <div className="panel overflow-hidden">
                        {d.moments.map((m, i) => (
                            <Link
                                key={i}
                                href={watchHref(m.gameId, { t: m.time, player: m.gpId ?? undefined })}
                                className="group border-line flex items-center gap-3 border-t px-4 py-2 text-[13px] first:border-t-0 hover:bg-white/[0.02]"
                            >
                                <Play className="text-fg-3 group-hover:text-fg h-3 w-3 shrink-0 fill-current" />
                                {m.name ? (
                                    <>
                                        <Avatar name={m.name} src={m.img} size={20} className="!rounded-full" />
                                        <span
                                            className={cn('truncate font-medium', m.team === 0 ? 'text-blue' : m.team === 1 ? 'text-orange' : '')}
                                        >
                                            {m.name}
                                        </span>
                                    </>
                                ) : (
                                    <span className="text-fg-2">{m.team === 0 ? 'Blue' : m.team === 1 ? 'Orange' : 'Team'}</span>
                                )}
                                {m.tags
                                    .filter((t) => !t.includes(':') && t !== 'team')
                                    .slice(0, 3)
                                    .map((t) => (
                                        <span key={t} className="bg-ink-3 text-fg-2 hidden rounded px-1.5 py-0.5 text-[11px] sm:inline">
                                            {t.replace(/_/g, ' ')}
                                        </span>
                                    ))}
                                <span className="text-fg-3 num ml-auto shrink-0 text-[12px]">
                                    {date(m.playedAt)} · {clock(m.time)}
                                </span>
                            </Link>
                        ))}
                    </div>
                </section>
            )}

            {isRating && (
                <section id="checks" className="scroll-mt-28">
                    <SectionHead
                        title="How we check the ratings"
                        sub="Does the match rating measure the player, or just the score? Worked out by the rating tune-up, not on every visit"
                    />
                    <RatingChecks last={tuneup} />
                </section>
            )}

            {related.length > 0 && (
                <section>
                    <SectionHead title="Related stats" />
                    <div className="flex flex-wrap gap-2">
                        {related.map((r) => (
                            <Link
                                key={r.slug}
                                href={`/stats/${r.slug}`}
                                className="border-line bg-ink-1 hover:border-line-2 text-fg-2 hover:text-fg rounded-lg border px-3 py-1.5 text-[13px] transition-colors"
                            >
                                {r.label}
                            </Link>
                        ))}
                    </div>
                </section>
            )}
        </div>
    );
}

function Kpi({ label, value, sub }: { label: string; value: string; sub?: string }): React.ReactElement {
    return (
        <div className="panel flex min-w-0 flex-col gap-1 px-4 py-3">
            <span className="text-fg-3 text-[12px]">{label}</span>
            <span className="num truncate text-[20px] font-semibold tracking-tight" title={value}>
                {value}
            </span>
            {sub && <span className="text-fg-3 truncate text-[12px]">{sub}</span>}
        </div>
    );
}

function SectionHead({ title, sub, info }: { title: string; sub?: string; info?: string }): React.ReactElement {
    return (
        <div className="mb-3">
            <h2 className="flex items-center gap-1.5 text-[18px] font-semibold tracking-tight">
                {title}
                {info && <InfoTip text={info} />}
            </h2>
            {sub && <p className="text-fg-3 text-[13px]">{sub}</p>}
        </div>
    );
}
