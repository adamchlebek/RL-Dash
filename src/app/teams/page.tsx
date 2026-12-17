import type { Metadata } from 'next';
import Link from 'next/link';
import { FileText, HeartHandshake, Link2, ThumbsDown, Trophy, Users, Users2 } from 'lucide-react';
import { getAnalysis } from '@/lib/analysis';
import { aiConfigured } from '@/lib/analysis/ai/config';
import { readNotes } from '@/lib/analysis/ai/notes';
import { CHEM_MIN_GAMES, CHEM_TRIO_MIN_GAMES, CHEMISTRY_INFO, CHEMISTRY_MORE, type Lineup } from '@/lib/chemistry';
import { AiNote } from '@/components/analysis/AiNote';
import { InfoTip, RecordCard, SectionTitle } from '@/components/overview/Cards';
import { SectionNav } from '@/components/ui/SectionNav';
import { Avatar } from '@/components/ui/primitives';
import { LineupTable } from '@/components/teams/LineupTable';
import { ChemChip, ChemScore } from '@/components/teams/ChemBar';

/** Pairings need this many games together before they get a written analysis. */
const WRITEUP_MIN_GAMES = 3;

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Teams' };

function LineupCard({ label, info, l, tone, icon }: { label: string; info: string; l: Lineup | undefined; tone: 'green' | 'red'; icon: React.ReactNode }): React.ReactElement {
    return (
        <RecordCard
            label={label}
            icon={icon}
            tone={tone}
            info={info}
            record={
                l && l.score != null
                    ? {
                          value: l.score,
                          display: `${l.score}`,
                          who: l.players.map((p) => ({ id: p.playerId, name: p.name, img: p.img })),
                          sub: `chemistry · ${l.wins}–${l.games - l.wins}${l.early ? ' · early' : ''}`
                      }
                    : null
            }
        />
    );
}

/** Best and worst rated lineups of a mode (the worst only if it isn't also the best). */
function ends(rows: Lineup[]): [Lineup | undefined, Lineup | undefined] {
    const rated = rows.filter((l) => l.score != null);
    const best = rated[0];
    const worst = rated.length > 1 ? rated.at(-1) : undefined;
    return [best, worst];
}

function DuoWriteup({ l }: { l: Lineup }): React.ReactElement {
    return (
        <div className="panel flex min-w-0 flex-col gap-2.5 p-4">
            <div className="flex items-center gap-2.5">
                <span className="flex shrink-0 -space-x-1.5">
                    {l.players.map((p) => (
                        <Avatar key={p.playerId} name={p.name} src={p.img} size={24} className="ring-ink-1 !rounded-full ring-2" />
                    ))}
                </span>
                <span className="min-w-0 truncate text-[14px] font-semibold">{l.players.map((p) => p.name).join(' + ')}</span>
                <span className="ml-auto shrink-0">
                    <ChemScore score={l.score} early={l.early} games={l.games} compact min={l.players.length > 2 ? CHEM_TRIO_MIN_GAMES : CHEM_MIN_GAMES} />
                </span>
            </div>
            <p className="text-fg-2 text-[13px] leading-relaxed">{l.summary}</p>
            {l.score != null && (l.strength || l.friction) && (
                <div className="flex flex-wrap gap-1">
                    {l.strength && <ChemChip text={l.strength.text} good />}
                    {l.friction && <ChemChip text={l.friction.text} good={false} />}
                </div>
            )}
        </div>
    );
}

