import Link from 'next/link';
import { ChevronDown } from 'lucide-react';
import type { RatingRow } from '@/lib/insights';
import {
    DEFAULT_CALIBRATION,
    GOAL_BLAME_CAP,
    RATING_CATEGORIES,
    RATING_EVENT,
    RATING_EVENTS,
    RATING_SCALE,
    RATING_AVG_INFO,
    RATING_TARGET_MEAN,
    RATING_UNCERTAINTY_INFO,
    RATING_EARLY_GAMES,
    type RatingCalibration
} from '@/lib/rating';
import {
    POWER_APM_INFO,
    POWER_APM_MORE,
    POWER_INFO,
    POWER_MEAN,
    POWER_SCALE,
    POWER_MARGIN_CAP,
    POWER_MORE,
    POWER_SHRINK_GAMES,
    POWER_TIE_INFO,
    POWER_TIERS,
    powerTier,
    type PowerCell
} from '@/lib/power';
import { Avatar } from '@/components/ui/primitives';
import { InfoTip } from './InfoTip';
import { RatingPopover } from '@/components/game/RatingPopover';
import { RatingRange } from './RatingRange';
import { PowerPill } from './PowerPill';
import { PowerRange } from './PowerRange';
import { cn } from '@/lib/utils';

const EVENT = RATING_EVENT;

