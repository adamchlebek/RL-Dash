import type { Metadata } from 'next';
import { CalendarDays, FileText, ScanSearch } from 'lucide-react';
import { getAnalysis } from '@/lib/analysis';
import { aiConfigured } from '@/lib/analysis/ai/config';
import { readNotes, type NoteState } from '@/lib/analysis/ai/notes';
import { starterQuestions } from '@/lib/analysis/ai/starters';
import { getSessions } from '@/lib/insights';
import { SectionNav } from '@/components/ui/SectionNav';
import { InfoTip } from '@/components/overview/InfoTip';
import { LocalTime } from '@/components/ui/local-time';
import { AiNote } from '@/components/analysis/AiNote';
import { ScoutPicker } from '@/components/analysis/ScoutPicker';
import { ChatPanel } from '@/components/analysis/ChatPanel';
import { EVIDENCE_INFO, Head } from '@/components/analysis/parts';
import { Archetypes, Consistency, Duos, Finishing, Form, Nights, Scoring, WhatWins } from '@/components/analysis/Sections';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Analysis' };

const SAMPLE_INFO: Record<string, string> = {
    solid: 'Plenty of games: most patterns here are worth taking seriously.',
    decent: 'A fair number of games: strong patterns are probably real, small ones may still move.',
    thin: 'Not many games yet: treat most patterns as hints. They firm up (or vanish) as more games come in.',
    'too early': 'Very few games: almost everything here can still flip.'
};

function ReportCard({ icon, title, sub, children }: { icon: React.ReactNode; title: string; sub?: React.ReactNode; children: React.ReactNode }): React.ReactElement {
    return (
        <div className="panel flex min-w-0 flex-col gap-3 p-5">
            <div className="flex items-center gap-2.5">
                <span className="bg-signal/12 text-signal flex h-8 w-8 shrink-0 items-center justify-center rounded-lg [&>svg]:h-4 [&>svg]:w-4">{icon}</span>
                <div className="min-w-0">
                    <h3 className="text-[15px] leading-tight font-semibold">{title}</h3>
                    {sub && <p className="text-fg-4 truncate text-[12px]">{sub}</p>}
                </div>
            </div>
            {children}
        </div>
    );
}