export default async function TeamsPage(): Promise<React.ReactElement> {
    const a = await getAnalysis();
    const chem = a.chemistry;
    const ai = aiConfigured();
    const [note] = a.totals.games ? await readNotes([{ kind: 'teams', key: 'all' }]) : [null];
    const duos2 = chem.duos.filter((d) => d.mode === 2);
    const pairs3 = chem.duos.filter((d) => d.mode >= 3);
    const trios = chem.trios;
    const [best2, worst2] = ends(duos2);
    const [best3, worst3] = ends(trios);
    const rated = chem.duos.filter((d) => d.score != null);
    const chains = chem.duos.reduce((s, d) => s + d.counts.chains, 0);
    const pinches = chem.duos.reduce((s, d) => s + d.counts.pinches, 0);
    const writeups = [...chem.duos, ...chem.trios].filter((l) => l.games >= WRITEUP_MIN_GAMES).sort((x, y) => (y.score ?? -1) - (x.score ?? -1) || y.games - x.games);

    const nav = [
        { id: 'claude', label: 'Claude' },
        { id: 'lineups', label: 'Lineups' },
        { id: 'duos', label: 'Duos' },
        ...(pairs3.length ? [{ id: 'pairs-3s', label: '3s pairs' }] : []),
        ...(trios.length ? [{ id: 'trios', label: 'Trios' }] : []),
        { id: 'analysis', label: 'Team analysis' }
    ];
    const kpis = [
        { label: 'Teammate pairs', value: chem.duos.length },
        { label: 'Rated pairs', value: rated.length, info: `Pairs with ${CHEM_MIN_GAMES}+ games together get a chemistry score.` },
        { label: 'Best chemistry', value: rated[0]?.score ?? '–' },
        { label: 'Pinches that worked', value: pinches, info: 'Two teammates hitting the ball together on purpose: from different angles, the ball leaving much faster, toward something useful.' },
        { label: 'Passing chains', value: chains, info: 'Moves of 2+ passes in a row between teammates (A→B→A…).' }
    ];

    return (
        <div className="flex flex-col gap-12 pt-4">
            <header className="flex flex-col gap-4">
                <div className="flex flex-col gap-2">
                    <h1 className="from-blue to-orange w-fit bg-gradient-to-r via-[#a99dff] bg-clip-text text-[40px] leading-tight font-bold tracking-tight text-transparent">Teams</h1>
                    <p className="text-fg-3 max-w-2xl">
                        Who actually plays well together: not just who wins, but who stays out of each other&apos;s way, covers for each other and links up, from every replay.
                    </p>
                </div>
                <div className="border-line bg-line grid grid-cols-2 gap-px overflow-hidden rounded-[14px] border sm:grid-cols-5">
                    {kpis.map((k) => (
                        <div key={k.label} className="bg-ink-1 px-4 py-3 last:col-span-2 sm:last:col-span-1">
                            <div className="text-fg-3 flex items-center gap-1 text-[12px]">
                                {k.label}
                                {k.info && <InfoTip text={k.info} />}
                            </div>
                            <div className="num text-[22px] font-semibold tracking-tight">{k.value}</div>
                        </div>
                    ))}
                </div>
            </header>

            {a.totals.games === 0 ? (
                <div className="panel text-fg-3 px-6 py-20 text-center">No games yet. Drop some replays anywhere on the page.</div>
            ) : (
                <>
                    <SectionNav items={nav} />

                    <section id="claude" className="scroll-mt-28">
                        <SectionTitle
                            icon={<FileText />}
                            tone="violet"
                            title="Claude's take"
                            sub="The group's teamwork in three sentences"
                            info="Written by Claude from the chemistry numbers on this page, told not to invent any. The tables below are the source of truth."
                        />
                        <div className="panel p-5">{note ? <AiNote initial={note} enabled={ai} /> : <p className="text-fg-4 text-[13px]">Nothing to write about yet.</p>}</div>
                    </section>

                    <section id="lineups" className="scroll-mt-28">
                        <SectionTitle icon={<Trophy />} tone="yellow" title="Lineups" sub="Best and worst teams by chemistry" info={CHEMISTRY_INFO} more={CHEMISTRY_MORE} />
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                            <LineupCard label="Best 2s team" info={`Highest chemistry of any 2v2 duo with ${CHEM_MIN_GAMES}+ games together.`} l={best2} tone="green" icon={<Trophy />} />
                            <LineupCard label="Worst 2s team" info={`Lowest chemistry of any 2v2 duo with ${CHEM_MIN_GAMES}+ games together.`} l={worst2} tone="red" icon={<ThumbsDown />} />
                            <LineupCard label="Best 3s team" info={`Highest chemistry of any 3v3 lineup with ${CHEM_TRIO_MIN_GAMES}+ games together.`} l={best3} tone="green" icon={<Trophy />} />
                            <LineupCard label="Worst 3s team" info={`Lowest chemistry of any 3v3 lineup with ${CHEM_TRIO_MIN_GAMES}+ games together.`} l={worst3} tone="red" icon={<ThumbsDown />} />
                        </div>
                    </section>

                    <section id="duos" className="scroll-mt-28">
                        <SectionTitle icon={<HeartHandshake />} tone="green" title="Duo chemistry" sub="Every 2v2 pairing · Team play and Chemistry · tap a row for pillars, roles and clips" info={CHEMISTRY_INFO} more={CHEMISTRY_MORE} />
                        <LineupTable rows={duos2} min={CHEM_MIN_GAMES} empty="No 2v2 duos yet." />
                    </section>

                    {pairs3.length > 0 && (
                        <section id="pairs-3s" className="scroll-mt-28">
                            <SectionTitle icon={<Link2 />} tone="cyan" title="Pairs inside 3s teams" sub="The same chemistry, for two teammates in 3v3 games" info={CHEMISTRY_INFO} more={CHEMISTRY_MORE} />
                            <LineupTable rows={pairs3} min={CHEM_MIN_GAMES} empty="No 3v3 games yet." />
                        </section>
                    )}

                    {trios.length > 0 && (
                        <section id="trios" className="scroll-mt-28">
                            <SectionTitle
                                icon={<Users2 />}
                                tone="blue"
                                title="Trio chemistry"
                                sub={`Exact 3v3 lineups · rated from ${CHEM_TRIO_MIN_GAMES} games`}
                                info="Trios are scored on the same seven pillars as duos (3v3 weights), plus a share from their three pairs' chemistry. Pulled toward 50 until they've played plenty together."
                            />
                            <LineupTable rows={trios} min={CHEM_TRIO_MIN_GAMES} empty="No 3v3 lineups yet." />
                        </section>
                    )}

                    <section id="analysis" className="scroll-mt-28">
                        <SectionTitle
                            icon={<Users />}
                            tone="orange"
                            title="Team analysis"
                            sub={`Every pairing with ${WRITEUP_MIN_GAMES}+ games, in plain words`}
                            info="Written from the chemistry components: what this pairing does better or worse than the group's average pairing, with the numbers behind it."
                        />
                        {writeups.length ? (
                            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                                {writeups.map((l) => (
                                    <DuoWriteup key={`${l.mode}:${l.players.map((p) => p.playerId).join('|')}`} l={l} />
                                ))}
                            </div>
                        ) : (
                            <div className="panel text-fg-4 px-6 py-10 text-center text-[13px]">No pairing has 3 games together yet.</div>
                        )}
                        <p className="text-fg-4 mt-4 text-[12px]">
                            Results are also on the <Link href="/analysis#duos" className="text-fg-3 hover:text-fg underline underline-offset-2">analysis page</Link>, and each player&apos;s partners on their own page.
                        </p>
                    </section>
                </>
            )}
        </div>
    );
}
