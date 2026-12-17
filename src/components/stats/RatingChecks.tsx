import Link from 'next/link';
import { RATING_EVENT } from '@/lib/rating';
import { chanceRange, FORWARD_START, HEALTH_GAMES_NEEDED, type Hits, type RatingHealth } from '@/lib/ratingHealth';
import type { TuneupResult } from '@/lib/ratingTuneup';
import { InfoTip } from '@/components/overview/InfoTip';
import { cn } from '@/lib/utils';

type Verdict = 'good' | 'unclear' | 'bad';
const VERDICT: Record<Verdict, { label: string; cls: string }> = {
    good: { label: 'Looks right', cls: 'text-[#6ee7b7] bg-[#34d399]/10' },
    unclear: { label: 'Can’t tell yet', cls: 'text-fg-3 bg-ink-3' },
    bad: { label: 'Off', cls: 'text-[#ff9aa4] bg-loss/10' }
};

const pct = (h: Hits) => (h.n ? `${Math.round((h.hits / h.n) * 100)}%` : '–');
const share = (h: Hits) => (h.n ? h.hits / h.n : 0);
const r2 = (v: number | null) => (v == null ? '–' : v.toFixed(2));
const date = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

/** A winner-picking hit rate against the coin-flip range for that many games. */
function beatsChance(h: Hits): Verdict {
    const [, hi] = chanceRange(h.n);
    return h.n && share(h) > hi ? 'good' : h.n && share(h) < chanceRange(h.n)[0] ? 'bad' : 'unclear';
}

/**
 * "How we check the ratings" on /stats/rating: the stored result of the last
 * rating tune-up (ratingTuneup.ts). Shown as stored, never recomputed here.
 */
