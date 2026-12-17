import type { Metadata } from 'next';
import { FileText, ScanSearch, Sparkles } from 'lucide-react';
import { getAnalysis } from '@/lib/analysis';
import { CHEMISTRY_INFO, CHEMISTRY_MORE } from '@/lib/chemistry';
import { SESSION_GAP_MIN } from '@/lib/insights';
import { aiConfigured } from '@/lib/analysis/ai/config';
import { readNotes, type NoteState } from '@/lib/analysis/ai/notes';
import { starterQuestions } from '@/lib/analysis/ai/starters';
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
    const a = await getAnalysis();
    const ai = aiConfigured();
    const wanted: { kind: NoteState['kind']; key: string }[] = [
        { kind: 'group', key: 'all' },
        { kind: 'trends', key: 'all' },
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
                            <InfoTip text={SAMPLE_INFO[t.sample]} more={EVIDENCE_INFO} />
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
                                sub="About the whole group across every game, written from the numbers on this page and refreshed when new games come in"
                                info="Written by Claude from the numbers on this page, told not to invent any. It can still misread things, so the sections below are the source of truth."
                            />
                            <div className="grid gap-4 lg:grid-cols-2">
                                <ReportCard icon={<FileText />} title="State of the group" sub={`All ${t.games} games · ${t.players} players`}>
                                    <AiNote initial={note('group', 'all')} enabled={ai} />
                                </ReportCard>
                                <ReportCard icon={<Sparkles />} title="How this group plays" sub="Patterns across every game">
                                    <AiNote initial={note('trends', 'all')} enabled={ai} />
                                </ReportCard>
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
                                info="Which stats are above a player's usual more often in wins than in losses. Association, not cause: winning teams also defend leads."
                                more={`Each game is split by whether a stat was above that player's own median or not, and the win rates are compared. Ranked by a point-biserial correlation test (for "everyone", tested against the number of games, since four lines share each game). Outcome stats like goals and rating are left out because they're part of winning by definition. Association, not cause: winning teams also defend leads. Players need ${a.wins.minGames}+ games with two wins and two losses. ${EVIDENCE_INFO}`}
                            />
                            <WhatWins a={a} />
                        </section>

                        <section id="duos" className="scroll-mt-28">
                            <Head
                                id="duos"
                                title="Duo chemistry"
                                sub="How every pair plays together, and how they do vs what their individual levels predict · full breakdown on Teams"
                                info={CHEMISTRY_INFO}
                                more={`${CHEMISTRY_MORE} Skill-adjusted win % above is a separate logistic team-strength model on results only: each player's win chance with an average teammate against average opponents, pulled toward 50% until there are enough games.`}
                            />
                            <Duos a={a} />
                        </section>

                        <section id="form" className="scroll-mt-28">
                            <Head
                                id="form"
                                title="Form"
                                sub="Recent games vs everything before them"
                                info="Each player's recent games vs their earlier ones. Heating up or cooling off means a real move, bigger than their usual game-to-game swing."
                                more="Each player's last few games (about a quarter of their games, 3 to 20) compared with their earlier games using Welch's t-test on match rating. Heating up or cooling off needs a move of at least half the player's usual game-to-game swing that isn't obviously noise. The line shows every rating, recent games highlighted; the dashed line is an ordinary game."
                            />
                            <Form a={a} />
                        </section>

                        <section id="consistency" className="scroll-mt-28">
                            <Head
                                id="consistency"
                                title="Consistency"
                                sub="Steadiest to most boom-or-bust, by how much match rating swings"
                                info="How much each player's rating swings game to game: lower means you know what you'll get. Overlapping ranges mean the order could still change."
                                more="Standard deviation of each player's match ratings. With few games the spread itself is uncertain, so each comes with a 95% interval (chi-square); overlapping intervals mean the ranking could still change. Players need three rated games."
                            />
                            <Consistency a={a} />
                        </section>

                        <section id="archetypes" className="scroll-mt-28">
                            <Head
                                id="archetypes"
                                title="Playstyle archetypes"
                                sub={a.archetypes.clustered ? `${a.archetypes.k} styles found by clustering everyone's per-game numbers` : 'What makes each player different'}
                                info="Players grouped by how they play, compared with the group. Each group is named after what it leans on most."
                                more={`Each player's averages (${a.archetypes.features.map((f) => f.label.toLowerCase()).join(', ')}) are standardised against the group, then grouped with k-means. The number of archetypes is picked by the silhouette score, up to half the number of players${a.archetypes.silhouette != null ? ` (this split scores ${a.archetypes.silhouette.toFixed(2)}; above 0.25 is a clear structure, below is loose)` : ''}. Names come from what each cluster's centre leans on most. Players need ${a.archetypes.minGames}+ games.`}
                            />
                            <Archetypes a={a} />
                        </section>

                        <section id="nights" className="scroll-mt-28">
                            <Head
                                id="nights"
                                title="Warm-up and fatigue"
                                sub="Does anyone get better, or worse, as the night goes on?"
                                info="Whether ratings rise or fall as a night goes on, measured against each player's own average so it's not just who stayed late."
                                more={`Games are grouped into nights (a ${SESSION_GAP_MIN}-minute gap starts a new one). Ratings are compared with each player's own average first, so a night where only the strong players stayed late doesn't look like everyone improving. The trend is a regression of that difference on the game number.`}
                            />
                            <Nights a={a} />
                        </section>

                        <section id="scoring" className="scroll-mt-28">
                            <Head
                                id="scoring"
                                title="How games unfold"
                                sub="First goals, leads, comebacks and when the goals come"
                                info="When goals happen on the match clock. The faint band is the range the true rate probably sits in, given how few games there are."
                            />
                            <Scoring a={a} />
                        </section>

                        <section id="finishing" className="scroll-mt-28">
                            <Head
                                id="finishing"
                                title="Finishing"
                                sub="Goals scored vs the quality of chances (xG)"
                                info="Goals vs expected goals (xG). Above means clinical finishing (or luck); below means wasted chances (or great keeping)."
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