const signed = (v: number, d = 2) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(d)}`;

/** Where the self-tuning weights stand (ratingRetrain.ts), for the explainer. */
export interface WeightStatus {
    /** Play-by-play games the last retrain saw (null = never run). */
    games: number | null;
    minGames: number;
    /** Learned weights are in use (vs the hand-set defaults). */
    learned: boolean;
    /** The last run's decision and reason. */
    decision: string | null;
    reason: string | null;
}

function weightStatusText(w: WeightStatus): string {
    if (w.learned)
        return `Learned weights are in use (last tune-up on ${w.games} games: ${w.reason ?? w.decision ?? 'kept'}).`;
    if (w.games == null || w.games < w.minGames)
        return `Using the hand-set weights until there are ${w.minGames} games${w.games != null ? ` (${w.games} so far)` : ''}.`;
    return `Using the hand-set weights: the last tune-up on ${w.games} games didn’t predict results better (${w.reason ?? 'kept'}).`;
}

/**
 * Everyone ranked by Power (power.ts: a 1–99 overall for this group), with
 * their average match rating, what pushed it up and dragged it down, plus how
 * Power and the rating are worked out.
 */
export function RatingRanking({
    rows,
    power,
    minGames,
    calibration = DEFAULT_CALIBRATION,
    weights,
    teamSize
}: {
    rows: RatingRow[];
    /** Power per player id (powerCells). */
    power: Record<string, PowerCell>;
    minGames: number;
    /** The live calibration: where games start and how much each event is worth. */
    calibration?: RatingCalibration;
    weights?: WeightStatus;
    /** Rows are filtered to one mode (2 or 3): popovers break down the same games. */
    teamSize?: number;
}): React.ReactElement {
    const start = calibration.start;
    const pw = (id: string) => power[id];
    const ranked = rows
        .filter((r) => pw(r.playerId)?.power != null)
        .sort((a, b) => (pw(a.playerId).rank ?? 0) - (pw(b.playerId).rank ?? 0));
    const unranked = rows.filter((r) => pw(r.playerId)?.power == null);
    // Shared scale for the plus / minus bars.
    const span = Math.max(1, ...rows.map((r) => Math.max(r.plus, -r.minus)));

    return (
        <div className="flex flex-col gap-4">
            <div className="panel overflow-hidden">
                <div className="border-line text-fg-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-b px-4 py-3 text-[13px]">
                    <span className="inline-flex items-center gap-1.5">
                        Ranked by Power, 1–99 for this group · at least {minGames} games to rank
                        <InfoTip text={POWER_INFO} more={POWER_MORE} />
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                        Rating = average match rating out of 10
                        <InfoTip text={RATING_AVG_INFO} />
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                        Bar = likely range, hollow = early
                        <InfoTip text={RATING_UNCERTAINTY_INFO} />
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                        Bracket = too close to call
                        <InfoTip text={POWER_TIE_INFO} />
                    </span>
                    <span className="ml-auto flex items-center gap-3 text-[12px]">
                        <span className="inline-flex items-center gap-1.5">
                            <span className="bg-loss h-2 w-2 rounded-sm" /> took away
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                            <span className="h-2 w-2 rounded-sm bg-[#34d399]" /> added
                        </span>
                    </span>
                </div>
                <ol>
                    {[...ranked, ...unranked].map((r, i) => {
                        const isRanked = i < ranked.length;
                        const pc = pw(r.playerId);
                        const band = pc?.band;
                        // Too close to call: a bracket down the left of the tier's rows, its label on the first.
                        const tied = isRanked && band != null && band.tierSize > 1;
                        const firstOfTier =
                            tied &&
                            (i === 0 || pw(ranked[i - 1].playerId)?.band?.tier !== band.tier);
                        const lastOfTier =
                            tied &&
                            (i === ranked.length - 1 ||
                                pw(ranked[i + 1].playerId)?.band?.tier !== band.tier);
                        const entries = Object.entries(r.events);
                        const ups = entries
                            .filter(([, v]) => v > 0.005)
                            .sort((a, b) => b[1] - a[1]);
                        const downs = entries
                            .filter(([, v]) => v < -0.005)
                            .sort((a, b) => a[1] - b[1]);
                        return (
                            <li
                                key={r.playerId}
                                className={cn(
                                    'border-line relative grid grid-cols-[1.75rem_minmax(0,1fr)_auto] gap-x-3 gap-y-2.5 border-t px-4 py-3.5 first:border-t-0',
                                    !isRanked && 'opacity-50'
                                )}
                            >
                                {tied && (
                                    <span
                                        aria-hidden
                                        className={cn(
                                            'border-fg-4/60 absolute left-1.5 w-1.5 border-l',
                                            firstOfTier ? 'top-4 rounded-tl border-t' : 'top-0',
                                            lastOfTier ? 'bottom-4 rounded-bl border-b' : 'bottom-0'
                                        )}
                                    />
                                )}
                                <span className="flex flex-col items-end pt-1.5">
                                    <span className="num text-fg-3 text-[13px]">
                                        {isRanked ? i + 1 : '–'}
                                    </span>
                                    {band && band.rankLow !== band.rankHigh && (
                                        <span
                                            className="num text-fg-4 mt-0.5 text-[10px] leading-none whitespace-nowrap"
                                            aria-label={`Probably finishes between ${band.rankLow} and ${band.rankHigh}`}
                                        >
                                            {band.rankLow}–{band.rankHigh}
                                        </span>
                                    )}
                                </span>
                                <div className="flex min-w-0 flex-col gap-2.5">
                                    {firstOfTier && (
                                        <span className="text-fg-4 -mb-1 inline-flex items-center gap-1 text-[11px]">
                                            Too close to call
                                            <InfoTip text={POWER_TIE_INFO} />
                                        </span>
                                    )}
                                    {/* who + form */}
                                    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                                        <Link
                                            href={`/players/${r.playerId}`}
                                            className="group flex min-w-0 items-center gap-2.5"
                                        >
                                            <Avatar
                                                name={r.name}
                                                src={r.img}
                                                size={30}
                                                className="!rounded-full"
                                            />
                                            <span className="group-hover:text-signal truncate text-[15px] font-medium">
                                                {r.name}
                                            </span>
                                        </Link>
                                        <span className="text-fg-3 text-[12px]">
                                            {r.games} games
                                        </span>
                                        <span
                                            className="flex items-center gap-1"
                                            aria-label="Last five games, oldest first"
                                        >
                                            {r.formGames.map((g, j) => (
                                                <RatingPopover
                                                    key={j}
                                                    value={g.rating}
                                                    size="sm"
                                                    name={r.name}
                                                    gameId={g.gameId}
                                                    playerId={r.playerId}
                                                />
                                            ))}
                                        </span>
                                    </div>

                                    {/* minus | 6.0 | plus */}
                                    <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
                                        <div className="flex items-center justify-end gap-2">
                                            <span className="num text-[12px] font-medium text-[#ff9aa4]">
                                                {signed(r.minus)}
                                            </span>
                                            <div className="bg-ink-3 flex h-2.5 w-full justify-end overflow-hidden rounded-l-full">
                                                {downs.map(([k, v]) => (
                                                    <div
                                                        key={k}
                                                        title={`${EVENT.get(k)?.label}: ${signed(v)}`}
                                                        className="bg-loss h-full border-l border-[#0b0b0d]/60"
                                                        style={{ width: `${(-v / span) * 100}%` }}
                                                    />
                                                ))}
                                            </div>
                                        </div>
                                        <span className="num text-fg-3 text-[11px]">
                                            {start.toFixed(1)}
                                        </span>
                                        <div className="flex items-center gap-2">
                                            <div className="bg-ink-3 flex h-2.5 w-full overflow-hidden rounded-r-full">
                                                {ups.map(([k, v]) => (
                                                    <div
                                                        key={k}
                                                        title={`${EVENT.get(k)?.label}: ${signed(v)}`}
                                                        className="h-full border-r border-[#0b0b0d]/60 bg-[#34d399]"
                                                        style={{ width: `${(v / span) * 100}%` }}
                                                    />
                                                ))}
                                            </div>
                                            <span className="num text-[12px] font-medium text-[#6ee7b7]">
                                                {signed(r.plus)}
                                            </span>
                                        </div>
                                    </div>

                                    {/* biggest swings */}
                                    <div className="flex flex-wrap gap-1.5 text-[12px]">
                                        {ups.slice(0, 3).map(([k, v]) => (
                                            <span
                                                key={k}
                                                className="rounded-md bg-[#34d399]/10 px-1.5 py-0.5 text-[#6ee7b7]"
                                            >
                                                {EVENT.get(k)?.label}{' '}
                                                <span className="num font-semibold">
                                                    {signed(v)}
                                                </span>
                                            </span>
                                        ))}
                                        {downs.slice(0, 2).map(([k, v]) => (
                                            <span
                                                key={k}
                                                className="bg-loss/10 rounded-md px-1.5 py-0.5 text-[#ff9aa4]"
                                            >
                                                {EVENT.get(k)?.label}{' '}
                                                <span className="num font-semibold">
                                                    {signed(v)}
                                                </span>
                                            </span>
                                        ))}
                                    </div>
                                </div>
                                <div className="flex flex-col items-end gap-1 pt-0.5">
                                    {pc?.power != null ? (
                                        <>
                                            <PowerPill
                                                value={pc.power}
                                                size="lg"
                                                early={pc.early}
                                            />
                                            <span
                                                className="text-[11.5px] font-medium"
                                                style={{ color: powerTier(pc.power).color }}
                                            >
                                                {pc.early ? 'Early · ' : ''}
                                                {powerTier(pc.power).label}
                                            </span>
                                            {band && (
                                                <PowerRange
                                                    power={pc.power}
                                                    band={band}
                                                    name={r.name}
                                                />
                                            )}
                                        </>
                                    ) : (
                                        <span className="text-fg-3 max-w-[6.5rem] pt-1 text-right text-[11.5px] leading-snug">
                                            needs {pc?.needs || minGames - r.games} more{' '}
                                            {(pc?.needs || minGames - r.games) === 1
                                                ? 'game'
                                                : 'games'}
                                        </span>
                                    )}
                                    <RatingRange
                                        rating={{
                                            avg: r.rating,
                                            games: r.games,
                                            low: r.low,
                                            high: r.high,
                                            early: r.early
                                        }}
                                        playerId={r.playerId}
                                        name={r.name}
                                        teamSize={teamSize}
                                        className="mt-0.5"
                                    />
                                    {pc && (
                                        <span className="text-fg-3 inline-flex items-center gap-1 text-[11px]">
                                            team impact
                                            <span
                                                className={cn(
                                                    'num',
                                                    pc.apm >= 0.05
                                                        ? 'text-[#6ee7b7]'
                                                        : pc.apm <= -0.05
                                                          ? 'text-[#ff9aa4]'
                                                          : ''
                                                )}
                                            >
                                                {signed(pc.apm)}
                                            </span>
                                            <InfoTip text={POWER_APM_INFO} more={POWER_APM_MORE} />
                                        </span>
                                    )}
                                    {r.best && (
                                        <span className="text-fg-3 inline-flex items-center gap-1.5 text-[11px]">
                                            best
                                            <RatingPopover
                                                value={r.best.rating}
                                                size="sm"
                                                name={r.name}
                                                gameId={r.best.gameId}
                                                playerId={r.playerId}
                                            />
                                        </span>
                                    )}
                                </div>
                            </li>
                        );
                    })}
                </ol>
                <p className="border-line text-fg-3 border-t px-4 py-2.5 text-[12px]">
                    Bars show average rating points per game added (right) and taken away (left)
                    from the starting base. Chips are the biggest swings; pills are the last five
                    games. &ldquo;Team impact&rdquo; is each player&apos;s value to their team in
                    goals a game: it starts from their match ratings and moves toward their
                    team&apos;s real results as games pile up, allowing for who they played with and
                    against. +0.40 is about 0.4 goals a game better than the group&apos;s middle
                    (0). Power is that number on a 1–99 scale; the small range under it is where it
                    probably sits, and the #–# under a rank is where they&apos;d probably finish.
                </p>
            </div>

            <details className="panel group overflow-hidden">
                <summary className="flex cursor-pointer list-none flex-col gap-3 p-5 [&::-webkit-details-marker]:hidden">
                    <div className="flex items-center gap-2">
                        <h3 className="text-[15px] font-semibold">How the ratings work</h3>
                        <span className="text-fg-3 bg-ink-3 rounded px-1.5 py-0.5 text-[10.5px] font-semibold tracking-wide">
                            TL;DR
                        </span>
                        <span className="text-fg-3 group-hover:text-fg ml-auto inline-flex shrink-0 items-center gap-1 text-[12.5px] font-medium whitespace-nowrap">
                            <span className="hidden sm:inline sm:group-open:hidden">Show everything</span>
                            <span className="hidden sm:group-open:inline">Hide details</span>
                            <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" />
                        </span>
                    </div>
                    <ul className="text-fg-2 grid grid-cols-1 gap-x-8 gap-y-2 text-[13px] leading-relaxed md:grid-cols-2">
                        <li>
                            <span className="text-fg font-medium">Match rating (out of 10):</span>{' '}
                            everyone starts every game on {start.toFixed(1)}. Every touch is scored
                            by how much it changed your team&apos;s chance of scoring next; goals,
                            assists and saves add credit, mistakes take it away. About 7.0 is an
                            ordinary game.
                        </li>
                        <li>
                            <span className="text-fg font-medium">Your rating</span> is the plain
                            average of your games, the same number everywhere. Tap any rating to see
                            exactly what added and took away points.
                        </li>
                        <li>
                            <span className="text-fg font-medium">Power (1–99):</span> your value to
                            your team in goals a game. It starts from your ratings and moves toward
                            your team&apos;s real results as games pile up, allowing for who you
                            played with and against. {POWER_MEAN} is the group&apos;s middle;{' '}
                            {POWER_SCALE} points is one goal a game.
                        </li>
                        <li>
                            <span className="text-fg font-medium">Ranges and brackets:</span> the
                            small range is where a number probably sits; bracketed players are too
                            close to call. Everything is tuned by hand every few weeks; see{' '}
                            <Link
                                href="/stats/rating"
                                className="hover:text-signal underline decoration-dotted underline-offset-2"
                            >
                                how we check the ratings
                            </Link>
                            .
                        </li>
                    </ul>
                </summary>

                <div className="border-line border-t">
                    <PowerExplainer minGames={minGames} />

                    <div className="border-line grid grid-cols-1 gap-x-8 gap-y-6 border-t p-5 md:grid-cols-2 xl:grid-cols-3">
                        <div className="flex flex-col gap-5 md:col-span-2 xl:col-span-1">
                            <div>
                                <h3 className="text-[15px] font-semibold">How the rating works</h3>
                                <p className="text-fg-2 mt-1.5 text-[13px] leading-relaxed">
                                    A match rating out of 10, like football apps, built play by play
                                    from the replay, and Power&apos;s starting point.{' '}
                                    <span className="text-fg font-medium">
                                        Everyone starts every game on {start.toFixed(1)}
                                    </span>
                                    . Every touch is valued by how much it changed the chance of
                                    your team scoring next versus theirs; goals, assists and saves
                                    add their own credit; mistakes on and off the ball are charged
                                    at the moment they happen. Tap any rating in a game to see every
                                    moment. Your average rating is the plain average over all your
                                    games, the same number everywhere on the site, with a ± for how
                                    sure we are (tagged early up to {RATING_EARLY_GAMES} games);
                                    Power is what allows for how many games you&apos;ve played.
                                </p>
                            </div>

                            <div>
                                <div className="text-fg-3 mb-2 text-[12px]">Reading a rating</div>
                                <ul className="flex flex-col gap-1.5">
                                    {RATING_SCALE.map((b, i) => (
                                        <li
                                            key={b.label}
                                            className="flex items-center gap-2.5 text-[13px]"
                                        >
                                            <span
                                                className="h-3 w-3 rounded-sm"
                                                style={{ background: b.color }}
                                            />
                                            <span
                                                className="font-medium"
                                                style={{ color: b.color }}
                                            >
                                                {b.label}
                                            </span>
                                            <span className="num text-fg-3 ml-auto">
                                                {i === 0
                                                    ? `${b.min.toFixed(1)}+`
                                                    : Number.isFinite(b.min)
                                                      ? `${b.min.toFixed(1)}–${(RATING_SCALE[i - 1].min - 0.1).toFixed(1)}`
                                                      : `under ${RATING_SCALE[i - 1].min.toFixed(1)}`}
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                            </div>

                            <ul className="text-fg-3 border-line flex flex-col gap-1.5 border-t pt-3 text-[12px] leading-relaxed">
                                <li>
                                    It&apos;s calibrated on{' '}
                                    {calibration.n ? `${calibration.n} player-games` : 'the games'}{' '}
                                    in the group so an ordinary game is about{' '}
                                    {RATING_TARGET_MEAN.toFixed(1)} (&ldquo;Solid&rdquo;). The
                                    calibration is refitted only when the rating model changes or a
                                    tune-up finds the group has grown a lot (it keeps old ratings
                                    stable between), or when new learned weights are adopted.
                                </li>
                                <li>
                                    How much each line counts self-tunes to this group: once there
                                    are {weights?.minGames ?? 40} games, the weights are refitted
                                    when the tune-up runs (by hand every few weeks), kept close to
                                    the hand-set ones and only switched when they predict games they
                                    haven&apos;t seen better.{' '}
                                    {weights && (
                                        <span className="text-fg-2">
                                            {weightStatusText(weights)}
                                        </span>
                                    )}
                                </li>
                                <li>
                                    One goal against costs any one player at most{' '}
                                    <span className="num">
                                        {Math.abs(GOAL_BLAME_CAP * calibration.scale).toFixed(2)}
                                    </span>
                                    , everything in its build-up together.
                                </li>
                                <li>
                                    Overtime is scaled back to five minutes, so long games
                                    aren&apos;t inflated.
                                </li>
                                <li>Ratings stay between 1.0 and 10.0.</li>
                            </ul>
                        </div>

                        <div className="grid grid-cols-1 gap-x-8 gap-y-5 sm:grid-cols-2 md:col-span-2">
                            <p className="text-fg-3 text-[12px] leading-relaxed sm:col-span-2">
                                Every line that can move a rating, grouped by what it&apos;s about.{' '}
                                <span className="inline-flex items-center gap-1">
                                    <span className="h-1.5 w-1.5 rounded-full bg-[#34d399]" /> adds
                                </span>{' '}
                                ·{' '}
                                <span className="inline-flex items-center gap-1">
                                    <span className="bg-loss h-1.5 w-1.5 rounded-full" /> takes away
                                </span>{' '}
                                ·{' '}
                                <span className="inline-flex items-center gap-1">
                                    <span className="h-1.5 w-1.5 rounded-full bg-[#fbbf24]" />{' '}
                                    either
                                </span>
                                . Lines tagged <ExperimentalTag /> are new and still being checked
                                against results.
                            </p>
                            {RATING_CATEGORIES.map((c) => {
                                const events = RATING_EVENTS.filter((e) => e.category === c);
                                return events.length ? (
                                    <EventList
                                        key={c}
                                        title={c}
                                        events={events}
                                        scale={calibration.scale}
                                    />
                                ) : null;
                            })}
                        </div>
                    </div>
                </div>
            </details>
        </div>
    );
}

/** How Power is worked out, in four plain steps, plus the tiers. */
function PowerExplainer({ minGames }: { minGames: number }): React.ReactElement {
    const steps: [string, React.ReactNode][] = [
        [
            'A starting guess from your ratings',
            <>
                Your average match rating, without the lines for winning and clutch goals (so
                results don&apos;t count twice), compared with the group, sets where you start: a
                better rating means a higher guess of your goals-a-game value to your team.
            </>
        ],
        [
            'Moved by your results',
            <>
                Every game nudges it toward your team&apos;s real goal and xG difference with you on
                it, allowing for who you played with and against (one fit over every game at once).
                xG counts more, being less down to luck; a blowout counts as at most{' '}
                {POWER_MARGIN_CAP} goals and overtime as five minutes. The more games and lineups,
                the more your results decide it.
            </>
        ],
        [
            'Compared with the group',
            <>
                That value is put on a fixed 1–99 scale: {POWER_MEAN} is the middle of the group and
                every {POWER_SCALE} points is one goal a game more for your team, so the gaps show
                how far apart players really are. A likely range sits around it. Players whose
                ranges overlap a lot are bracketed as too close to call. Tagged early up to{' '}
                {POWER_SHRINK_GAMES} games; under {minGames} {minGames === 1 ? 'game' : 'games'}{' '}
                there&apos;s no number yet.
            </>
        ],
        [
            'Relative, not absolute',
            <>
                80 means one of the best in this group, not good at Rocket League. If everyone
                improves together, Power doesn&apos;t move.
            </>
        ]
    ];
    return (
        <div className="flex flex-col gap-4 p-5">
            <div className="flex items-center gap-1.5">
                <h3 className="text-[15px] font-semibold">How Power works</h3>
                <InfoTip text={POWER_INFO} more={POWER_MORE} />
                <span className="text-fg-3 ml-1 text-[13px]">
                    A 1–99 overall, like FIFA: who&apos;s the best player in this group right now
                </span>
            </div>
            <ol className="grid grid-cols-1 gap-x-6 gap-y-3 md:grid-cols-2 xl:grid-cols-4">
                {steps.map(([title, body], i) => (
                    <li key={title} className="flex gap-2.5">
                        <span className="num bg-ink-3 text-fg-2 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold">
                            {i + 1}
                        </span>
                        <div className="min-w-0">
                            <div className="text-fg text-[13px] font-medium">{title}</div>
                            <p className="text-fg-3 mt-0.5 text-[12.5px] leading-relaxed">{body}</p>
                        </div>
                    </li>
                ))}
            </ol>
            <div className="border-line flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t pt-3 text-[12px]">
                {POWER_TIERS.map((t, i) => (
                    <span key={t.label} className="inline-flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-sm" style={{ background: t.color }} />
                        <span className="font-medium" style={{ color: t.color }}>
                            {t.label}
                        </span>
                        <span className="num text-fg-3">
                            {i === 0
                                ? `${t.min}+`
                                : Number.isFinite(t.min)
                                  ? `${t.min}–${POWER_TIERS[i - 1].min - 1}`
                                  : `under ${POWER_TIERS[i - 1].min}`}
                        </span>
                    </span>
                ))}
            </div>
        </div>
    );
}

function ExperimentalTag({ what }: { what?: string }): React.ReactElement {
    return (
        <span
            className="border-line text-fg-3 inline-flex shrink-0 items-center rounded border px-1 py-px text-[10px] leading-none font-medium tracking-wide uppercase"
            title={what ? `Experimental: ${what}` : 'Experimental'}
        >
            {what ? `exp: ${what}` : 'experimental'}
        </span>
    );
}

const TONE = {
    plus: { dot: 'bg-[#34d399]', rule: 'text-[#6ee7b7]/80' },
    minus: { dot: 'bg-loss', rule: 'text-[#ff9aa4]/80' },
    either: { dot: 'bg-[#fbbf24]', rule: 'text-[#fcd34d]/80' }
} as const;

function EventList({
    title,
    events,
    scale
}: {
    title: string;
    events: typeof RATING_EVENTS;
    scale: number;
}): React.ReactElement {
    return (
        <div>
            <div className="text-fg-2 mb-2 text-[12px] font-medium">{title}</div>
            <ul className="flex flex-col gap-1.5">
                {events.map((e) => {
                    const tone = TONE[e.sign > 0 ? 'plus' : e.sign < 0 ? 'minus' : 'either'];
                    return (
                        <li
                            key={e.key}
                            className="grid grid-cols-[0.375rem_minmax(0,1fr)] items-center gap-x-2 text-[13px]"
                        >
                            <span className={cn('h-1.5 w-1.5 rounded-full', tone.dot)} />
                            <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                                <span className="text-fg-2 truncate">{e.label}</span>
                                <InfoTip text={e.info} more={e.more} />
                                {e.experimental && (
                                    <ExperimentalTag
                                        what={e.experimental === true ? undefined : e.experimental}
                                    />
                                )}
                            </span>
                            <span
                                className={cn(
                                    'num col-start-2 text-[11.5px] leading-snug',
                                    tone.rule
                                )}
                            >
                                {e.rule(scale)}
                            </span>
                        </li>
                    );
                })}
            </ul>
        </div>
    );
}