export function RatingChecks({ last }: { last: TuneupResult | null }): React.ReactElement {
    if (!last) {
        return (
            <p className="panel text-fg-3 px-4 py-6 text-[13px]">
                Not checked yet. The checks run with the rating tune-up, from the{' '}
                <Link href="/upload" className="text-signal hover:text-fg">
                    upload page
                </Link>{' '}
                (behind the password).
            </p>
        );
    }
    const h = last.health;
    const few = h.games < HEALTH_GAMES_NEEDED;
    const [cLo, cHi] = chanceRange(h.heldOut.winner.n);
    const coin = h.forward.models.find((m) => m.key === 'coin');
    const lines = h.perLine.filter((l) => RATING_EVENT.has(l.key));

    return (
        <div className="flex flex-col gap-3">
            <div className="panel flex flex-col gap-1.5 px-4 py-3 text-[13px]">
                <div className="text-fg-2">
                    Last checked {date(last.ranAt)} on {last.games} games · calibration {last.calibration.refitted ? `refitted (${last.calibration.refitted})` : 'not due for a refit'} · learned weights{' '}
                    {!last.weights.ran
                        ? 'not retrained'
                        : last.weights.decision === 'adopted'
                          ? 'updated'
                          : last.weights.decision === 'kept'
                            ? 'kept (the refit didn’t predict better)'
                            : `not changed yet (${last.weights.reason ?? 'too few games'})`}{' '}
                    · Power{' '}
                    {last.power.fitted ? `tuned (β ${last.power.beta}, τ ${last.power.tau})` : 'on its starting settings'}
                </div>
                <p className="text-fg-3 leading-relaxed">
                    {few ? (
                        <>
                            Honest summary: with {h.games} games the sanity checks look right, but nothing can yet show the rating predicts{' '}
                            <em>new</em> games better than luck would. One game is mostly noise, so that takes roughly {HEALTH_GAMES_NEEDED}+ games.
                            Treat small gaps between players as a coin toss until then.
                        </>
                    ) : (
                        <>Each check below says whether it holds on the {h.games} games so far. Predictions are always made on games the model didn&apos;t see.</>
                    )}
                </p>
            </div>

            <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
                <Group title="Sanity checks" info="These should come out high almost by design: goals, assists and the win line are part of the rating, so the winners usually rate higher. They catch something broken; they don’t prove the rating is smart.">
                    <Check
                        label="Winners have the higher average rating"
                        value={pct(h.sanity.winnerHigherAvg)}
                        sub={`${Math.round(h.sanity.winnerHigherAvg.hits)} of ${h.sanity.winnerHigherAvg.n} games`}
                        verdict={share(h.sanity.winnerHigherAvg) >= 0.75 ? 'good' : 'bad'}
                        info="In how many games the winning team’s average match rating beat the losing team’s. Partly circular (the scoreline is in the rating), so it should be high."
                    />
                    <Check
                        label="Top-rated player is the game’s MVP"
                        value={pct(h.sanity.topRatedIsMvp)}
                        sub={`${h.sanity.topRatedIsMvp.n} games with an MVP`}
                        verdict={share(h.sanity.topRatedIsMvp) >= 0.5 ? 'good' : 'unclear'}
                        info="How often our highest-rated player is the one Rocket League named MVP. The game’s MVP is mostly points on the scoreboard, so agreeing most of the time is a good sign; agreeing always would mean we add nothing."
                    />
                    <Check
                        label="Rating goes with winning"
                        value={r2(h.sanity.ratingWinCorr)}
                        sub="correlation, one game’s rating vs won"
                        verdict={(h.sanity.ratingWinCorr ?? 0) >= 0.3 ? 'good' : 'unclear'}
                        info="How strongly a player’s rating in a game goes with their team winning it (0 = not at all, 1 = perfectly). Also partly circular."
                    />
                </Group>

                <Group title="Does it measure the player?" info="Whether the rating picks up how someone plays, not just the score, and whether a player’s average is repeatable.">
                    <Check
                        label="Play without the scoreline vs goal difference"
                        value={r2(h.processVsGoalDiff.r)}
                        sub={`${h.processVsGoalDiff.n} games`}
                        verdict={(h.processVsGoalDiff.r ?? 0) >= 0.3 ? 'good' : 'unclear'}
                        info="The rating with goals, assists, the win line and goal-against blame taken out (just how you played the ball), team against team, compared with the game’s goal difference. High means the play itself, not just the score, tracks who wins the game."
                    />
                    <Check
                        label="Player averages repeat"
                        value={r2(h.splitHalf.r)}
                        sub={`split-half, ${h.splitHalf.players} players with 4+ games`}
                        verdict={h.splitHalf.r == null || h.splitHalf.players < 5 ? 'unclear' : h.splitHalf.r >= 0.7 ? 'good' : 'unclear'}
                        info="Split each player’s games into two random halves and compare the two averages across players (many times over, corrected to full length). 1 means a player’s average is perfectly repeatable; near 0 means it’s mostly which games happened to count. With few players and games it’s rough."
                    />
                    <Check
                        label="How much of a game’s rating is the player"
                        value={h.icc.rating == null ? '–' : `${Math.round(Math.max(0, h.icc.rating) * 100)}%`}
                        sub={`without the scoreline: ${h.icc.process == null ? '–' : `${Math.round(Math.max(0, h.icc.process) * 100)}%`}`}
                        verdict={h.icc.rating == null ? 'unclear' : h.icc.rating >= 0.1 ? 'good' : 'unclear'}
                        info="Of all the ups and downs in single-game ratings, the share that comes from who the player is rather than game-to-game swings (intraclass correlation). Single games are noisy in every sport, so 5–20% is normal; that’s why averages need many games."
                    />
                </Group>

                <Group title="Does it predict new games?" info="The real test: rate everyone without a game, then see if that picks the game’s winner. Until there are enough games, a good model and a coin can land in the same range.">
                    <Check
                        label="Average from other games picks the winner"
                        value={pct(h.heldOut.winner)}
                        sub={`chance alone: ${Math.round(cLo * 100)}–${Math.round(cHi * 100)}% · goal diff r ${r2(h.heldOut.goalR)}, xG r ${r2(h.heldOut.xgR)}`}
                        verdict={beatsChance(h.heldOut.winner)}
                        info="For each game, every player’s average rating from their other games; the team with the higher average is the pick. Also how well that gap lines up with the game’s goal and xG difference. A coin flip over this many games lands anywhere in the chance range 95% of the time."
                    />
                    <Check
                        label="Power without the game picks the winner"
                        value={pct(h.powerLoo)}
                        sub={`chance alone: ${Math.round(chanceRange(h.powerLoo.n)[0] * 100)}–${Math.round(chanceRange(h.powerLoo.n)[1] * 100)}%`}
                        verdict={beatsChance(h.powerLoo)}
                        info="The same, with Power refitted on every other game."
                    />
                    <div className="border-line border-t pt-2.5">
                        <div className="text-fg-3 mb-1.5 flex items-center gap-1 text-[12px]">
                            Each game from the ones before it ({h.forward.n} games)
                            <InfoTip
                                text={`Game by game in order: fit on every earlier game, predict the next (from game ${FORWARD_START + 1} on). Log loss and Brier score punish confident wrong picks; lower is better, and a coin flip scores ${coin ? coin.logLoss.toFixed(3) : '0.693'} and 0.250. Over few games the differences are mostly luck.`}
                            />
                        </div>
                        <table className="w-full text-[12px]">
                            <thead>
                                <tr className="text-fg-4 text-left">
                                    <th className="font-normal">Model</th>
                                    <th className="text-right font-normal">Log loss</th>
                                    <th className="text-right font-normal">Brier</th>
                                    <th className="text-right font-normal">Right</th>
                                </tr>
                            </thead>
                            <tbody>
                                {h.forward.models.map((m) => (
                                    <tr key={m.key} className={cn(m.key === 'power' ? 'text-fg' : 'text-fg-2')}>
                                        <td className="py-0.5 pr-2">{m.label}</td>
                                        <td className="num text-right">{m.logLoss.toFixed(3)}</td>
                                        <td className="num text-right">{m.brier.toFixed(3)}</td>
                                        <td className="num text-right">{Math.round(m.acc * 100)}%</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </Group>
            </div>

            <LineTable lines={lines} />
        </div>
    );
}

function Group({ title, info, children }: { title: string; info: string; children: React.ReactNode }): React.ReactElement {
    return (
        <div className="panel flex flex-col gap-3 p-4">
            <div className="flex items-center gap-1.5 text-[14px] font-semibold">
                {title}
                <InfoTip text={info} />
            </div>
            {children}
        </div>
    );
}

function Check({ label, value, sub, verdict, info }: { label: string; value: string; sub: string; verdict: Verdict; info: string }): React.ReactElement {
    const v = VERDICT[verdict];
    return (
        <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
                <div className="text-fg-2 flex items-center gap-1 text-[13px]">
                    <span className="min-w-0">{label}</span>
                    <InfoTip text={info} />
                </div>
                <div className="text-fg-3 text-[11.5px] leading-snug">{sub}</div>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1">
                <span className="num text-[16px] font-semibold tracking-tight">{value}</span>
                <span className={cn('rounded px-1.5 py-px text-[10.5px] font-medium', v.cls)}>{v.label}</span>
            </div>
        </div>
    );
}

/** Per line: points in wins vs losses and how much is the player; the biggest gaps first. */
function LineTable({ lines }: { lines: RatingHealth['perLine'] }): React.ReactElement {
    const top = lines.slice(0, 8);
    const rest = lines.slice(8);
    const row = (l: RatingHealth['perLine'][number]) => (
        <tr key={l.key} className="border-line border-t">
            <td className="text-fg-2 truncate py-1 pr-2">{RATING_EVENT.get(l.key)?.label ?? l.key}</td>
            <td className="num py-1 text-right">{l.win.toFixed(2)}</td>
            <td className="num py-1 text-right">{l.loss.toFixed(2)}</td>
            <td className={cn('num py-1 text-right', l.win - l.loss > 0.005 ? 'text-[#6ee7b7]' : l.win - l.loss < -0.005 ? 'text-[#ff9aa4]' : 'text-fg-3')}>
                {l.win - l.loss >= 0 ? '+' : '−'}
                {Math.abs(l.win - l.loss).toFixed(2)}
            </td>
            <td className="num text-fg-3 py-1 text-right">{l.icc == null ? '–' : `${Math.round(Math.max(0, l.icc) * 100)}%`}</td>
        </tr>
    );
    const cols = (
        <colgroup>
            <col />
            <col className="w-[17%]" />
            <col className="w-[17%]" />
            <col className="w-[15%]" />
            <col className="w-[15%]" />
        </colgroup>
    );
    const head = (
        <thead>
            <tr className="text-fg-4 text-left">
                <th className="pb-1 font-normal">Line</th>
                <th className="pb-1 text-right font-normal">In wins</th>
                <th className="pb-1 text-right font-normal">In losses</th>
                <th className="pb-1 text-right font-normal">Gap</th>
                <th className="pb-1 text-right font-normal">Player</th>
            </tr>
        </thead>
    );
    return (
        <div className="panel p-4">
            <div className="mb-2 flex items-center gap-1.5 text-[14px] font-semibold">
                Line by line
                <InfoTip text="Average points per game each rating line gives in wins and in losses (the gap shows which lines tell winners from losers), and “Player”: how much of the line’s game-to-game spread is down to who the player is, not the game. A line with a gap but 0% player is about the game; one with a high player share is a real habit." />
            </div>
            <div className="overflow-x-auto">
                <table className="w-full table-fixed text-[12px] sm:text-[12.5px]">
                    {cols}
                    {head}
                    <tbody>{top.map(row)}</tbody>
                </table>
                {rest.length > 0 && (
                    <details className="group mt-1">
                        <summary className="text-fg-3 hover:text-fg cursor-pointer py-1 text-[12px]">All {lines.length} lines</summary>
                        <table className="w-full table-fixed text-[12px] sm:text-[12.5px]">
                            {cols}
                            <tbody>{rest.map(row)}</tbody>
                        </table>
                    </details>
                )}
            </div>
        </div>
    );
}
