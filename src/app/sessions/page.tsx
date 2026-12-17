import Link from 'next/link';
import type { Metadata } from 'next';
import { ArrowRight, CalendarDays, Crown, Star } from 'lucide-react';
import { getSeriesCareers, getSessions, type Session } from '@/lib/insights';
import { safeTimeZone } from '@/lib/leaderQueries';
import { TimeZoneSync } from '@/components/leaders/TimeZoneSync';
import { InfoTip, SectionTitle } from '@/components/overview/Cards';
import { Avatar } from '@/components/ui/primitives';
import { SectionNav } from '@/components/ui/SectionNav';
import { SeriesCareerTable } from '@/components/sessions/SeriesCareerTable';
import { nightLabel, playerMap, SeriesLine, SeriesRecords, SERIES_RECORD_INFO } from '@/components/sessions/parts';
import { RATING_INFO, RATING_MORE } from '@/lib/rating';
import { RatingPopover } from '@/components/game/RatingPopover';
import { plural } from '@/lib/format';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Sessions' };

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

function NightCard({ s, tz, q }: { s: Session; tz: string; q: string }): React.ReactElement {
    const players = playerMap(s);
    const label = nightLabel(s.start, s.end, tz);
    const star = s.star ? players.get(s.star.playerId) : undefined;
    const sizes = [...new Set(s.games.map((g) => g.teamSize))].sort().map((n) => `${n}v${n}`);
    const href = `/sessions/${s.id}${q}`;

    return (
        <article className="panel hover:border-line-2 overflow-hidden transition-colors">
            <div className="border-line flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-4 py-3 sm:px-5">
                <Link href={href} className="group flex min-w-0 items-baseline gap-2.5">
                    <h2 className="group-hover:text-signal text-[17px] font-semibold tracking-tight">{label.day}</h2>
                    <span className="num text-fg-3 text-[13px]">{label.range}</span>
                </Link>
                <span className="text-fg-3 text-[13px]">
                    {plural(s.games.length, 'game')} · {plural(s.series.filter((x) => x.kind === 'series').length, 'series', 'series')} · {sizes.join(', ')}
                </span>
                <span className="flex items-center gap-3 sm:ml-auto">
                    {s.star && star && (
                        <Link
                            href={`/games/${s.star.gameId}`}
                            title="Night star: best single-game rating of the night"
                            className="group border-gold/25 bg-gold/[0.05] hover:border-gold/45 flex min-w-0 items-center gap-2 rounded-full border py-1 pr-3 pl-1 transition-colors"
                        >
                            <Avatar name={star.name} src={star.img} size={22} className="!rounded-full" />
                            <Star className="text-gold h-3 w-3 shrink-0 fill-current" />
                            <span className="group-hover:text-signal max-w-[8rem] truncate text-[13px] font-medium">{star.name}</span>
                            <RatingPopover value={s.star.rating} size="sm" name={star.name} gameId={s.star.gameId} playerId={s.star.playerId} />
                        </Link>
                    )}
                    <Link href={href} className="text-fg-3 hover:text-fg ml-auto flex shrink-0 items-center gap-1 text-[13px] font-medium transition-colors">
                        Recap
                        <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                </span>
            </div>

            <div className="grid gap-5 p-4 sm:p-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:gap-10">
                <div className="flex flex-col gap-2.5">
                    <div className="text-fg-4 text-[12px] font-medium">Series</div>
                    {s.series.map((sr) => (
                        <SeriesLine key={sr.games[0].id} series={sr} players={players} />
                    ))}
                </div>
                <div className="flex flex-col gap-1">
                    <div className="text-fg-4 text-[12px] font-medium">Series records</div>
                    <SeriesRecords players={s.players} />
                </div>
            </div>
        </article>
    );
}

export default async function SessionsPage({ searchParams }: { searchParams: Promise<SP> }): Promise<React.ReactElement> {
    const sp = await searchParams;
    const tzParam = one(sp.tz) ?? null;
    const tz = safeTimeZone(tzParam ?? undefined);
    const [sessions, careers] = await Promise.all([getSessions(), getSeriesCareers()]);
    const search = tzParam ? `tz=${encodeURIComponent(tzParam)}` : '';
    const q = search ? `?${search}` : '';
    const seriesCount = sessions.reduce((a, s) => a + s.series.filter((x) => x.kind === 'series').length, 0);
    const sweeps = sessions.reduce((a, s) => a + s.series.filter((x) => x.sweep).length, 0);

    return (
        <div className="flex flex-col gap-10 pt-4">
            <TimeZoneSync current={tzParam} search={search} />
            <header className="flex flex-col gap-5">
                <div>
                    <h1 className="text-[40px] leading-tight font-bold tracking-tight">Sessions</h1>
                    <p className="text-fg-3">Every night we&apos;ve played, the series inside it, and who came out on top</p>
                </div>
                <div className="border-line bg-line grid grid-cols-2 gap-px overflow-hidden rounded-[14px] border sm:grid-cols-4">
                    {[
                        { label: 'Nights', value: sessions.length },
                        { label: 'Series', value: seriesCount },
                        { label: 'Sweeps', value: sweeps },
                        { label: 'Games per night', value: sessions.length ? (sessions.reduce((a, s) => a + s.games.length, 0) / sessions.length).toFixed(1) : '–' }
                    ].map((k) => (
                        <div key={k.label} className="bg-ink-1 px-4 py-3">
                            <div className="text-fg-3 text-[12px]">{k.label}</div>
                            <div className="num text-[22px] font-semibold tracking-tight">{k.value}</div>
                        </div>
                    ))}
                </div>
            </header>

            <SectionNav
                items={[
                    { id: 'nights', label: 'Nights' },
                    { id: 'series-careers', label: 'Series careers' }
                ]}
            />

            {sessions.length === 0 ? (
                <div className="panel text-fg-3 px-6 py-20 text-center">No games yet. Drop some replays anywhere on the page.</div>
            ) : (
                <>
                    <section id="nights" className="scroll-mt-28">
                        <SectionTitle
                            icon={<CalendarDays />}
                            tone="violet"
                            title="Nights"
                            sub="Newest first · a gap of an hour or more starts a new night"
                            info={SERIES_RECORD_INFO}
                            aside={
                                <span className="text-fg-3 flex items-center gap-1 text-[12px]">
                                    <Star className="text-gold h-3 w-3 fill-current" />
                                    Night star: best single-game rating
                                    <InfoTip text={RATING_INFO} more={RATING_MORE} />
                                </span>
                            }
                        />
                        <div className="flex flex-col gap-4">
                            {sessions.map((s) => (
                                <NightCard key={s.id} s={s} tz={tz} q={q} />
                            ))}
                        </div>
                    </section>

                    <section id="series-careers" className="scroll-mt-28">
                        <SectionTitle
                            icon={<Crown />}
                            tone="yellow"
                            title="Series careers"
                            sub="Every night added up: who wins series, who gets swept"
                            info="Series records across every night. Win % only counts decided series, so it doesn't reward playing more nights."
                        />
                        <SeriesCareerTable careers={careers} />
                    </section>
                </>
            )}
        </div>
    );
}
