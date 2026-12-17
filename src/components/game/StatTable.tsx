'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Box, Star } from 'lucide-react';
import { Avatar } from '@/components/ui/primitives';
import { InfoTip } from '@/components/overview/Cards';
import { watchHref } from './ui';
import { cn } from '@/lib/utils';
import { mph } from '@/lib/format';
import { RATING_INFO, RATING_MORE, type RatingResult } from '@/lib/rating';
import { XG_MORE } from '@/lib/statCatalog';
import { RatingPopover } from './RatingPopover';

export interface StatRow {
    id: string;
    playerId: string;
    name: string;
    team: number;
    img?: string | null;
    s: Record<string, number | null>;
    /** How this line's rating was built (rateGame), for the breakdown popover. */
    breakdown?: RatingResult | null;
}

interface Col {
    key: string;
    label: string;
    hint?: string;
    fmt?: (v: number, row: StatRow) => string;
    /** lower is better (for highlighting) */
    low?: boolean;
    /** a blame stat: highlight the highest in red instead of a best in violet */
    blame?: boolean;
    /** neither good nor bad: never highlighted */
    neutral?: boolean;
    /** longer explanation shown in an info tip on the header */
    info?: string;
    /** full detail behind "More" in that tip */
    more?: string;
}

/** Seconds → share of the player's tracked live-play time. */
const pct = () => (v: number, r: StatRow) => {
    const t = r.s.trackedTime ?? 0;
    return t ? `${((v / t) * 100).toFixed(0)}%` : '–';
};
const int = (v: number) => v.toFixed(0);
const secs = (v: number) => `${v.toFixed(1)}s`;