export default async function AnalysisPage(): Promise<React.ReactElement> {
    const [a, sessions] = await Promise.all([getAnalysis(), getSessions()]);
    const ai = aiConfigured();
    const latest = sessions[0] ?? null;
    const wanted: { kind: NoteState['kind']; key: string }[] = [
        { kind: 'group', key: 'all' },
        ...(latest ? [{ kind: 'night' as const, key: latest.id }] : []),
        ...a.players.map((p) => ({ kind: 'scout' as const, key: p.id }))
    ];
    const notes = a.totals.games ? await readNotes(wanted) : [];
    const note = (kind: string, key: string) => notes.find((n) => n.kind === kind && n.key === key)!;
    const t = a.totals;

    const nav = [
        { id: 'claude', label: 'Claude' },
        { id: 'what-wins', label: 'What wins' },
        { id: 'duos', label: 'Duos' },
        { id: 'form', label: 'Form' },
        { id: 'consistency', label: 'Consistency' },
        { id: 'archetypes', label: 'Archetypes' },
        { id: 'nights', label: 'Nights' },
        { id: 'scoring', label: 'Scoring' },
        { id: 'finishing', label: 'Finishing' }
    ];

    return (
        <div className="pt-4 xl:grid xl:grid-cols-[minmax(0,1fr)_23rem] xl:gap-8">
            <div className="flex min-w-0 flex-col gap-12">
                <header className="flex flex-col gap-3">
                    <h1 className="from-blue to-orange w-fit bg-gradient-to-r via-[#a99dff] bg-clip-text text-[40px] leading-tight font-bold tracking-tight text-transparent">Analysis</h1>
                    <p className="text-fg-3 max-w-2xl">
                        What actually wins games, which duos click, who&apos;s on form and what kind of player everyone is. Plain statistics, honest about how many games they rest on, plus
                        Claude&apos;s take.
                    </p>
                    <div className="flex flex-wrap items-center gap-2 text-[13px]">
                        {[
                            `${t.games} game${t.games === 1 ? '' : 's'}`,
                            `${t.players} player${t.players === 1 ? '' : 's'}`,
                            `${t.nights} night${t.nights === 1 ? '' : 's'}`
                        ].map((x) => (
                            <span key={x} className="border-line bg-ink-1 num text-fg-2 rounded-lg border px-2.5 py-1">
                                {x}
                            </span>
                        ))}
                        <span className="border-line bg-ink-1 text-fg-2 inline-flex items-center gap-1 rounded-lg border px-2.5 py-1">
                            Sample: <span className="text-fg font-medium capitalize">{t.sample}</span>
                            <InfoTip text={`${SAMPLE_INFO[t.sample]} ${EVIDENCE_INFO}`} />
                        </span>
                        {t.last && (
                            <span className="text-fg-4">
                                · last game <LocalTime date={t.last} format="date" />
                            </span>
                        )}
                    </div>
                </header>

                {t.games === 0 ? (
                    <div className="panel text-fg-3 px-6 py-20 text-center">No games yet. Drop some replays anywhere on the page and the analysis fills in.</div>
                ) : (
                    <>
                        <SectionNav items={nav} className="xl:mr-0 xl:pr-0" />

                        <section id="claude" className="scroll-mt-28">
                            <Head
                                id="claude"
                                title="Claude's take"
                                sub="Written from the numbers on this page, refreshed when new games come in"
                                info="Claude (via the Vercel AI Gateway) is given the computed statistics as JSON and told not to invent numbers and to flag thin data. Each write-up is cached and only rewritten when the data changes. It can still misread things, so the sections below are the source of truth."
                            />
                            <div className="grid gap-4 lg:grid-cols-2">
                                <ReportCard icon={<FileText />} title="Group report" sub={`${t.games} games · ${t.players} players`}>
                                    <AiNote initial={note('group', 'all')} enabled={ai} />
                                </ReportCard>
                                {latest && (
                                    <ReportCard
                                        icon={<CalendarDays />}
                                        title="Latest night"
                                        sub={
                                            <>
                                                <LocalTime date={latest.start} format="date" /> · {latest.games.length} games
                                            </>
                                        }
                                    >
                                        <AiNote initial={note('night', latest.id)} enabled={ai} />
                                    </ReportCard>
                                )}
                            </div>
                            <div className="mt-4">
                                <ReportCard icon={<ScanSearch />} title="Scouting reports" sub="Pick a player">
                                    <ScoutPicker enabled={ai} options={a.players.map((p) => ({ id: p.id, name: p.name, img: p.img, games: p.games, note: note('scout', p.id) }))} />
                                </ReportCard>
                            </div>
                        </section>

                        <section id="what-wins" className="scroll-mt-28">
                            <Head
                                id="what-wins"
                                title="What wins games"
                                sub="Which stats separate wins from losses, measured against each player's own usual"
                                info={`Each game is split by whether a stat was above that player's own median or not, and the win rates are compared. Ranked by a point-biserial correlation test (for "everyone", tested against the number of games, since four lines share each game). Outcome stats like goals and rating are left out because they're part of winning by definition. Association, not cause: winning teams also defend leads. Players need ${a.wins.minGames}+ games with two wins and two losses. ${EVIDENCE_INFO}`}
                            />
                            <WhatWins a={a} />
                        </section>

                        <section id="duos" className="scroll-mt-28">
                            <Head
                                id="duos"
                                title="Duo chemistry"
                                sub="Teammates' actual win % vs what their individual strengths predict"
                                info="A logistic team-strength model is fitted to every result: each player gets a strength, and a team's win chance is based on the sum of its strengths minus the opponents'. Strengths are pulled towards average (ridge prior) so a few games can't make anyone look elite. A duo's expected win % uses their strengths against the opponents they actually faced. Chemistry is actual minus expected: positive means they win more together than two players of their level should."
                            />
                            <Duos a={a} />
                        </section>

                        <section id="form" className="scroll-mt-28">
                            <Head
                                id="form"
                                title="Form"
                                sub="Recent games vs everything before them"
                                info="Each player's last few games (about a quarter of their games, 3 to 20) compared with their earlier games using Welch's t-test on match rating. Heating up or cooling off needs a move of at least half the player's usual game-to-game swing that isn't obviously noise. The line shows every rating, recent games highlighted; the dashed line is 7.0."
                            />
                            <Form a={a} />
                        </section>

                        <section id="consistency" className="scroll-mt-28">
                            <Head
                                id="consistency"
                                title="Consistency"
                                sub="Steadiest to most boom-or-bust, by how much match rating swings"
                                info="Standard deviation of each player's match ratings: lower means you know what you'll get. With few games the spread itself is uncertain, so each comes with a 95% interval (chi-square); overlapping intervals mean the ranking could still change. Players need three rated games."
                            />
                            <Consistency a={a} />
                        </section>

                        <section id="archetypes" className="scroll-mt-28">
                            <Head
                                id="archetypes"
                                title="Playstyle archetypes"
                                sub={a.archetypes.clustered ? `${a.archetypes.k} styles found by clustering everyone's per-game numbers` : 'What makes each player different'}
                                info={`Each player's averages (${a.archetypes.features.map((f) => f.label.toLowerCase()).join(', ')}) are standardised against the group, then grouped with k-means. The number of archetypes is picked by the silhouette score, up to half the number of players${a.archetypes.silhouette != null ? ` (this split scores ${a.archetypes.silhouette.toFixed(2)}; above 0.25 is a clear structure, below is loose)` : ''}. Names come from what each cluster's centre leans on most. Players need ${a.archetypes.minGames}+ games.`}
                            />
                            <Archetypes a={a} />
                        </section>

                        <section id="nights" className="scroll-mt-28">
                            <Head
                                id="nights"
                                title="Warm-up and fatigue"
                                sub="Does anyone get better, or worse, as the night goes on?"
                                info="Games are grouped into nights (an hour's gap starts a new one). Ratings are compared with each player's own average first, so a night where only the strong players stayed late doesn't look like everyone improving. The trend is a regression of that difference on the game number."
                            />
                            <Nights a={a} />
                        </section>

                        <section id="scoring" className="scroll-mt-28">
                            <Head
                                id="scoring"
                                title="How games unfold"
                                sub="First goals, leads, comebacks and when the goals come"
                                info="Built from every goal's time on the match clock. Percentages show a 95% Wilson interval as the faint band: the range the true rate probably sits in, given how many games there are."
                            />
                            <Scoring a={a} />
                        </section>

                        <section id="finishing" className="scroll-mt-28">
                            <Head
                                id="finishing"
                                title="Finishing"
                                sub="Goals scored vs the quality of chances (xG)"
                                info="Expected goals add up the scoring chance of every shot. Scoring above it means clinical finishing (or luck); below means wasted chances (or great keeping). Tested as a Poisson count around the xG total."
                            />
                            <Finishing a={a} />
                        </section>
                    </>
                )}
            </div>
            {t.games > 0 && <ChatPanel enabled={ai} starters={starterQuestions(a)} />}
        </div>
    );
}
