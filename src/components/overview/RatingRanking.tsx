import Link from 'next/link';
import type { RatingRow } from '@/lib/insights';
import {
    DEFAULT_CALIBRATION,
    GOAL_BLAME_CAP,
    RATING_EVENT,
    RATING_EVENTS,
    RATING_PRIOR_GAMES,
    RATING_SCALE,
    RATING_SHRINK_INFO,
    RATING_TARGET_MEAN,
    RATING_UNCERTAINTY_INFO,
    ratingBand,
    type RatingCalibration
} from '@/lib/rating';
import { Avatar } from '@/components/ui/primitives';
import { InfoTip } from './InfoTip';
import { RatingPill } from './RatingPill';
import { cn } from '@/lib/utils';

const EVENT = RATING_EVENT;
const PLUS = RATING_EVENTS.filter((e) => e.sign >= 0);
const MINUS = RATING_EVENTS.filter((e) => e.sign < 0);

const signed = (v: number, d = 2) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(d)}`;

/**
 * Everyone ranked by average match rating out of 10, with what pushed it up
 * and dragged it down, plus how the rating is worked out.
 */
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
    if (w.learned) return `Learned weights are in use (last check on ${w.games} games: ${w.reason ?? w.decision ?? 'kept'}).`;
    if (w.games == null || w.games < w.minGames) return `Using the hand-set weights until there are ${w.minGames} games${w.games != null ? ` (${w.games} so far)` : ''}.`;
    return `Using the hand-set weights: the last refit on ${w.games} games didn’t predict results better (${w.reason ?? 'kept'}).`;
}

export function RatingRanking({
    rows,
    minGames,
    calibration = DEFAULT_CALIBRATION,
    weights
}: {
    rows: RatingRow[];
    minGames: number;
    /** The live calibration: where games start and how much each event is worth. */
    calibration?: RatingCalibration;
    weights?: WeightStatus;
}): React.ReactElement {
    const start = calibration.start;
    const ranked = rows.filter((r) => r.games >= minGames);
    const unranked = rows.filter((r) => r.games < minGames);
    // Shared scale for the plus / minus bars.
    const span = Math.max(1, ...rows.map((r) => Math.max(r.plus, -r.minus)));

    return (
        <div className="flex flex-col gap-4">
            <div className="panel overflow-hidden">
                <div className="border-line text-fg-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-b px-4 py-3 text-[13px]">
                    <span className="inline-flex items-center gap-1.5">
                        Average match rating out of 10, adjusted for games played · at least {minGames} games to rank
                        <InfoTip text={RATING_SHRINK_INFO} />
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                        ± = how sure we are
                        <InfoTip text={RATING_UNCERTAINTY_INFO} />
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
                        const band = ratingBand(r.adjusted);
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
                                    'border-line grid grid-cols-[1.25rem_minmax(0,1fr)_auto] gap-x-3 gap-y-2.5 border-t px-4 py-3.5 first:border-t-0',
                                    !isRanked && 'opacity-50'
                                )}
                            >
                                <span className="num text-fg-3 pt-1.5 text-right text-[13px]">
                                    {isRanked ? i + 1 : '–'}
                                </span>
                                <div className="flex min-w-0 flex-col gap-2.5">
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
                                            title="Last five games, oldest first"
                                        >
                                            {r.form.map((v, j) => (
                                                <RatingPill key={j} value={v} size="sm" />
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
                                    <RatingPill value={r.adjusted} size="lg" />
                                    <span
                                        className="text-[11.5px] font-medium"
                                        style={{ color: band.color }}
                                    >
                                        {band.label}
                                    </span>
                                    <span
                                        className="num text-fg-3 inline-flex items-center gap-1 text-[11px]"
                                        title={`One standard error. Likely range ${r.low.toFixed(1)}–${r.high.toFixed(1)}.`}
                                    >
                                        ± {r.se.toFixed(1)}
                                        <IntervalBar low={r.low} high={r.high} mid={r.adjusted} color={band.color} />
                                    </span>
                                    <span
                                        className="text-fg-3 text-[11px]"
                                        title={`Plain average over ${r.games} games. The big number is adjusted toward ${RATING_TARGET_MEAN.toFixed(1)} for small samples (as if ${RATING_PRIOR_GAMES} ordinary games were added) and is what the ranking uses.`}
                                    >
                                        avg <span className="num">{r.rating.toFixed(2)}</span>
                                    </span>
                                    {r.best && (
                                        <Link
                                            href={`/games/${r.best.gameId}`}
                                            className="text-fg-3 hover:text-fg text-[11px]"
                                        >
                                            best{' '}
                                            <span className="num">{r.best.rating.toFixed(1)}</span>
                                        </Link>
                                    )}
                                </div>
                            </li>
                        );
                    })}
                </ol>
                <p className="border-line text-fg-3 border-t px-4 py-2.5 text-[12px]">
                    Bars show average points per game added (right) and taken away (left) from the
                    starting base. Chips are the biggest swings; pills are the last five games.
                </p>
            </div>

            <div className="panel grid grid-cols-1 gap-x-8 gap-y-6 p-5 md:grid-cols-2 xl:grid-cols-3">
                <div className="flex flex-col gap-5 md:col-span-2 xl:col-span-1">
                    <div>
                        <h3 className="text-[15px] font-semibold">How the rating works</h3>
                        <p className="text-fg-2 mt-1.5 text-[13px] leading-relaxed">
                            A match rating out of 10, like football apps, built play by play from
                            the replay.{' '}
                            <span className="text-fg font-medium">
                                Everyone starts every game on {start.toFixed(1)}
                            </span>
                            . Every touch is valued by how much it changed the chance of your team
                            scoring next versus theirs; goals, assists and saves add their own
                            credit; mistakes on and off the ball are charged at the moment they
                            happen. Tap any rating in a game to see every moment. Your ranking is
                            your average over all your games, adjusted toward{' '}
                            {RATING_TARGET_MEAN.toFixed(1)} as if you&apos;d also played{' '}
                            {RATING_PRIOR_GAMES} ordinary games, so a few big games can&apos;t top
                            the table on their own (your plain average is shown under it).
                        </p>
                    </div>

                    <div>
                        <div className="text-fg-3 mb-2 text-[12px]">Reading a rating</div>
                        <ul className="flex flex-col gap-1.5">
                            {RATING_SCALE.map((b, i) => (
                                <li key={b.label} className="flex items-center gap-2.5 text-[13px]">
                                    <span
                                        className="h-3 w-3 rounded-sm"
                                        style={{ background: b.color }}
                                    />
                                    <span className="font-medium" style={{ color: b.color }}>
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
                            {calibration.n ? `${calibration.n} player-games` : 'the games'} in the
                            group so an ordinary game is about {RATING_TARGET_MEAN.toFixed(1)}{' '}
                            (&ldquo;Solid&rdquo;). The calibration stays put as games are added, so
                            your old ratings don&apos;t shift, and is refitted only when the rating
                            model changes, the group doubles in size, or new learned weights are
                            adopted.
                        </li>
                        <li>
                            How much each line counts self-tunes to this group: once there
                            are {weights?.minGames ?? 40} games, the weights are refitted
                            every few uploads to whatever best predicts results, kept close
                            to the hand-set ones and only switched when the new fit does
                            better on games it hasn&apos;t seen.{' '}
                            {weights && <span className="text-fg-2">{weightStatusText(weights)}</span>}
                        </li>
                        <li>
                            One goal against costs any one player at most{' '}
                            <span className="num">
                                {Math.abs(GOAL_BLAME_CAP * calibration.scale).toFixed(2)}
                            </span>
                            , everything in its build-up together.
                        </li>
                        <li>
                            Overtime is scaled back to five minutes, so long games aren&apos;t
                            inflated.
                        </li>
                        <li>Ratings stay between 1.0 and 10.0.</li>
                    </ul>
                </div>

                <EventList title="Adds" events={PLUS} tone="plus" scale={calibration.scale} />
                <EventList
                    title="Takes away"
                    events={MINUS}
                    tone="minus"
                    scale={calibration.scale}
                />
            </div>
        </div>
    );
}

/** A small bar on a fixed 5–9 scale showing the likely range (± 1.96 SE) and the estimate. */
function IntervalBar({ low, high, mid, color }: { low: number; high: number; mid: number; color: string }): React.ReactElement {
    const pos = (v: number) => `${((Math.min(9, Math.max(5, v)) - 5) / 4) * 100}%`;
    return (
        <span className="bg-ink-3 relative inline-block h-1.5 w-12 rounded-full" aria-hidden>
            <span
                className="absolute top-0 h-full rounded-full opacity-50"
                style={{ left: pos(low), right: `calc(100% - ${pos(high)})`, background: color }}
            />
            <span className="absolute top-[-1px] h-2 w-[2px] rounded-sm bg-white" style={{ left: pos(mid) }} />
        </span>
    );
}

function EventList({
    title,
    events,
    tone,
    scale
}: {
    title: string;
    events: typeof RATING_EVENTS;
    tone: 'plus' | 'minus';
    scale: number;
}): React.ReactElement {
    return (
        <div>
            <div className="text-fg-3 mb-2 text-[12px]">{title}</div>
            <ul className="flex flex-col gap-1.5">
                {events.map((e) => (
                    <li
                        key={e.key}
                        className="grid grid-cols-[0.375rem_minmax(0,1fr)] items-center gap-x-2 text-[13px]"
                    >
                        <span
                            className={cn(
                                'h-1.5 w-1.5 rounded-full',
                                tone === 'plus' ? 'bg-[#34d399]' : 'bg-loss'
                            )}
                        />
                        <span className="flex min-w-0 items-center gap-1.5">
                            <span className="text-fg-2 truncate">{e.label}</span>
                            <InfoTip text={e.info} />
                        </span>
                        <span
                            className={cn(
                                'num col-start-2 text-[11.5px] leading-snug',
                                tone === 'plus' ? 'text-[#6ee7b7]/80' : 'text-[#ff9aa4]/80'
                            )}
                        >
                            {e.rule(scale)}
                        </span>
                    </li>
                ))}
            </ul>
        </div>
    );
}
