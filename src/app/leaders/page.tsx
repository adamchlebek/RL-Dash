import Link from 'next/link';
import { CalendarDays, Crosshair, Footprints, Gauge, Goal, HeartHandshake, Rocket, Shield, Sparkles, Swords, Target, Users } from 'lucide-react';
import type { Metadata } from 'next';
import { getLeaderData, safeTimeZone, type LeaderMode } from '@/lib/leaderQueries';
import { SectionTitle } from '@/components/overview/Cards';
import { GROUPS } from '@/components/leaders/metrics';
import { MetricCard, TONE_HEX } from '@/components/leaders/MetricCard';
import { DuoTable, HeadToHead, WeekdayHeatmap } from '@/components/leaders/Social';
import { Segmented } from '@/components/leaders/Segmented';
import { TimeZoneSync } from '@/components/leaders/TimeZoneSync';
import { plural } from '@/lib/format';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Leaders' };

const GROUP_ICONS: Record<string, React.ReactNode> = {
    scoring: <Goal />,
    finishing: <Target />,
    defense: <Shield />,
    playmaking: <HeartHandshake />,
    duels: <Swords />,
    boost: <Rocket />,
    movement: <Gauge />,
    positioning: <Footprints />,
    mechanics: <Sparkles />
};

const MODES: { id: LeaderMode; label: string }[] = [
    { id: 'all', label: 'All modes' },
    { id: '2', label: '2v2' },
    { id: '3', label: '3v3' }
];

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function LeadersPage({ searchParams }: { searchParams: Promise<SP> }): Promise<React.ReactElement> {
    const sp = await searchParams;
    const rawMode = one(sp.mode);
    const mode: LeaderMode = MODES.some((m) => m.id === rawMode) ? (rawMode as LeaderMode) : 'all';
    const per: 'game' | 'total' = one(sp.per) === 'total' ? 'total' : 'game';
    const tzParam = one(sp.tz) ?? null;
    const tz = safeTimeZone(tzParam ?? undefined);

    const data = await getLeaderData(mode, tz);
    const maxGames = Math.max(0, ...data.players.map((p) => p.games));
    const defaultMin = Math.min(10, Math.max(1, Math.round(maxGames / 10)));
    const rawMin = Number(one(sp.minGames));
    const minGames = Number.isInteger(rawMin) && rawMin >= 1 ? rawMin : defaultMin;
    const qualified = data.players.filter((p) => p.games >= minGames);
    const byId = new Map(data.players.map((p) => [p.id, p]));

    const href = (patch: Record<string, string | null>) => {
        const q = new URLSearchParams();
        const cur: Record<string, string | null> = {
            mode: mode === 'all' ? null : mode,
            per: per === 'game' ? null : per,
            minGames: one(sp.minGames) ? String(minGames) : null,
            tz: tzParam,
            ...patch
        };
        for (const [k, v] of Object.entries(cur)) if (v) q.set(k, v);
        const s = q.toString();
        return s ? `/leaders?${s}` : '/leaders';
    };
    const search = new URLSearchParams(Object.entries(sp).flatMap(([k, v]) => (v == null ? [] : (Array.isArray(v) ? v : [v]).map((x) => [k, x])))).toString();

    const minOptions = [...new Set([1, 3, 5, 10, 25, 50, minGames])].filter((n) => n === 1 || n === minGames || n <= maxGames).sort((a, b) => a - b);

    return (
        <div className="flex flex-col gap-12 pt-4">
            <TimeZoneSync current={tzParam} search={search} />

            <header className="flex flex-col gap-5">
                <div>
                    <h1 className="text-[40px] leading-tight font-bold tracking-tight">Leaders</h1>
                    <p className="text-fg-3">
                        Every stat ranked, who plays best together, and who owns whom · {plural(data.games, 'game')}, {plural(qualified.length, 'qualifying player')}
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
                    <Segmented items={MODES.map((m) => ({ key: m.id, label: m.label, href: href({ mode: m.id === 'all' ? null : m.id }), active: mode === m.id }))} />
                    <Segmented
                        items={[
                            { key: 'game', label: 'Per game', href: href({ per: null }), active: per === 'game' },
                            { key: 'total', label: 'Totals', href: href({ per: 'total' }), active: per === 'total' }
                        ]}
                    />
                    <Segmented
                        label="Min. games"
                        items={minOptions.map((n) => ({ key: String(n), label: String(n), href: href({ minGames: String(n) }), active: minGames === n, title: `Only players with at least ${n} games` }))}
                    />
                </div>
                <nav className="flex flex-wrap gap-1.5 text-[13px]">
                    {[...GROUPS.map((g) => ({ id: g.id, title: g.title })), { id: 'duos', title: 'Duo chemistry' }, { id: 'h2h', title: 'Head to head' }, { id: 'weekdays', title: 'Days of the week' }].map((g) => (
                        <a key={g.id} href={`#${g.id}`} className="rounded-lg border border-line bg-ink-1 px-2.5 py-1 text-fg-3 transition-colors hover:border-line-2 hover:text-fg">
                            {g.title}
                        </a>
                    ))}
                </nav>
            </header>

            {data.games === 0 ? (
                <div className="panel px-6 py-20 text-center text-fg-3">No games in this mode yet.</div>
            ) : (
                <>
                    {qualified.length === 0 && (
                        <div className="panel px-6 py-6 text-center text-[13px] text-fg-3">
                            Nobody has {minGames}+ games yet.{' '}
                            <Link href={href({ minGames: '1' })} className="text-signal hover:underline">
                                Show everyone
                            </Link>
                        </div>
                    )}

                    {GROUPS.map((g) => (
                        <section key={g.id} id={g.id} className="scroll-mt-20">
                            <SectionTitle icon={GROUP_ICONS[g.id]} tone={g.tone} title={g.title} sub={g.sub} />
                            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                                {g.metrics.map((m) => (
                                    <MetricCard key={m.key} metric={m} players={qualified} perGame={per === 'game'} color={TONE_HEX[g.tone]} />
                                ))}
                            </div>
                        </section>
                    ))}

                    <section id="duos" className="scroll-mt-20">
                        <SectionTitle
                            icon={<Users />}
                            tone="green"
                            title="Duo chemistry"
                            sub={`Every teammate pair with ${minGames}+ games together`}
                            info="Win rate when the two play on the same team, compared with the average of each player's own overall win rate. Chemistry is the difference: positive means they win more together than they do on their own."
                        />
                        <DuoTable duos={data.duos} players={byId} minGames={minGames} />
                    </section>

                    <section id="h2h" className="scroll-mt-20">
                        <SectionTitle icon={<Crosshair />} tone="red" title="Head to head" sub="Each row player's record against each column player"
                            info="Only games where the two were on opposite teams. Read across a row: 3–1 means the row player won 3 and lost 1 of those games. Green leans wins, red leans losses; faint colours are small samples."
                        />
                        <HeadToHead h2h={data.h2h} players={qualified} />
                    </section>

                    <section id="weekdays" className="scroll-mt-20">
                        <SectionTitle icon={<CalendarDays />} tone="blue" title="Days of the week" sub="Win rate by weekday"
                            info="Win rate and record for each day of the week, in your local time zone. Faint cells have only a few games behind them."
                        />
                        <WeekdayHeatmap weekdays={data.weekdays} players={qualified} tz={tz} />
                    </section>
                </>
            )}
        </div>
    );
}