export const GROUPS: { id: string; label: string; about: string; cols: Col[] }[] = [
    {
        id: 'core',
        label: 'Core',
        about: 'The scoreboard numbers, plus expected goals.',
        cols: [
            { key: 'rating', label: 'Rating', info: `${RATING_INFO} Tap a rating for its breakdown.`, more: RATING_MORE, fmt: (v) => v.toFixed(1) },
            { key: 'score', label: 'Score', fmt: int },
            { key: 'goals', label: 'G', hint: 'Goals', fmt: int },
            { key: 'assists', label: 'A', hint: 'Assists', fmt: int },
            { key: 'saves', label: 'Sv', hint: 'Saves', fmt: int },
            { key: 'shots', label: 'Sh', hint: 'Shots on target', fmt: int },
            { key: 'xg', label: 'xG', hint: 'Expected goals: how many goals your shots were worth on average, based on where and how they were taken', more: XG_MORE, fmt: (v) => v.toFixed(2) },
            { key: 'touches', label: 'Touches', hint: 'Times you hit the ball', fmt: int },
            { key: 'demos', label: 'Demos', hint: 'Demolitions inflicted', fmt: int },
            { key: 'demosTaken', label: 'Demoed', hint: 'Times you were demolished', fmt: int, low: true }
        ]
    },
    {
        id: 'play',
        label: 'Playmaking',
        about: 'How the ball moved off your touches.',
        cols: [
            { key: 'passes', label: 'Passes', hint: 'Touches that a teammate touched next', fmt: int },
            { key: 'passesReceived', label: 'Received', hint: 'Passes you received from a teammate', fmt: int },
            { key: 'centers', label: 'Centers', hint: 'Balls played from the side into the middle in the attacking end', fmt: int },
            { key: 'oneTimers', label: 'One-timers', hint: 'Shots hit first time straight off a pass', fmt: int },
            { key: 'hardHits', label: 'Hard hits', hint: 'Touches that changed the ball speed a lot', fmt: int },
            { key: 'aerialTouches', label: 'Aerial', hint: 'Touches while in the air', fmt: int },
            { key: 'ballAdvance', label: 'Advance', hint: 'Metres your touches moved the ball towards the opponent goal', fmt: (v) => `${(v / 100).toFixed(0)}m` },
            { key: 'maxHitSpeed', label: 'Hardest', hint: 'Biggest change in ball speed from one touch (mph)', fmt: (v) => `${mph(v).toFixed(0)}` }
        ]
    },
    {
        id: 'duels',
        label: 'Duels',
        about: 'Head-to-head contests for the ball and the body.',
        cols: [
            { key: 'fiftyWins', label: '50s won', hint: '50/50s: both players hit the ball at almost the same time. Won = your team came away with it', fmt: int },
            { key: 'fiftyLosses', label: '50s lost', hint: '50/50s the other team came away with', fmt: int, low: true },
            { key: 'bumps', label: 'Bumps', hint: 'Times you hit another car without demolishing it', fmt: int },
            { key: 'bumpsTaken', label: 'Bumped', hint: 'Times another car bumped you', fmt: int, low: true },
            { key: 'whiffs', label: 'Whiffs', hint: 'Went for the ball and missed it', fmt: int, low: true },
            { key: 'beatenToBall', label: 'Beaten', hint: 'Times an opponent got to the ball just before you', fmt: int, low: true }
        ]
    },
    {
        id: 'blame',
        label: 'Blame',
        about: 'Who was where when the other team scored. Most in the game is marked in red.',
        cols: [
            { key: 'concededLastBack', label: 'Last back', hint: 'Goals let in while you were your team’s last player back', fmt: int, blame: true },
            { key: 'caughtAhead', label: 'Caught ahead', hint: 'Goals let in while you were caught up the field, ahead of the play', fmt: int, blame: true },
            { key: 'concededLowBoost', label: 'Empty', hint: 'Goals let in while you were defending on under 10 boost', fmt: int, blame: true },
            { key: 'timeDemolished', label: 'Time demoed', hint: 'Seconds spent waiting to respawn after being demolished', fmt: secs, blame: true },
            { key: 'timeShadowDefense', label: 'Shadowing', hint: 'Seconds spent shadow defending: retreating goal-side of an attacker without diving in', fmt: secs }
        ]
    },
    {
        id: 'kickoffs',
        label: 'Kickoffs',
        about: 'What you did when the ball was dropped.',
        cols: [
            { key: 'kickoffWins', label: 'Won', hint: 'Kickoffs where your team got the ball or the pressure', fmt: int },
            { key: 'kickoffLosses', label: 'Lost', hint: 'Kickoffs the other team won', fmt: int, low: true },
            { key: 'kickoffGoBoost', neutral: true, label: 'Went for boost', hint: 'Kickoffs where you were not the taker and grabbed a corner boost instead', fmt: int },
            { key: 'kickoffBoostAfter', label: 'Boost after', hint: 'Average boost you had just after each kickoff', fmt: int },
        ]
    },
    {
        id: 'boost',
        label: 'Boost',
        about: 'Boost is measured 0–100 like the in-game meter.',
        cols: [
            { key: 'bpm', label: 'Used/min', hint: 'Boost used per minute', fmt: int },
            { key: 'avgBoost', label: 'Avg', hint: 'Average boost held', fmt: int },
            { key: 'boostCollected', label: 'Collected', hint: 'Total boost picked up', fmt: int },
            { key: 'boostStolen', label: 'Stolen', hint: 'Boost picked up in the opponent half', fmt: int },
            { key: 'bigPads', label: 'Big', hint: 'Big (100) pads taken', fmt: int },
            { key: 'smallPads', label: 'Small', hint: 'Small (12) pads taken', fmt: int },
            { key: 'boostOverfill', label: 'Wasted', hint: 'Boost picked up beyond 100 that was thrown away', fmt: int, low: true },
            { key: 'timeZeroBoost', label: 'Empty', hint: 'Share of time on zero boost', fmt: pct(), low: true }
        ]
    },
    {
        id: 'move',
        label: 'Movement',
        about: 'Speed and where in the air you spent your time.',
        cols: [
            { key: 'avgSpeed', label: 'Speed', hint: 'Average speed (mph)', fmt: (v) => mph(v).toFixed(0) },
            { key: 'distance', label: 'Distance', hint: 'Distance driven', fmt: (v) => `${(v / 160_934.4).toFixed(1)} mi` },
            { key: 'timeSupersonic', label: 'Supersonic', hint: 'Share of time at max speed', fmt: pct() },
            { key: 'timeGround', label: 'Ground', hint: 'Share of time on the ground', fmt: pct() },
            { key: 'timeLowAir', label: 'Low air', hint: 'Share of time in the air below crossbar height', fmt: pct() },
            { key: 'timeHighAir', label: 'High air', hint: 'Share of time in the air above crossbar height', fmt: pct() },
            { key: 'powerslides', label: 'Slides', hint: 'Powerslides (handbrake taps)', fmt: int }
        ]
    },
    {
        id: 'mech',
        label: 'Mechanics',
        about: 'Detected mechanical plays.',
        cols: [
            { key: 'flicks', label: 'Flicks', hint: 'Dribbled the ball on the roof then dodged to launch it', fmt: int },
            { key: 'flipResets', label: 'Flip resets', hint: 'Touched the ball with all four wheels in the air to get your flip back', fmt: int },
            { key: 'airDribbles', label: 'Air dribbles', hint: 'Carried the ball through the air with repeated touches', fmt: int },
            { key: 'wallAerials', label: 'Wall aerials', hint: 'Took off from the wall to hit the ball in the air', fmt: int },
            { key: 'speedFlips', label: 'Speed flips', hint: 'Fast diagonal cancelled flips, mostly on kickoffs', fmt: int },
            { key: 'wavedashes', label: 'Wavedashes', hint: 'Dodged just as the wheels landed for a burst of speed', fmt: int },
            { key: 'halfFlips', label: 'Half flips', hint: 'Backflip cancelled into a turn to face the other way', fmt: int }
        ]
    },
    {
        id: 'control',
        label: 'Ball control',
        about: 'Keeping the ball close and doing something with it.',
        cols: [
            { key: 'controlTime', label: 'Control', hint: 'Seconds with the ball under close control (dribbling, carrying or air dribbling)', fmt: secs },
            { key: 'carries', label: 'Carries', hint: 'Times you carried the ball on the roof of your car', fmt: int },
            { key: 'carryTime', label: 'Carry time', hint: 'Seconds spent carrying the ball on your roof', fmt: secs },
            { key: 'longestCarry', label: 'Longest', hint: 'Your longest single carry, in seconds', fmt: secs },
            { key: 'doubleTaps', label: 'Double taps', hint: 'Hit the ball off the backboard, then touched it again in the air', fmt: int },
            { key: 'halfVolleys', label: 'Half volleys', hint: 'Struck the ball just after it bounced', fmt: int },
            { key: 'backboards', label: 'Backboards', hint: 'Shots or passes played off the opponent backboard', fmt: int },
            { key: 'mustyFlicks', label: 'Musty', hint: 'Musty flicks: a backflip that whips the ball off the back of the car', fmt: int }
        ]
    },
    {
        id: 'pos',
        label: 'Positioning',
        about: 'Where you stood relative to the field, the ball and your team. Shares of your live play time.',
        cols: [
            { key: 'timeDefThird', label: 'Def ⅓', hint: 'Time in your defensive third', fmt: pct() },
            { key: 'timeNeutralThird', label: 'Mid ⅓', hint: 'Time in the middle third', fmt: pct() },
            { key: 'timeOffThird', label: 'Att ⅓', hint: 'Time in the attacking third', fmt: pct() },
            { key: 'timeBehindBall', label: 'Behind ball', hint: 'Time goal-side of the ball', fmt: pct() },
            { key: 'timeFirstMan', label: '1st man', hint: 'Rotation: time as the player closest to the ball on your team', fmt: pct() },
            { key: 'timeSecondMan', label: '2nd man', hint: 'Rotation: time as the middle player', fmt: pct() },
            { key: 'timeThirdMan', label: '3rd man', hint: 'Rotation: time as the last player back', fmt: pct() },
            { key: 'firstManStints', label: '1st man spells', hint: 'Separate spells as first man (closest to the ball on your team)', fmt: int },
            { key: 'longestFirstMan', label: 'Longest 1st', hint: 'Longest single spell as first man, in seconds', fmt: secs },
            { key: 'avgDistToBall', label: 'To ball', hint: 'Average distance to the ball', fmt: (v) => `${(v / 100).toFixed(0)}m` }
        ]
    }
];

export function StatTable({ rows, gameId, duration }: { rows: StatRow[]; gameId: string; duration: number }): React.ReactElement {
    const [group, setGroup] = useState(GROUPS[0].id);
    const g = GROUPS.find((x) => x.id === group)!;
    const visible = g.cols.filter(
        (c) => (c.key !== 'xg' || rows.some((r) => r.s.xg != null)) && (c.key !== 'timeThirdMan' || rows.some((r) => (r.s.timeThirdMan ?? 0) > 0))
    );
    const about = [g.about, ...visible.filter((c) => c.hint).map((c) => `${c.label}: ${c.hint}.`)].join(' ');

    const best = new Map<string, number>();
    for (const c of visible) {
        if (c.neutral) continue;
        const vals = rows.map((r) => r.s[c.key]).filter((v): v is number => v != null);
        if (!vals.length) continue;
        const b = c.low ? Math.min(...vals) : Math.max(...vals);
        // Blame only lands on one player: a tie for the most isn't pinned on anyone.
        if (c.blame && vals.filter((v) => v === b).length > 1) continue;
        best.set(c.key, b);
    }
    const ratings = rows.map((r) => r.s.rating).filter((v): v is number => v != null);
    const topRating = rows.length > 1 && ratings.length ? Math.max(...ratings) : null;
    const hasBlame = visible.some((c) => c.blame);

    return (
        <div className="panel overflow-hidden">
            <div className="flex items-center gap-2 border-b border-line p-2">
                <div className="scrollbar-none flex min-w-0 flex-1 gap-1 overflow-x-auto">
                    {GROUPS.map((x) => (
                        <button
                            key={x.id}
                            type="button"
                            onClick={() => setGroup(x.id)}
                            className={cn(
                                'rounded-lg px-3 py-1.5 text-[13px] font-medium whitespace-nowrap transition-colors',
                                group === x.id ? 'bg-ink-3 text-fg' : 'text-fg-3 hover:text-fg-2'
                            )}
                        >
                            {x.label}
                        </button>
                    ))}
                </div>
                <InfoTip text={about} className="shrink-0" />
            </div>
            <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] border-collapse">
                    <thead>
                        <tr className="text-[12px] text-fg-3">
                            <th className="sticky left-0 z-10 bg-ink-1 px-4 py-2.5 text-left font-medium">Player</th>
                            {visible.map((c) => (
                                <th key={c.key} className="px-3 py-2.5 text-right font-medium whitespace-nowrap">
                                    {c.info ? (
                                        <span className="inline-flex items-center justify-end gap-0.5">
                                            {c.label}
                                            <InfoTip text={c.hint ? `${c.hint}. ${c.info}` : c.info} more={c.more} />
                                        </span>
                                    ) : c.hint ? (
                                        // Same instant tooltip as the ⓘ tips (hover or tap), not the slow native title.
                                        <InfoTip text={c.hint} more={c.more}>
                                            {c.label}
                                        </InfoTip>
                                    ) : (
                                        c.label
                                    )}
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map((r, i) => {
                            const teamChange = i > 0 && rows[i - 1].team !== r.team;
                            return (
                                <tr key={r.id} className={cn('group border-t border-line transition-colors hover:bg-white/[0.02]', teamChange && 'border-t-line-2')}>
                                    <td className="sticky left-0 z-10 bg-ink-1 px-4 py-2.5 group-hover:bg-ink-2">
                                        <div className="flex items-center gap-2.5">
                                            <span className={cn('h-5 w-[3px] shrink-0 rounded-full', r.team === 0 ? 'bg-blue' : 'bg-orange')} />
                                            <Avatar name={r.name} src={r.img} size={24} className="!rounded-full" />
                                            <Link href={`/players/${r.playerId}`} className="max-w-[9rem] truncate text-[13.5px] font-medium hover:text-[#a99dff]">
                                                {r.name}
                                            </Link>
                                            {topRating != null && r.s.rating === topRating && (
                                                <span title={`Top rating this game (${topRating.toFixed(1)})`} className="-ml-1 shrink-0 text-gold">
                                                    <Star className="h-3 w-3 fill-current" />
                                                </span>
                                            )}
                                            <Link
                                                href={watchHref(gameId, { player: r.id })}
                                                prefetch={false}
                                                title={`Follow ${r.name} in 3D`}
                                                className="text-fg-4 opacity-0 transition-opacity group-hover:opacity-100 hover:text-[#a99dff]"
                                            >
                                                <Box className="h-3.5 w-3.5" />
                                            </Link>
                                        </div>
                                    </td>
                                    {visible.map((c) => {
                                        const v = r.s[c.key];
                                        const top = v != null && rows.length > 1 && best.get(c.key) === v && v !== 0;
                                        const text = v == null ? '–' : (c.fmt ?? int)(v, r);
                                        if (c.key === 'rating')
                                            return (
                                                <td key={c.key} className="px-3 py-2 text-right">
                                                    <RatingPopover
                                                        value={v}
                                                        breakdown={r.breakdown ?? null}
                                                        name={r.name}
                                                        gameId={gameId}
                                                        playerId={r.playerId}
                                                        lineId={r.id}
                                                        onGamePage
                                                        names={Object.fromEntries(rows.map((x) => [x.id, x.name]))}
                                                        duration={duration}
                                                        top={v != null && v === topRating}
                                                    />
                                                </td>
                                            );
                                        return (
                                            <td
                                                key={c.key}
                                                className={cn(
                                                    'num px-3 py-2.5 text-right text-[13.5px]',
                                                    !top ? 'text-fg-2' : c.blame ? 'font-semibold text-loss' : 'font-semibold text-[#a99dff]'
                                                )}
                                            >
                                                {text}
                                            </td>
                                        );
                                    })}
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>
            <p className="border-t border-line px-4 py-2 text-[12px] text-fg-4">
                {hasBlame ? 'Most blame in the game in red (ties are left out), best in violet.' : 'Best in the game highlighted in violet.'} Gold star and ring mark the game’s top rating; tap a rating for its breakdown. Hover a column for what it means.
            </p>
        </div>
    );
}
